import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithRedirect, signInWithCustomToken, signOut, getRedirectResult } from 'firebase/auth';
import { getApp } from 'firebase/app';
const auth = getAuth(getApp());
const root = ReactDOM.createRoot(document.getElementById('root'));
const players = ['มิว','ต้น','ฟ้า','นัท','เมย์','บีม'].map((name,i)=>({id:'D'+i,name,skill:i%3+1}));
const loginButton = {
    display: 'block', width: '100%', minHeight: 48, marginTop: 14, padding: '10px 16px',
    border: '2px solid #184787', borderRadius: 10, background: '#174785', color: '#fff',
    fontSize: 16, fontWeight: 700, cursor: 'pointer'
};
function screen(message, label, onClick) {
    root.render(<main className="max-w-md mx-auto p-6"><h1 className="text-xl font-bold">ลงชื่อเล่นแบดมินตัน</h1><p className="my-4">{message}</p><button style={loginButton} onClick={onClick}>{label}</button></main>);
}
const lineSettings = window.stagingLine;
async function loginLine() {
    try {
        await window.liff.init({liffId: lineSettings.id});
        if (!window.liff.isLoggedIn()) {
            window.liff.login({redirectUri: location.origin + '/?login=line'});
            return;
        }
        const res = await fetch(lineSettings.backend, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
            idToken:window.liff.getIDToken()
        })});
        const result = await res.json();
        if (res.status === 403 && result.status === 'error') {
            const subject = window.liff.getDecodedIDToken()?.sub;
            if (subject) return screen(result.message + ' · รหัสผู้ใช้ LINE สำหรับขอผูกบัญชี: ' + subject, 'กลับหน้าเข้าสู่ระบบ', ()=>location.assign('/'));
        }
        if (result.status !== 'success') throw Error(result.message);
        await signInWithCustomToken(auth, result.data.token);
        history.replaceState(null,'','/');
    } catch(err) {screen(err.message,'กลับหน้าเข้าสู่ระบบ',()=>location.assign('/'));}
}
function login() {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({prompt:'select_account'});
    signInWithRedirect(auth, provider).catch(err=>screen(err.message,'ลองอีกครั้ง',login));
}
import { getFunctions, httpsCallable } from 'firebase/functions';
const saveRegistration = httpsCallable(getFunctions(getApp(),'asia-southeast1'),'changeRegistration');
function Registration({id, memberId}) {
    const [session,setSession] = useState(null);
    const [current,setCurrent] = useState(null);
    const [hours,setHours] = useState('All');
    const [busy,setBusy] = useState(false);
    const [message,setMessage] = useState('');
    useEffect(()=>{
        const fail = ()=>setMessage('อ่านข้อมูลรอบไม่ได้');
        const ref = doc(db,'sessions',id);
        const offSession = onSnapshot(ref,s=>setSession(s.data()),fail);
        const offMine = onSnapshot(doc(ref,'registrations',memberId),s=>{
            setCurrent(s.exists()?s.get('hours'):'');
            setHours(s.exists()?s.get('hours'):'All');
        },fail);
        return ()=>{offSession();offMine();};
    },[id,memberId]);
    async function save(action) {
        setBusy(true);
        try {
            const {data} = await saveRegistration({sessionId:id,hours,action});
            const errors = {FULL:'ชั่วโมงที่เลือกเต็มแล้ว',CLOSED:'รอบนี้ปิดรับลงชื่อแล้ว',PAST:'รอบนี้ผ่านไปแล้ว',FORBIDDEN:'ไม่มีสิทธิ์ลงชื่อ'};
            setMessage(data.ok?(action==='cancel'?'ยกเลิกแล้ว':'ลงชื่อแล้ว'):(errors[data.code] || 'บันทึกไม่ได้'));
        } catch {setMessage('ติดต่อระบบลงชื่อไม่ได้ กรุณาลองอีกครั้ง');}
        finally {setBusy(false);}
    }
    if (!session) return <p>{message || (session === undefined ? 'ไม่พบรอบทดสอบ' : 'กำลังโหลดรอบทดสอบ…')}</p>;
    return <section className="bg-white p-4 my-4 rounded-lg"><h2>{session.type==='Weekend'?'รอบวันหยุด':'รอบวันธรรมดา'} · {session.date}</h2>
        <p>{current===null?'กำลังโหลด':current?'ลงชื่อแล้ว · '+(current==='All'?'ทั้งรอบ':current):'ยังไม่ได้ลงชื่อ'}</p>
        {session.type==='Workday' && <label>ช่วงเวลา <select value={hours} onChange={e=>setHours(e.target.value)}><option value="All">ทั้งรอบ</option><option>18:00-19:00</option><option>19:00-20:00</option></select></label>}
        <button style={loginButton} disabled={busy || current===null} onClick={()=>save('register')}>{current?'บันทึกช่วงเวลา':'ลงชื่อเล่น'}</button>
        {current && <button disabled={busy} onClick={()=>save('cancel')}>ยกเลิกรอบ{session.type === 'Weekend' ? 'วันหยุด' : 'วันธรรมดา'} · {session.date}</button>}
        <p role="status">{message}</p></section>;
}
let stopAccessWatch;
onAuthStateChanged(auth, async user=>{
    stopAccessWatch?.();
    if (lineSettings && !user?.uid.startsWith('line:') && new URLSearchParams(location.search).get('login') === 'line') return loginLine();
    if (!user && lineSettings) {
        if (new URLSearchParams(location.search).get('login') === 'line' || new URLSearchParams(location.search).has('liff.state')) return loginLine();
        root.render(<main className="max-w-md mx-auto p-6"><h1>ลงชื่อเล่นแบดมินตัน</h1><button style={loginButton} onClick={login}>เข้าสู่ระบบด้วย Google</button><button style={{...loginButton, background:"#fff", color:"#116239", borderColor:"#116239"}} onClick={loginLine}>เข้าสู่ระบบด้วย LINE</button></main>);
        return;
    }
    if (!user) return screen('เข้าสู่ระบบด้วยบัญชี Google ของผู้ทดสอบ','เข้าสู่ระบบด้วย Google',login);
    try {
        let linkedMember = null;
        let admin = true;
        if (auth.currentUser?.uid !== user.uid) return;
        if (user.uid.startsWith('line:')) {
            const link = doc(db, 'lineAccounts', user.uid);
            const memberId = (await getDocFromServer(link)).get('memberId');
            if (auth.currentUser?.uid !== user.uid) return;
            const profile = (await getDocFromServer(doc(db,'members',memberId))).data();
            if (!profile?.active || !['admin','player'].includes(profile.role)) return signOut(auth);
            linkedMember = memberId;
            admin = profile.role === 'admin';
            const revoke = () => {
                if (auth.currentUser?.uid !== user.uid) return;
                root.render(null);
                signOut(auth);
            };
            const stopLink = onSnapshot(link, s => {
                if (!s.metadata.fromCache && s.get('memberId') !== memberId) revoke();
            }, revoke);
            const stopMember = onSnapshot(doc(db, 'members', memberId), s => {
                if (!s.metadata.fromCache && (s.get('active') !== true || s.get('role') !== profile.role)) revoke();
            }, revoke);
            stopAccessWatch = () => { stopLink(); stopMember(); };
        }
        if (admin) await window.demoBoard.request('liveGet',{session_id:'STAGING1'});
        if (auth.currentUser?.uid !== user.uid) return;
                root.render(<main className="max-w-xl mx-auto p-3">
            <header className="flex justify-between"><h1 className="text-xl font-bold">ลงชื่อเล่นแบดมินตัน</h1><button onClick={()=>signOut(auth)}>ออกจากระบบ</button></header>
            {linkedMember ? <><Registration id="TRIAL-WORKDAY" memberId={linkedMember}/><Registration id="TRIAL-WEEKEND" memberId={linkedMember}/></> :
                <section><p>ตอนนี้คุณเข้าด้วย Google ใช้บัญชี LINE ที่ผูกกับสมาชิกเพื่อลงชื่อเล่น</p>
                <button style={loginButton} onClick={loginLine}>เข้าสู่ระบบด้วย LINE เพื่อลงชื่อเล่น</button></section>}
            {admin && <details className="my-4"><summary style={{padding:12,cursor:'pointer'}}>เปิดกระดานจัดคู่ทดสอบ</summary><LiveBoard sessionId="STAGING1" title="รอบทดสอบ" players={players} members={players} api={window.demoBoard.request} canSync={()=>!!auth.currentUser} onShare={async text=>{try{await navigator.clipboard.writeText(text);alert('คัดลอกแล้ว')}catch{alert('คัดลอกไม่สำเร็จ')}}} showToast={message=>alert(message)}/></details>}
        </main>);
    } catch(err) {screen(err.code==='permission-denied'?'บัญชีนี้ไม่มีสิทธิ์เปิดกระดานทดสอบ':err.message,'เลือกบัญชีใหม่',()=>signOut(auth));}
});
getRedirectResult(auth).catch(err=>screen(err.message,'ลองอีกครั้ง',login));
