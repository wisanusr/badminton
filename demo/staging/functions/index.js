const { onRequest } = require('firebase-functions/v2/https');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { exchange } = require('./line-login');

initializeApp();
exports.lineLogin = onRequest({ region: 'asia-southeast1', maxInstances: 2, serviceAccount: 'board-signer@badminton-staging-7d4b29.iam.gserviceaccount.com' }, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const result = await exchange(req.body?.idToken, {
      verify: token => fetch('https://api.line.me/oauth2/v2.1/verify', {
        method: 'POST', body: new URLSearchParams({ id_token: token, client_id: '2011972483' }),
        signal: AbortSignal.timeout(8000)
      }),
      member: async uid => {
        const db = getFirestore();
        const link = await db.collection('lineAccounts').doc(uid).get();
        const memberId = link.get('memberId');
        if (!memberId) return null;
        return (await db.collection('members').doc(memberId).get()).data();
      },
      issue: uid => getAuth().createCustomToken(uid)
    });
    return res.status(result.code).json(result.body);
  } catch {
    return res.status(503).json({ status: 'error', message: 'ระบบเข้าสู่ระบบไม่พร้อม กรุณาลองอีกครั้ง' });
  }
});

// Firebase verifies the caller's ID token before exposing request.auth.
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { changeRegistration } = require('./registration');
exports.changeRegistration = onCall({ region: 'asia-southeast1', maxInstances: 2, serviceAccount: 'roster-writer@badminton-staging-7d4b29.iam.gserviceaccount.com' }, async request => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'กรุณาเข้าสู่ระบบด้วย LINE');
  return changeRegistration(getFirestore(), request.auth.uid, request.data?.sessionId, request.data?.hours, request.data?.action);
});
