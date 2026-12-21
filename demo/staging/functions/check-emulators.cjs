const assert = require('node:assert/strict');
const {exchange} = require('./line-login');
const {initializeApp:adminInit} = require('firebase-admin/app');
const {getFirestore:adminDb} = require('firebase-admin/firestore');
const {getAuth:adminAuth} = require('firebase-admin/auth');
const {initializeApp,deleteApp} = require('firebase/app');
const {getAuth,connectAuthEmulator,signInWithCustomToken} = require('firebase/auth');
const {getFirestore,connectFirestoreEmulator,doc,getDocFromServer,setDoc,onSnapshot} = require('firebase/firestore');

async function main() {
  const projectId='demo-badminton-v2';
  assert.equal(process.env.GCLOUD_PROJECT,projectId);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8280');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9299');
  const sub='U'+'a'.repeat(32), uid='line:'+sub;
  const mockIdentity={iss:'https://access.line.me',aud:'2011972483',exp:Date.now()/1000+300,sub};
  const deps={
    verify:async()=>({ok:true,status:200,json:async()=>mockIdentity}),
    member:async()=>({active:true,role:'admin'}),issue:async()=>adminAuth().createCustomToken(uid)
  };
  for(const changes of [{aud:'other'},{iss:'other'},{exp:0},{sub:'invalid'}]){
    assert.equal((await exchange('token',{...deps,verify:async()=>({ok:true,json:async()=>({...mockIdentity,...changes})})})).code,401);
  }
  for(const profile of [null,{active:false,role:'admin'},{active:true,role:'unknown'}]){
    assert.equal((await exchange('token',{...deps,member:async()=>profile})).code,403);
  }
  adminInit({projectId});
  const api='http://127.0.0.1:5101/'+projectId+'/asia-southeast1/lineLogin';
  const resp=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
  assert.equal(resp.status,401);
  const app=initializeApp({projectId,apiKey:'demo',appId:'demo'});
  try {
    const auth=getAuth(app);connectAuthEmulator(auth,'http://127.0.0.1:9299',{disableWarnings:true});
    const db=getFirestore(app);connectFirestoreEmulator(db,'127.0.0.1',8280);
    const board=doc(db,'boards/STAGING1');
    const denied=fn=>assert.rejects(fn,e=>e.code==='permission-denied');
    await denied(()=>getDocFromServer(board));
    const link=adminDb().doc('lineAccounts/'+uid), member=adminDb().doc('members/M1');
    await link.set({memberId:'M1'});await member.set({active:true,role:'admin'});
    const result=await exchange('verified-token',deps);
    const credential=await signInWithCustomToken(auth,result.body.data.token);
    assert.equal(credential.user.uid,uid);
    await setDoc(board,{version:1,state:'{}'});
    await denied(()=>setDoc(board,{version:1,state:'{}'}));
    await denied(()=>setDoc(doc(db,'members/M1'),{active:true,role:'admin'}));
    const revoked = new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('listener did not revoke access')),30000);
      let demoted=false;
      onSnapshot(doc(db,"members/M1"),snapshot=>{
        if (!snapshot.metadata.fromCache && snapshot.get("role") === "player"){clearTimeout(timer);resolve();return;}
        if(snapshot.metadata.fromCache || demoted)return;
        demoted=true;member.update({role:'player'}).catch(reject);
      },err=>{clearTimeout(timer);reject(err)});
    });
    await revoked;
    const loginAsPlayer = await exchange('verified-token',{...deps,member:async()=>({active:true,role:'player'})});
    await signInWithCustomToken(auth,loginAsPlayer.body.data.token);
    const round = adminDb().doc('sessions/CALLABLE');
    await round.set({type:'Weekend',status:'Open',date:'2099-01-03',closeDays:2});
    const { getFunctions,connectFunctionsEmulator,httpsCallable } = require('firebase/functions');
    const functions = getFunctions(app,'asia-southeast1');
    connectFunctionsEmulator(functions,'127.0.0.1',5101);
    const change = httpsCallable(functions,'changeRegistration');
    assert.equal((await change({sessionId:'CALLABLE',action:'register'})).data.ok,true);
    const mine=doc(db,'sessions/CALLABLE/registrations/M1');
    assert.equal((await getDocFromServer(mine)).get('hours'),'All');
    await denied(()=>getDocFromServer(doc(db,'sessions/CALLABLE/registrations/other-member')));
    const wed = adminDb().doc('sessions/CALLABLE-WED');
    await wed.set({type:'Workday',status:'Open',date:'2099-01-07',hourCap:8});
    for (const hours of ['18:00-19:00','19:00-20:00']) {
      assert.equal((await change({sessionId:wed.id,action:'register',hours})).data.ok,true);
    }
    const saturdayBefore = await round.collection('registrations').doc('M1').get();
    for (let attempt=0; attempt<2; attempt++) {
      assert.equal((await change({sessionId:wed.id,action:'cancel'})).data.ok,true);
      assert.equal((await wed.collection('registrations').doc('M1').get()).exists,false);
      const saturdayAfter = await round.collection('registrations').doc('M1').get();
      assert.equal(saturdayAfter.get('hours'),'All');
      assert.ok(saturdayAfter.updateTime.isEqual(saturdayBefore.updateTime));
    }
    console.log('PASS: cancelling Wednesday twice leaves Saturday registration unchanged');
    assert.equal((await change({sessionId:'CALLABLE',action:'cancel'})).data.ok,true);
    assert.equal((await getDocFromServer(mine)).exists(),false);
    console.log('PASS: player callable registration and cancellation, private registration reads');
    await denied(()=>getDocFromServer(board));
    await denied(()=>setDoc(board,{version:2,state:'{}'}));
    console.log('PASS: function HTTP, LINE claim checks, custom-token exchange, private identity map, version check, open listener revoked, reads/writes blocked.');
  } finally {await deleteApp(app)}
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
