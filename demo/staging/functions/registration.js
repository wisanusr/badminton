// Server-side registration for workday sessions. The caller supplies a verified Firebase UID.
const { FieldValue } = require('firebase-admin/firestore');
const slots = ['18:00-19:00', '19:00-20:00'];
const includesSlot = (hours, slot) => hours === 'All' || hours === slot;
const rejected = code => ({ ok: false, code });

async function changeRegistration(db, uid, sessionId, hours = 'All', action = 'register') {
  if (!/^line:U[0-9a-f]{32}$/i.test(uid)) return rejected('FORBIDDEN');
  if (typeof sessionId !== 'string' || !sessionId || sessionId.includes('/') ||
      !['All', ...slots].includes(hours)) return rejected('BAD_INPUT');
  if (!['register','cancel'].includes(action)) return rejected('BAD_INPUT');
  const session = db.collection('sessions').doc(sessionId);
  return db.runTransaction(async tx => {
    const [link, round] = await tx.getAll(db.collection('lineAccounts').doc(uid), session);
    if (!link.exists) return rejected('NO_PROFILE');
    if (!round.exists) return rejected('NOT_FOUND');
    const memberId = link.get('memberId');
    const member = await tx.get(db.collection('members').doc(memberId));
    if (member.get('active') !== true || !['admin','player'].includes(member.get('role'))) return rejected('FORBIDDEN');
    const { status, type, date, hourCap } = round.data();
    if (!['Workday','Weekend'].includes(type)) return rejected('UNSUPPORTED_SESSION');
    if (action === 'register' && status !== 'Open') return rejected('CLOSED');
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date ||
        (type === 'Workday' && (!Number.isInteger(hourCap) || hourCap < 1 || hourCap > 50))) return rejected('INVALID_SESSION');
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
    if (date < today) return rejected('PAST');
    const regs = session.collection('registrations');
    if (action === 'cancel') {
      const ref = regs.doc(memberId);
      if ((await tx.get(ref)).exists) {
        tx.delete(ref);
        tx.update(session, { rosterVersion: FieldValue.increment(1) });
      }
      return { ok: true };
    }
    if (type === 'Weekend') {
      const cutoff = round.get('closeDays');
      if (!Number.isInteger(cutoff) || cutoff < 0 || cutoff > 14) return rejected('INVALID_SESSION');
      if ((Date.parse(date) - Date.parse(today)) / 86400000 < cutoff) return rejected('CLOSED');
      hours = 'All';
    }
    const rows = (await tx.get(regs)).docs;
    const mine = rows.find(row => row.id === memberId);
    if (mine?.get('hours') === hours) return { ok: true };
    const other = rows.filter(row => row.id !== memberId);
    if (type === 'Workday' && slots.some(slot => includesSlot(hours, slot) &&
        other.filter(row => includesSlot(row.get('hours'), slot)).length >= hourCap)) return rejected('FULL');
    tx.set(regs.doc(memberId), { hours, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    tx.update(session, { rosterVersion: FieldValue.increment(1) });
    return { ok: true };
  });
}
module.exports = { changeRegistration };
