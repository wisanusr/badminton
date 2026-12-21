import { initializeApp } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator, doc, getDocFromServer, runTransaction, onSnapshot } from 'firebase/firestore';

const db = getFirestore(initializeApp({ projectId: 'demo-badminton', apiKey: 'demo', appId: 'demo' }));
connectFirestoreEmulator(db, '127.0.0.1', 8180, { mockUserToken: { sub: 'demo-admin', admin: true } });
const board = id => doc(db, 'boards', id);
function read(snapshot) {
    if (!snapshot.exists()) return { state: null, version: 0 };
    const { state, version } = snapshot.data();
    return { state: JSON.parse(state), version };
}
window.demoBoard = {
    watch(id, receive, failed) {
        return onSnapshot(board(id), snapshot => {
            if (!snapshot.metadata.hasPendingWrites && !snapshot.metadata.fromCache) receive(read(snapshot));
        }, failed);
    },
    async request(action, payload) {
        const ref = board(payload.session_id);
        if (action === 'liveGet') return { status: 'success', data: read(await getDocFromServer(ref)) };
        return runTransaction(db, async tx => {
            const current = read(await tx.get(ref));
            if (current.version !== payload.base_version) return { status: 'conflict', data: current };
            const version = current.version + 1;
            tx.set(ref, { version, state: JSON.stringify(payload.state) });
            return { status: 'success', data: { version } };
        });
    }
};
