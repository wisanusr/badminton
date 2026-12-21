async function exchange(token, { verify, member, issue }) {
  const denied = (code, message) => ({ code, body: { status: 'error', message } });
  const invalid = () => denied(401, 'กรุณาเข้าสู่ระบบ LINE ใหม่');
  if (typeof token !== 'string' || !token.length || token.length > 16000) return invalid();
  const response = await verify(token);
  if (response.status === 429 || response.status >= 500) throw Error('LINE unavailable');
  if (!response.ok) return invalid();
  const identity = await response.json();
  if (identity.iss !== 'https://access.line.me' || identity.aud !== '2011972483' ||
      !Number.isFinite(identity.exp) || identity.exp <= Date.now() / 1000 ||
      !/^U[0-9a-f]{32}$/i.test(identity.sub)) return invalid();
  const uid = 'line:' + identity.sub;
  const profile = await member(uid);
  if (!profile || profile.active !== true || !['admin','player'].includes(profile.role)) {
    return denied(403, 'บัญชีนี้ไม่มีสิทธิ์เปิดกระดานจัดคู่');
  }
  return { code: 200, body: { status: 'success', data: { token: await issue(uid) } } };
}
module.exports = { exchange };
