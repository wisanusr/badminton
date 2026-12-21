const assert = require('node:assert/strict');
const {initializeApp} = require('firebase-admin/app');
const {getFirestore} = require('firebase-admin/firestore');
const {changeRegistration} = require('./registration');

async function main() {
  const projectId = 'demo-badminton-v2';
  assert.equal(process.env.GCLOUD_PROJECT, projectId);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8280');
  initializeApp({projectId});
  const db = getFirestore();
  const session = db.doc('sessions/R1');
  const ids = ['a','b'].map(c => 'line:U'+c.repeat(32));
  const batch = db.batch();
  ids.forEach((uid,i)=>{
    batch.set(db.doc('lineAccounts/'+uid),{memberId:'M'+i});
    batch.set(db.doc('members/M'+i),{active:true,role:'player'});
  });
  batch.set(session,{type:'Workday',status:'Open',date:'2099-01-01',hourCap:8});
  for(let i=0;i<7;i++) batch.set(session.collection('registrations').doc('old'+i),{hours:'All'});
  await batch.commit();
  const join = (i,hours) => changeRegistration(db,ids[i],session.id,hours);
  const results = await Promise.all(ids.map((_,i)=>join(i,'18:00-19:00')));
  const winner = results.findIndex(r=>r.ok), other = 1-winner;
  assert.ok(winner>=0); assert.equal(results[other].code,'FULL');
  assert.equal((await session.collection('registrations').get()).size,8);
  assert.ok((await join(winner,'18:00-19:00')).ok);
  assert.equal((await session.get()).get('rosterVersion'),1);
  assert.ok((await join(other,'19:00-20:00')).ok);
  assert.equal((await join(winner,'All')).code,'FULL');
  assert.equal((await session.collection('registrations').doc('M'+winner).get()).get('hours'),'18:00-19:00');
  await session.update({status:'Closed'});
  assert.equal((await join(other,'All')).code,'CLOSED');
  const cancel = () => changeRegistration(db,ids[winner],session.id,'All','cancel');
  assert.ok((await cancel()).ok);
  const version = (await session.get()).get('rosterVersion');
  assert.ok((await cancel()).ok);
  assert.equal((await session.get()).get('rosterVersion'),version);
  await session.update({type:'Weekend',status:'Open',closeDays:2});
  assert.ok((await join(winner,'18:00-19:00')).ok);
  assert.equal((await session.collection('registrations').doc('M'+winner).get()).get('hours'),'All');
  const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date());
  await session.update({date:today});
  assert.equal((await join(other,'All')).code,'CLOSED');
  assert.ok((await cancel()).ok);
  console.log('PASS: cancellation retry and weekend cutoff');
  console.log('PASS: final seat, retry, independent hour, failed change preserves registration, closed session');
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
