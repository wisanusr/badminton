// "Wrapped" ประจำปี: สรุปการเล่นตลอดปีของผู้เล่นที่ล็อกอิน คำนวณฝั่ง server เพราะหน้าแรกได้รอบแค่ 30 วันล่าสุด
// ส่งกลับสถิติของผู้เล่นคนนั้น + ตัวเลขรวมของก๊วน + อันดับ/เปอร์เซ็นต์เทียบคนอื่น (เป็นตัวเลขล้วน)
// ชื่อคนอื่นส่งเฉพาะ "เพื่อนที่ตีด้วยกันบ่อยในเดือนที่หนักที่สุด" (ชื่อที่แสดงในแอปอยู่แล้ว)
// นับเฉพาะรอบที่ไม่ถูกงด และเล่นไปแล้ว (วันนี้หรือก่อนหน้า เวลาไทย) ในปีที่ขอ

const WRAPPED_TZ = "Asia/Bangkok";
const WRAPPED_MIN_PEOPLE_FIRST = 3;  // รอบที่มีคนลงชื่อน้อยกว่านี้ ไม่นับ "ลงชื่อก่อนใคร"
const WRAPPED_MIN_PEOPLE_LATE = 5;   // รอบที่มีคนลงชื่อน้อยกว่านี้ ไม่นับ "มาสาย"
const WRAPPED_LATE_LAST_N = 2;       // มาสาย = เป็น 2 คนสุดท้ายที่ลงชื่อของรอบ

function wrappedDay(d) { return Utilities.formatDate(d, WRAPPED_TZ, "yyyy-MM-dd"); }

// จำนวนชั่วโมงของแถวลงชื่อ: "18:00-19:00" = 1, "16:00-18:00" = 2, "All"/ว่าง = 2 (เต็มรอบวันทำงาน)
function wrappedHours(h) {
  const m = String(h || "All").match(/^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/);
  if (!m) return 2;
  const mins = (+m[3] * 60 + +m[4]) - (+m[1] * 60 + +m[2]);
  return mins > 0 ? Math.round(mins / 30) / 2 : 1;
}

// เลขสัปดาห์ (จันทร์เป็นวันแรก) จากวันที่ "yyyy-MM-dd"
function wrappedWeek(day) {
  const p = day.split("-");
  const days = Math.floor(Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000);
  const dow = (days + 3) % 7; // 1970-01-01 เป็นวันพฤหัส → จันทร์ = 0
  return Math.floor((days - dow) / 7);
}

function wrappedPersona(s) {
  if (s.held > 0 && s.sessions / s.held >= 0.5) return "pillar";
  if (s.longestStreak >= 5) return "streak";
  if (s.weekend >= 3 && s.weekend / s.sessions >= 0.6) return "weekend";
  if (s.workday >= 3 && s.workday / s.sessions >= 0.6) return "workday";
  if (s.sessions < 5) return "rookie";
  return "regular";
}

function wrappedRound1(n) { return Math.round(n * 10) / 10; }

function getWrapped(ss, line, payload) {
  const user = requireUser(ss, line);
  const uid = String(user.User_ID).trim();
  const thisYear = Number(Utilities.formatDate(new Date(), WRAPPED_TZ, "yyyy"));
  const asked = Number(payload && payload.year);
  const year = asked >= 2000 && asked <= 2100 ? asked : thisYear;
  const today = wrappedDay(new Date());
  const rules = getRules(ss);

  // รอบที่นับ: ไม่ถูกงด วันที่อ่านได้ อยู่ในปีที่ขอ และถึงวันแล้ว เรียงตามวัน
  const sessions = {};
  getSheetDataAsJSON(ss.getSheetByName("Sessions")).forEach(s => {
    const sid = String(s.Session_ID || "").trim();
    if (!sid || String(s.Status).trim() === "Cancelled") return;
    const d = toSessionDate(s.Date);
    if (!d) return;
    const day = wrappedDay(d);
    if (day.slice(0, 4) !== String(year) || day > today) return;
    const type = String(s.Type).trim();
    const cost = Number(String(s.Cost === undefined ? "" : s.Cost).trim() || NaN);
    sessions[sid] = {
      sid, day, type, location: String(s.Location || "").trim(), week: wrappedWeek(day), month: +day.slice(5, 7) - 1,
      court: isFinite(cost) && cost >= 0 ? cost : (type === "Workday" ? 200 : 120),
      shuttles: rules.SHUTTLES_PER_SESSION + Math.max(0, Number(s.Extra_Shuttles) || 0)
    };
  });
  const order = Object.keys(sessions).sort((a, b) => sessions[a].day < sessions[b].day ? -1 : sessions[a].day > sessions[b].day ? 1 : a < b ? -1 : 1);

  // ต่อรอบ ต่อคน: ชั่วโมงสูงสุด, walk-in, เวลาลงชื่อแรกสุด (ลงซ้ำหลายแถวนับเป็นครั้งเดียว)
  const bySession = {};
  getSheetDataAsJSON(ss.getSheetByName("Registrations")).forEach(r => {
    const sid = String(r.Session_ID || "").trim(), id = String(r.User_ID || "").trim();
    if (!sessions[sid] || !id) return;
    const t = new Date(r.Timestamp).getTime();
    const bucket = bySession[sid] || (bySession[sid] = {});
    const cur = bucket[id] || (bucket[id] = { hours: 0, walkIn: false, at: Infinity });
    cur.hours = Math.max(cur.hours, wrappedHours(r.Hours_Joined));
    cur.walkIn = cur.walkIn || isTruthy(r.Is_Walk_in);
    if (!isNaN(t)) cur.at = Math.min(cur.at, t);
  });

  const names = {}, pics = {};
  getSheetDataAsJSON(ss.getSheetByName("Users")).forEach(u => {
    const id = String(u.User_ID).trim();
    names[id] = String(u.DisplayName || "").trim();
    pics[id] = String(u.Profile_Pic || "").trim();
  });

  // รวมสถิติรายคนครั้งเดียว (ใช้ทั้งของเราและจัดอันดับ)
  const agg = {};
  const A = id => agg[id] || (agg[id] = {
    sessions: 0, hours: 0, shuttles: 0, money: 0, firstBird: 0, late: 0, workday: 0, weekend: 0,
    workdayHours: 0, weekendHours: 0, weeks: {}, friends: {}, streak: 0
  });
  const activeWeeks = {};
  const mine = [];     // รอบของเรา: { s, hours, shuttle, others }
  let visits = 0, groupHours = 0, activeSessions = 0, groupMoney = 0, groupShuttles = 0;

  order.forEach(sid => {
    const s = sessions[sid], bucket = bySession[sid] || {}, ids = Object.keys(bucket), n = ids.length;
    if (!n) return;
    activeSessions++; activeWeeks[s.week] = true;
    const total = s.court + rules.SHUTTLECOCK_PRICE * s.shuttles;
    const perHead = Math.ceil(total / Math.min(n, rules.COST_SPLIT_BASE));
    const shuttleShare = s.shuttles / n;
    groupMoney += perHead * n; groupShuttles += s.shuttles;

    // ลำดับการลงชื่อ (เฉพาะคนที่มีเวลาลงชื่อ)
    const timed = ids.filter(id => bucket[id].at !== Infinity).sort((a, b) => bucket[a].at - bucket[b].at || (a < b ? -1 : 1));
    const firstId = timed.length >= WRAPPED_MIN_PEOPLE_FIRST && n >= WRAPPED_MIN_PEOPLE_FIRST && bucket[timed[1]].at > bucket[timed[0]].at ? timed[0] : null;
    const lateIds = {};
    if (timed.length >= WRAPPED_MIN_PEOPLE_LATE) timed.slice(-WRAPPED_LATE_LAST_N).forEach(id => { lateIds[id] = true; });

    ids.forEach(id => {
      const a = A(id), p = bucket[id];
      a.sessions++; a.hours += p.hours; a.shuttles += shuttleShare; a.money += perHead; a.weeks[s.week] = true;
      if (s.type === "Weekend") { a.weekend++; a.weekendHours += p.hours; } else { a.workday++; a.workdayHours += p.hours; }
      if (id === firstId) a.firstBird++;
      if (lateIds[id]) a.late++;
      ids.forEach(o => { if (o !== id) a.friends[o] = true; });
      visits++; groupHours += p.hours;
    });
    if (bucket[uid]) mine.push({ s, hours: bucket[uid].hours, shuttle: shuttleShare, others: ids.filter(o => o !== uid), walkIn: bucket[uid].walkIn });
  });

  const weekList = Object.keys(activeWeeks).map(Number).sort((a, b) => a - b);
  Object.keys(agg).forEach(id => {
    let run = 0, best = 0;
    weekList.forEach(w => { if (agg[id].weeks[w]) { run++; if (run > best) best = run; } else run = 0; });
    agg[id].streak = best;
    agg[id].weekCount = Object.keys(agg[id].weeks).length;
    agg[id].friendCount = Object.keys(agg[id].friends).length;
  });

  const players = Object.keys(agg);
  const group = { sessions: activeSessions, visits, players: players.length, hours: groupHours, shuttles: wrappedRound1(groupShuttles), money: groupMoney, weeks: weekList.length };
  const me = agg[uid];
  if (!me) return { status: "success", data: { year, empty: true, name: user.DisplayName, group } };

  const rankOf = key => 1 + players.filter(id => agg[id][key] > me[key]).length;
  // % ของคนอื่นในก๊วนที่ค่าน้อยกว่าเรา (null = ไม่มีคนอื่นให้เทียบ)
  const pctBelow = key => {
    const others = players.filter(id => id !== uid);
    return others.length ? Math.round(100 * others.filter(id => agg[id][key] < me[key]).length / others.length) : null;
  };

  // เดือนที่หนักที่สุด (ตามจำนวนรอบของเรา): ชั่วโมง ลูกขนไก่ และเพื่อนที่ตีด้วยกันบ่อยในเดือนนั้น
  const monthCounts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const places = {};
  let first = "", last = "", walkIns = 0;
  mine.forEach(m => {
    monthCounts[m.s.month]++;
    if (m.s.location) places[m.s.location] = (places[m.s.location] || 0) + 1;
    if (!first) first = m.s.day;
    last = m.s.day;
    if (m.walkIn) walkIns++;
  });
  let busiest = 0;
  monthCounts.forEach((n, i) => { if (n > monthCounts[busiest]) busiest = i; });
  const inMonth = mine.filter(m => m.s.month === busiest);
  const buddyCount = {};
  inMonth.forEach(m => m.others.forEach(o => { buddyCount[o] = (buddyCount[o] || 0) + 1; }));
  const buddies = Object.keys(buddyCount)
    .sort((a, b) => buddyCount[b] - buddyCount[a] || (a < b ? -1 : 1)).slice(0, 3)
    .map(id => ({ name: names[id] || "", pic: pics[id] || "", count: buddyCount[id] })).filter(b => b.name);
  const topPlace = Object.keys(places).sort((a, b) => places[b] - places[a] || (a < b ? -1 : 1))[0] || "";

  const stats = {
    year, empty: false, name: user.DisplayName,
    sessions: me.sessions, hours: me.hours, workday: me.workday, weekend: me.weekend,
    workdayHours: me.workdayHours, weekendHours: me.weekendHours,
    shuttles: wrappedRound1(me.shuttles), money: me.money, friends: me.friendCount,
    walkIns, firstBird: me.firstBird, late: me.late, latePct: pctBelow("late"),
    weeksPlayed: me.weekCount, weeksHeld: weekList.length, weeksPct: pctBelow("weekCount"),
    longestStreak: me.streak, streakPct: pctBelow("streak"),
    held: activeSessions, first, last,
    monthCounts, busiestMonth: busiest + 1, busiestMonthCount: monthCounts[busiest],
    monthHours: inMonth.reduce((t, m) => t + m.hours, 0),
    monthShuttles: wrappedRound1(inMonth.reduce((t, m) => t + m.shuttle, 0)),
    monthBuddies: buddies,
    topPlace, topPlaceCount: topPlace ? places[topPlace] : 0,
    players: players.length,
    ranks: { hours: rankOf("hours"), shuttles: rankOf("shuttles"), money: rankOf("money"), firstBird: me.firstBird > 0 ? rankOf("firstBird") : null },
    group
  };
  stats.rank = stats.ranks.hours;
  stats.persona = wrappedPersona(stats);
  return { status: "success", data: stats };
}
