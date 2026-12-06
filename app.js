/* =========================================================
   app.js — shared logic for "Can I Still Drink It Tonight?"
   ========================================================= */

/* ---------- Drink database ---------- */
const DRINK_DB = [
  { name: 'Espresso (single shot)', caffeinePerMl: 2.12, presets: [{label:'1 shot', ml:30}, {label:'2 shots', ml:60}] },
  { name: 'Brewed coffee',          caffeinePerMl: 0.40, presets: [{label:'Small 240ml', ml:240}, {label:'Medium 355ml', ml:355}, {label:'Large 473ml', ml:473}] },
  { name: 'Instant coffee',         caffeinePerMl: 0.27, presets: [{label:'Cup 240ml', ml:240}] },
  { name: 'Latte / Cappuccino',     caffeinePerMl: 0.21, presets: [{label:'Small 240ml', ml:240}, {label:'Medium 355ml', ml:355}] },
  { name: 'Cold brew',              caffeinePerMl: 0.62, presets: [{label:'Medium 355ml', ml:355}, {label:'Large 473ml', ml:473}] },
  { name: 'Black tea',              caffeinePerMl: 0.12, presets: [{label:'Cup 240ml', ml:240}] },
  { name: 'Green tea',              caffeinePerMl: 0.08, presets: [{label:'Cup 240ml', ml:240}] },
  { name: 'Matcha',                 caffeinePerMl: 0.33, presets: [{label:'Cup 240ml', ml:240}] },
  { name: 'Milk tea (classic)',     caffeinePerMl: 0.07, presets: [{label:'Regular 500ml', ml:500}, {label:'Large 700ml', ml:700}] },
  { name: 'Bubble / boba milk tea', caffeinePerMl: 0.06, presets: [{label:'Regular 500ml', ml:500}, {label:'Large 700ml', ml:700}] },
  { name: 'Energy drink',           caffeinePerMl: 0.32, presets: [{label:'Can 250ml', ml:250}, {label:'Large 500ml', ml:500}] },
  { name: 'Cola / Pepsi',           caffeinePerMl: 0.042, presets: [{label:'Can 330ml', ml:330}] },
  { name: 'Diet cola',              caffeinePerMl: 0.045, presets: [{label:'Can 330ml', ml:330}] },
  { name: 'Yerba mate',             caffeinePerMl: 0.17, presets: [{label:'Cup 240ml', ml:240}] },
  { name: 'Pre-workout',            caffeinePerMl: 0.60, presets: [{label:'Scoop 250ml', ml:250}] },
  { name: 'Decaf coffee',           caffeinePerMl: 0.012, presets: [{label:'Cup 240ml', ml:240}] },
  { name: 'Dark chocolate (~30g)',  fixedCaffeine: 12, note:'per 30g piece', presets: [{label:'1 piece', ml:30}] },
];

/* ---------- Defaults ---------- */
const DEFAULTS = {
  bedtime: '23:00',
  waketime: '07:00',
  halflife: 5,
  dailyLimit: 400,
  sensitivity: 'normal',
};

/* ---------- State ---------- */
let settings = loadSettings();
let log = loadLog();

/* ---------- Storage ---------- */
function loadSettings() {
  try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem('caf_settings')) || {}) }; }
  catch { return { ...DEFAULTS }; }
}
function saveSettings() { localStorage.setItem('caf_settings', JSON.stringify(settings)); }
function resetSettings() { Object.assign(settings, DEFAULTS); saveSettings(); }

function loadLog() {
  try { return JSON.parse(localStorage.getItem('caf_log') || '[]'); }
  catch { return []; }
}
function saveLog() { localStorage.setItem('caf_log', JSON.stringify(log)); }

/* ---------- Sleep records ---------- */
function loadSleepLogs() {
  try { return JSON.parse(localStorage.getItem('caf_sleep') || '[]'); }
  catch { return []; }
}
let sleepLogs = loadSleepLogs();
function saveSleepLogs() { localStorage.setItem('caf_sleep', JSON.stringify(sleepLogs)); }

/* ---------- Per-day planned bedtimes (set in the Drink Tracker) ---------- */
function loadBedtimes() {
  try { return JSON.parse(localStorage.getItem('caf_bedtimes') || '{}'); }
  catch { return {}; }
}
let plannedBedtimes = loadBedtimes();
function saveBedtimes() { localStorage.setItem('caf_bedtimes', JSON.stringify(plannedBedtimes)); }
function plannedBedtimeFor(key) { return plannedBedtimes[key] || settings.bedtime; }
function hasPlannedBedtime(key) { return !!plannedBedtimes[key]; }
function setPlannedBedtime(key, time) {
  if (!key) return;
  if (!time || time === settings.bedtime) delete plannedBedtimes[key];
  else plannedBedtimes[key] = time;
  saveBedtimes();
}
function resetPlannedBedtimes() { plannedBedtimes = {}; saveBedtimes(); }
/* The moment you plan to fall asleep on the night of `key`.
   A bedtime before noon (e.g. 01:30) belongs to the next morning. */
function bedtimeDateTime(key) {
  const [h, m] = plannedBedtimeFor(key).split(':').map(Number);
  const d = parseDateKey(key);
  d.setHours(h, m, 0, 0);
  if (h < 12) d.setDate(d.getDate() + 1);
  return d;
}

/* ---------- Date helpers ---------- */
function dateKey(d) {
  const dt = d instanceof Date ? d : new Date(d);
  return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`;
}
function todayKey() { return dateKey(new Date()); }
function logForDate(key) { return log.filter(e => dateKey(e.timestamp) === key); }
function todayLog() { return logForDate(todayKey()); }
function totalForDate(key) { return logForDate(key).reduce((s,e)=>s+e.caffeineMg, 0); }
function sleepForDate(key) { return sleepLogs.find(s => s.date === key); }

/* ---------- Time helpers ---------- */
function fmtTime(d) {
  return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
}
function timeToMinutes(t) { const [h,m] = t.split(':').map(Number); return h*60 + m; }
function minutesToTime(mins) {
  const m = ((mins % 1440) + 1440) % 1440;
  return `${String(Math.floor(m/60)).padStart(2,'0')}:${String(Math.floor(m%60)).padStart(2,'0')}`;
}
function getNextBedtime() {
  const now = new Date();
  // Consider yesterday / today / tomorrow's plans and take the next one that hasn't passed
  const keys = [shiftDateKey(todayKey(), -1), todayKey(), shiftDateKey(todayKey(), 1)];
  let next = null;
  for (const k of keys) {
    const b = bedtimeDateTime(k);
    if (b > now && (!next || b < next)) next = b;
  }
  return next || bedtimeDateTime(todayKey());
}

/* ---------- Caffeine math ---------- */
function caffeineRemaining(initialMg, hours, halfLife) {
  return initialMg * Math.pow(0.5, hours / halfLife);
}
function caffeineAtTime(targetDate) {
  const half = parseFloat(settings.halflife) || 5;
  let total = 0;
  for (const e of log) {
    const elapsedH = (targetDate - new Date(e.timestamp)) / 3600000;
    if (elapsedH < 0) continue;
    total += caffeineRemaining(e.caffeineMg, elapsedH, half);
  }
  return total;
}
function sensitivityFactor() {
  return { low: 1.3, normal: 1.0, high: 0.6 }[settings.sensitivity] || 1.0;
}
function cutoffHours() {
  return settings.sensitivity === 'high' ? 10 : settings.sensitivity === 'low' ? 6 : 8;
}

/* ---------- Derived stats ---------- */
function totalToday() { return todayLog().reduce((s,e)=>s+e.caffeineMg, 0); }
function currentCaffeine() { return caffeineAtTime(new Date()); }
function remainingBudget() { return Math.max(0, (parseFloat(settings.dailyLimit)||400) - totalToday()); }
function lastCutoffTime(key) {
  return minutesToTime(timeToMinutes(plannedBedtimeFor(key || todayKey())) - cutoffHours()*60);
}
function isAfterCutoff(timeStr, key) {
  return timeToMinutes(timeStr) > timeToMinutes(lastCutoffTime(key));
}

/* ---------- History (last N days) ---------- */
function getHistory(days) {
  const out = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = dateKey(d);
    out.push({
      date: key,
      label: d.toLocaleDateString(undefined, { weekday:'short', month:'short', day:'numeric' }),
      caffeine: totalForDate(key),
      drinks: logForDate(key).length,
      sleep: sleepForDate(key),
    });
  }
  return out;
}

/* ---------- Sleep record CRUD ---------- */
function addSleepRecord({ date, bedtime, waketime, quality, notes }) {
  const existing = sleepLogs.findIndex(s => s.date === date);
  const rec = { id: Date.now()+Math.random(), date, bedtime, waketime, quality: Number(quality), notes: notes||'', timestamp: Date.now() };
  if (existing >= 0) sleepLogs[existing] = { ...sleepLogs[existing], ...rec, id: sleepLogs[existing].id };
  else sleepLogs.push(rec);
  saveSleepLogs();
}
function deleteSleepRecord(date) {
  sleepLogs = sleepLogs.filter(s => s.date !== date);
  saveSleepLogs();
}

/* ---------- Sleep analysis ---------- */
function sleepAnalysis() {
  const bed = getNextBedtime();
  const hoursToBed = (bed - new Date()) / 3600000;
  const cafAtBed = caffeineAtTime(bed);
  const adj = cafAtBed * sensitivityFactor();
  let level, color, advice;
  if (adj < 25)      { level='Excellent'; color='green';  advice='Caffeine should be mostly cleared. Great conditions for deep sleep.'; }
  else if (adj < 50) { level='Good';      color='green';  advice='Minimal caffeine left. You should sleep well with little disruption.'; }
  else if (adj < 100){ level='Fair';      color='yellow'; advice='Some caffeine remains — you may take longer to fall asleep and have lighter sleep.'; }
  else if (adj < 150){ level='Poor';      color='orange'; advice='Significant caffeine at bedtime. Expect trouble falling asleep and frequent awakenings.'; }
  else               { level='Very poor'; color='red';    advice='High caffeine will strongly disrupt your sleep. Avoid more caffeine and consider a later bedtime.'; }
  const lastSafeMin = bed.getHours()*60 + bed.getMinutes() - cutoffHours()*60;
  return { bed, hoursToBed, cafAtBed, level, color, advice, lastSafeTime: minutesToTime(lastSafeMin) };
}

/* ---------- Date ↔ sleep correlation helpers ---------- */
function parseDateKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function shiftDateKey(key, days) {
  const d = parseDateKey(key);
  d.setDate(d.getDate() + days);
  return dateKey(d);
}
/* A sleep record dated D is the night that ended on the morning of D.
   So a bedtime of 23:00 belongs to the previous calendar day, while a
   bedtime of 01:30 belongs to D itself. */
function bedtimeDateFor(dateStr, bedtime) {
  const bm = timeToMinutes(bedtime || settings.bedtime);
  const dt = parseDateKey(dateStr);
  dt.setHours(Math.floor(bm / 60), bm % 60, 0, 0);
  if (bm >= 12 * 60) dt.setDate(dt.getDate() - 1);
  return dt;
}
function predictLevel(adjMg) {
  if (adjMg < 25)  return { key: 'excellent', color: 'green' };
  if (adjMg < 50)  return { key: 'good',      color: 'green' };
  if (adjMg < 100) return { key: 'fair',      color: 'yellow' };
  if (adjMg < 150) return { key: 'poor',      color: 'orange' };
  return { key: 'verypoor', color: 'red' };
}
/* Combine a night's drinks with that night's sleep record. */
function sleepCorrelation(rec) {
  if (!rec || !rec.date) return null;
  const bedtime = rec.bedtime || settings.bedtime;
  const bedDT = bedtimeDateFor(rec.date, bedtime);
  const from = new Date(bedDT.getTime() - 24 * 3600000);
  const nightDrinks = log
    .filter(e => {
      const ts = new Date(e.timestamp);
      return ts <= bedDT && ts >= from;
    })
    .sort((a, b) => a.timestamp - b.timestamp);
  const cafAtBed = caffeineAtTime(bedDT);
  const adjAtBed = cafAtBed * sensitivityFactor();
  const lastDrink = nightDrinks.length ? nightDrinks[nightDrinks.length - 1] : null;
  const safeDT = new Date(bedDT.getTime() - cutoffHours() * 3600000);
  return {
    date: rec.date,
    prevDayKey: dateKey(bedDT),
    bedtime,
    waketime: rec.waketime,
    quality: rec.quality != null ? Number(rec.quality) : null,
    bedDT,
    nightDrinks,
    totalMg: Math.round(nightDrinks.reduce((s, e) => s + e.caffeineMg, 0)),
    cafAtBed,
    adjAtBed,
    lastDrink,
    hoursSinceLast: lastDrink ? (bedDT - new Date(lastDrink.timestamp)) / 3600000 : null,
    predicted: predictLevel(adjAtBed),
    latestSafe: minutesToTime(timeToMinutes(bedtime) - cutoffHours() * 60),
    drinksAfterSafe: nightDrinks.filter(e => new Date(e.timestamp) > safeDT),
  };
}
/* Compare the predicted impact with the sleep quality the user recorded. */
function correlationVerdict(c) {
  if (!c || c.quality == null) return null;
  const q = c.quality;
  const mg = Math.round(c.cafAtBed);
  const bad = { fair: 1, poor: 1, verypoor: 1 }[c.predicted.key];
  if (q >= 4 && bad)  return { tone: 'green',  key: 'corr.tip.lenient',   vars: { mg, q, time: c.latestSafe } };
  if (q <= 2 && !bad) return { tone: 'yellow', key: 'corr.tip.other',     vars: { mg, q, time: c.latestSafe } };
  if (q <= 2)         return { tone: 'red',    key: 'corr.tip.matchBad',  vars: { mg, q, time: c.latestSafe } };
  if (q >= 4)         return { tone: 'green',  key: 'corr.tip.matchGood', vars: { mg, q, time: c.latestSafe } };
  return { tone: 'yellow', key: 'corr.tip.fair', vars: { mg, q, time: c.latestSafe } };
}

/* ---------- Verdict: "Can I still drink it tonight?" ---------- */
function verdict() {
  const now = new Date();
  const bed = getNextBedtime();
  const hoursToBed = (bed - now) / 3600000;
  const half = parseFloat(settings.halflife) || 5;
  const fac = sensitivityFactor();
  const cutoff = cutoffHours();
  const current = currentCaffeine();
  const hypoAdd = 100; // simulate a typical coffee
  const remainingFromHypo = hoursToBed > 0 ? caffeineRemaining(hypoAdd, hoursToBed, half) : hypoAdd;
  const cafAtBedWithHypo = caffeineAtTime(bed) + remainingFromHypo;
  const adj = cafAtBedWithHypo * fac;

  let title, color, detail;
  if (log.length === 0) {
    title = 'Yes — but mind the clock!';
    color = 'green';
    detail = `You haven't logged caffeine today. For the best sleep, finish your last caffeinated drink by <b>${lastCutoffTime(todayKey())}</b> (${cutoff}h before bedtime).`;
  } else if (hoursToBed < cutoff) {
    title = 'Not recommended';
    color = 'red';
    detail = `It's less than ${cutoff}h until bedtime. A coffee now would leave ~<b>${Math.round(remainingFromHypo)} mg</b> in your system at bedtime, likely disrupting sleep.`;
  } else if (adj < 50) {
    title = 'Yes, you can';
    color = 'green';
    detail = `A coffee (~100 mg) now would leave only ~<b>${Math.round(remainingFromHypo)} mg</b> by bedtime — well within a safe range. Enjoy!`;
  } else if (adj < 100) {
    title = 'Maybe — choose light';
    color = 'yellow';
    detail = `A coffee now would leave ~<b>${Math.round(remainingFromHypo)} mg</b> at bedtime. Consider a smaller serving or decaf to be safe.`;
  } else {
    title = 'Better skip it';
    color = 'orange';
    detail = `With your current load plus a new drink, you'd have ~<b>${Math.round(cafAtBedWithHypo)} mg</b> at bedtime. Sleep quality will likely suffer.`;
  }
  return { title, color, detail, hoursToBed, current };
}

/* ---------- Toast ---------- */
function toast(msg) {
  const c = document.getElementById('toastContainer');
  if (!c) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  c.appendChild(el);
  setTimeout(() => el.remove(), 3100);
}

/* ---------- i18n (English / 中文) ---------- */
const I18N = {
  en: {
    // nav
    'nav.home': 'Home', 'nav.tracker': 'Drink Tracker', 'nav.cutoff': 'Caffeine Cut-off',
    'nav.sleep': 'Sleep Tracker', 'nav.history': 'History & Insights',
    'brand': '☕ Can I Still Drink It Tonight?', 'lang.en': 'EN', 'lang.zh': '中',
    // common
    'common.footer': 'Estimates are general guidance, not medical advice.',
    'common.add': 'Add', 'common.save': 'Save', 'common.delete': 'Delete', 'common.clear': 'Clear all',
    'common.mg': 'mg', 'common.ml': 'ml',
    // home
    'home.subtitle': 'Here is your daily caffeine overview.',
    'home.card1.title': "☕ Today's Caffeine Intake",
    'home.card1.drinks': '{n} drinks today', 'home.card1.drinkOne': '{n} drink today',
    'home.card2.title': '⏰ Recommended Cut-off Time',
    'home.card2.desc': 'Recommended time to stop drinking caffeine.',
    'home.card2.bedtime': 'Planned bedtime: {time}',
    'home.card2.planNote': 'Adjust today’s plan in Drink Tracker',
    'home.status.title': "📋 Today's Status",
    'home.status.within': '✅ You are still within your recommended caffeine time.',
    'home.status.after': '⚠️ You have consumed caffeine after your recommended cut-off time ({time}).',
    'home.status.none': "🍃 You haven't recorded any drinks today.",
    'home.drinks.title': "🥤 Today's Drink Records",
    'home.drinks.empty': 'No drinks recorded today.',
    'home.quick.btn': '+ Record a Drink',
    'home.sleep.title': '😴 Sleep Summary',
    'home.sleep.empty': "You haven't recorded your sleep yet.",
    'home.sleep.duration': 'Last recorded sleep duration',
    'home.sleep.quality': 'Sleep quality ({q}/5) · {date}',
    'greet.morning': 'Good Morning! 🌅', 'greet.afternoon': 'Good Afternoon! ☀️', 'greet.evening': 'Good Evening! 🌙',
    // log
    'log.title': '☕ Drink Tracker',
    'log.subtitle': "Add every caffeinated beverage you have today. We'll track how it metabolizes over time.",
    'log.add.title': '➕ Add a Drink',
    'log.beverage': 'Beverage', 'log.amount': 'Amount (ml)', 'log.time': 'Time consumed',
    'log.date': 'Date consumed',
    'log.planBed': 'Planned bedtime that day',
    'log.planHint': "Used for this day's caffeine cut-off and bedtime analysis.",
    'log.addBtn': 'Add to log',
    'log.logged.titleAll': '📝 All Drink Records',
    'log.dayTotal': '{mg} mg · {n} drinks',
    'log.dayTotalOne': '{mg} mg · 1 drink',
    'log.logged.empty': 'No drinks logged yet.',
    'log.clearBtn': 'Clear all',
    'log.cutoff.note': '⏰ Recommended cut-off: finish your last caffeinated drink by <b>{time}</b> ({h}h before bedtime).',
    'log.cutoff.late': "⏰ It's past your cut-off time of <b>{time}</b>. Caffeine now may disrupt your sleep — consider decaf or water instead.",
    'log.daily.title': '📊 Daily Caffeine Budget',
    'log.quick.preset': 'Quick sizes',
    'log.live.caffeine': '≈ {mg} mg caffeine',
    // caffeine ↔ sleep correlation
    'corr.title': '🛏️ Caffeine & Sleep Correlation',
    'corr.sub': 'Drinks on {date} affect the sleep that ends on the morning of {next}.',
    'corr.intake': 'Caffeine that day',
    'corr.lastDrink': 'Last drink',
    'corr.cups': '{n} drinks',
    'corr.cupsOne': '1 drink',
    'corr.sleepRec': 'Sleep record',
    'corr.noSleepRec': 'Not recorded yet',
    'corr.none': 'No drinks logged.',
    'corr.atBed': 'Caffeine at bedtime',
    'corr.plannedBed': 'Planned bedtime {time}',
    'corr.actualBed': 'Bed {bed} → wake {wake}',
    'corr.sleepHours': '{h} h in bed',
    'corr.latestSafe': 'Recommended last drink: before {time}',
    'corr.exceeded': '⚠️ {n} drink(s) were consumed after {time}.',
    'corr.noSleep': 'No sleep record for {next} yet — showing a projection from your planned bedtime. Add a record to compare with how you actually slept.',
    'corr.addSleep': 'Record sleep for {next} →',
    'corr.tip.lenient': 'About {mg} mg of caffeine was estimated at bedtime, yet you rated that night {q}/5. Your sensitivity may be lower than your settings assume — consider lowering it in Settings.',
    'corr.tip.other': 'Only ~{mg} mg remained at bedtime, but you rated that night {q}/5. Caffeine may not be the main cause — stress, schedule or screen time could be involved.',
    'corr.tip.matchBad': '~{mg} mg remained at bedtime and you rated that night {q}/5 — the two match. Try making {time} your last caffeinated drink.',
    'corr.tip.matchGood': '~{mg} mg remained at bedtime and you rated that night {q}/5 — a good match. Keep finishing caffeine before {time}.',
    'corr.tip.fair': '~{mg} mg remained at bedtime and you rated that night {q}/5 (fair). Finishing your last drink before {time} should help.',
    // cutoff
    'cutoff.title': '⏰ Caffeine Cut-off',
    'cutoff.subtitle': 'See how your caffeine decays over the next 24 hours and find your recommended cut-off time.',
    'cutoff.summary.title': '🌙 Tonight at a Glance',
    'cutoff.cafBedtime': 'Caffeine at bedtime',
    'cutoff.cutoffTime': 'Recommended cut-off',
    'cutoff.hoursBed': 'Hours to bedtime',
    'cutoff.quality': 'Projected sleep quality',
    'cutoff.chart.title': '📈 24-Hour Caffeine Metabolism',
    'cutoff.legend.caf': 'Caffeine level', 'cutoff.legend.bed': 'Your bedtime',
    'cutoff.tip': '💡 Each caffeinated drink you add shifts this curve upward. Log drinks to see the real picture.',
    'cutoff.stat.hrsBed': 'Hours until bedtime',
    'cutoff.stat.cafBed': 'Caffeine at bedtime',
    'cutoff.stat.lastSafe': 'Last safe caffeine time',
    'cutoff.chart.title': '📈 Caffeine Metabolism (Next 24h)',
    'cutoff.legend.bed': 'Bedtime',
    'cutoff.chart.tip': 'The curve shows estimated caffeine concentration using your half-life of <b>{h}</b>h.',
    'cutoff.quality.title': '😴 Projected Sleep Quality',
    'cutoff.quality.cafAtBed': 'Estimated caffeine at bedtime (<b>{t}</b>)',
    'cutoff.quality.tip': '💡 Based on your <b>{s}</b> sensitivity, aim for no caffeine after <b>{t}</b> (<b>{h}</b>h before bed).',
    'cutoff.planNote': 'Using today’s planned bedtime <b>{time}</b> — change it in Drink Tracker.',
    // sleep analysis levels & advice
    'sleep.level.excellent': 'Excellent', 'sleep.level.good': 'Good', 'sleep.level.fair': 'Fair',
    'sleep.level.poor': 'Poor', 'sleep.level.verypoor': 'Very poor',
    'sleep.advice.excellent': 'Caffeine should be mostly cleared. Great conditions for deep sleep.',
    'sleep.advice.good': 'Minimal caffeine left. You should sleep well with little disruption.',
    'sleep.advice.fair': 'Some caffeine remains — you may take longer to fall asleep and have lighter sleep.',
    'sleep.advice.poor': 'Significant caffeine at bedtime. Expect trouble falling asleep and frequent awakenings.',
    'sleep.advice.verypoor': 'High caffeine will strongly disrupt your sleep. Avoid more caffeine and consider a later bedtime.',
    'sleep.quality.1': '1 — Very poor', 'sleep.quality.2': '2 — Poor', 'sleep.quality.3': '3 — Fair',
    'sleep.quality.4': '4 — Good', 'sleep.quality.5': '5 — Excellent',
    // sleep tracker
    'sleept.title': '🛏️ Sleep Tracker',
    'sleept.subtitle': 'Record your bedtime, wake-up time and sleep quality each day to spot trends.',
    'sleept.form.title': "📝 Record Last Night's Sleep",
    'sleept.date': 'Date', 'sleept.quality': 'Sleep quality (1–5)',
    'sleept.bedtime': 'Bedtime', 'sleept.wake': 'Wake-up time', 'sleept.notes': 'Notes (optional)',
    'sleept.saveBtn': '💾 Save sleep record', 'sleept.delBtn': 'Delete', 'sleept.saved': '✓ Saved.',
    'sleept.list.title': '📅 Recent Sleep Records',
    'sleept.list.empty': 'No sleep records yet.',
    'sleept.stats.title': '📊 Your Sleep at a Glance',
    'sleept.stats.avgQ': 'Avg sleep quality (last 14 days)',
    'sleept.stats.avgD': 'Avg sleep duration', 'sleept.stats.count': 'Total records',
    'sleept.nightInfo': 'Previous evening ({date})',
    'sleept.nightCaf': '{mg} mg caffeine · last drink {time} · ~{atBed} mg at bedtime',
    'sleept.nightNone': 'No drinks logged for the previous evening.',
    'sleept.corrMatch': 'Your rating {q}/5 · predicted impact {p}',
    'sleept.cafShort': '{mg} mg',
    // history
    'history.title': '📊 History & Insights',
    'history.subtitle': 'Review your past caffeine and sleep records to spot patterns over time.',
    'history.days.title': '📅 Last 14 Days',
    'history.days.note': 'Sleep quality shown as ★ (1–5). Days over your daily limit are highlighted in red.',
    'history.tips.title': '🧠 Caffeine & Sleep Tips for Students',
    'history.ref.title': '☕ Caffeine in Common Drinks',
    'history.ref.sub': 'Values are approximate and vary by brand, brew strength, and serving size.',
    'history.ref.tip': '💡 To log a drink quickly, go to Drink Tracker and pick from the dropdown.',
    'history.sleep.title': '😴 Sleep Quality Thresholds',
    'history.tbl.day': 'Day', 'history.tbl.caf': 'Caffeine', 'history.tbl.drinks': 'Drinks',
    'history.tbl.quality': 'Sleep quality', 'history.tbl.bedwake': 'Bed → Wake',
    'history.tbl.beverage': 'Beverage', 'history.tbl.serving': 'Typical serving',
    'history.tip1.t': '⏱️ Half-life matters', 'history.tip1.b': "Caffeine's half-life averages 4–6 hours. At 5h, a 100 mg coffee at 4 PM still leaves ~25 mg by 2 AM.",
    'history.tip2.t': '🚫 6-hour rule', 'history.tip2.b': "No caffeine for at least 6h before bed — 8–10h if you're sensitive.",
    'history.tip3.t': '📊 Hidden caffeine', 'history.tip3.b': 'Energy drinks, pre-workout, chocolate, and some sodas contain caffeine.',
    'history.tip4.t': '😴 Quality over quantity', 'history.tip4.b': 'Even if you fall asleep, caffeine reduces deep sleep, so you wake up less rested.',
    'history.tip5.t': '☕ Switch after noon', 'history.tip5.b': 'Try decaf or herbal tea in the afternoon — chamomile, peppermint, rooibos are caffeine-free.',
    'history.tip6.t': '💧 Stay hydrated', 'history.tip6.b': 'Caffeine is mildly diuretic. Pair each coffee with water to reduce jitters.',
    'history.thresh.excellent.n': '< 25 mg', 'history.thresh.excellent.l': 'Excellent — caffeine mostly cleared',
    'history.thresh.good.n': '25–50 mg', 'history.thresh.good.l': 'Good — minimal disruption',
    'history.thresh.fair.n': '50–100 mg', 'history.thresh.fair.l': 'Fair — lighter, delayed sleep',
    'history.thresh.poor.n': '100+ mg', 'history.thresh.poor.l': 'Poor — significant disruption',
    // settings
    'settings.title': '⚙️ Your Settings',
    'settings.subtitle': 'Personalise your caffeine and sleep targets. Saved automatically to your device.',
    'settings.bedtime': 'Bedtime', 'settings.wake': 'Wake-up time',
    'settings.halflife': 'Caffeine half-life (hours)',
    'settings.limit': 'Daily caffeine limit (mg)',
    'settings.sensitivity': 'Caffeine sensitivity',
    'settings.sens.low': 'Low — tolerate caffeine well',
    'settings.sens.normal': 'Normal — average sensitivity',
    'settings.sens.high': 'High — very sensitive to caffeine',
    'settings.reset': 'Reset to defaults',
    'settings.about.title': 'ℹ️ About these settings',
    'settings.about.hl': '<b>Half-life</b> — average 4–6h; sensitive/pregnant people or some meds can extend to 8–10h.',
    'settings.about.limit': '<b>Daily limit</b> — FDA suggests up to 400 mg/day for most adults; lower if you feel jittery.',
    'settings.about.sens': '<b>Sensitivity</b> — adjusts the thresholds for status and sleep-quality predictions.',
    'settings.about.bedtime': '<b>Bedtime / wake time</b> — default values. A planned bedtime saved in the Drink Tracker overrides them for that day.',
    'settings.data.title': '🗂️ Data Management',
    'settings.data.desc': 'Clear all locally stored data: drink logs, sleep records, daily bedtime plans, and reset settings. Cannot be undone.',
    'settings.data.cleared': '✓ All data cleared.',
    'settings.data.btn': '🧹 Clear all data',
    'settings.saved': '✓ Saved',
  },
  zh: {
    // nav
    'nav.home': '首页', 'nav.tracker': '饮品记录', 'nav.cutoff': '咖啡因截止时间',
    'nav.sleep': '睡眠记录', 'nav.history': '历史与洞察',
    'brand': '☕ 今晚还能喝吗？', 'lang.en': 'EN', 'lang.zh': '中',
    // common
    'common.footer': '估算数据仅供参考，不构成医疗建议。',
    'common.add': '添加', 'common.save': '保存', 'common.delete': '删除', 'common.clear': '全部清空',
    'common.mg': '毫克', 'common.ml': '毫升',
    // home
    'home.subtitle': '这是你今日的咖啡因概览。',
    'home.card1.title': '☕ 今日咖啡因摄入',
    'home.card1.drinks': '今日 {n} 杯', 'home.card1.drinkOne': '今日 {n} 杯',
    'home.card2.title': '⏰ 建议截止时间',
    'home.card2.desc': '建议在此时间后停止摄入咖啡因。',
    'home.card2.bedtime': '计划就寝时间：{time}',
    'home.card2.planNote': '可在饮品记录中调整今日计划',
    'home.status.title': '📋 今日状态',
    'home.status.within': '✅ 你仍在建议的咖啡因摄入时段内。',
    'home.status.after': '⚠️ 你已在建议截止时间（{time}）之后摄入咖啡因。',
    'home.status.none': '🍃 你今天还没有记录任何饮品。',
    'home.drinks.title': '🥤 今日饮品记录',
    'home.drinks.empty': '今天还没有饮品记录。',
    'home.quick.btn': '+ 记录一杯饮品',
    'home.sleep.title': '😴 睡眠摘要',
    'home.sleep.empty': '你还没有记录睡眠。',
    'home.sleep.duration': '最近一次睡眠时长',
    'home.sleep.quality': '睡眠质量（{q}/5）· {date}',
    'greet.morning': '早上好！🌅', 'greet.afternoon': '下午好！☀️', 'greet.evening': '晚上好！🌙',
    // log
    'log.title': '☕ 饮品记录',
    'log.subtitle': '记录你今天喝的每一杯含咖啡因饮品，我们会追踪它在体内的代谢过程。',
    'log.add.title': '➕ 添加饮品',
    'log.beverage': '饮品', 'log.amount': '容量（毫升）', 'log.time': '饮用时间',
    'log.date': '饮用日期',
    'log.planBed': '当天计划入睡时间',
    'log.planHint': '用于计算当天的咖啡因截止时间与就寝分析。',
    'log.addBtn': '加入记录',
    'log.logged.titleAll': '📝 全部饮品记录',
    'log.dayTotal': '{mg} 毫克 · {n} 杯',
    'log.dayTotalOne': '{mg} 毫克 · 1 杯',
    'log.logged.empty': '还没有记录任何饮品。',
    'log.clearBtn': '全部清空',
    'log.cutoff.note': '⏰ 建议在 <b>{time}</b> 前喝完最后一杯含咖啡因饮品（就寝前 {h} 小时）。',
    'log.cutoff.late': '⏰ 现在已过截止时间 <b>{time}</b>。此时摄入咖啡因可能影响睡眠，建议选择低因或水。',
    'log.daily.title': '📊 每日咖啡因预算',
    'log.quick.preset': '快捷容量',
    'log.live.caffeine': '≈ {mg} 毫克咖啡因',
    // caffeine ↔ sleep correlation
    'corr.title': '🛏️ 饮品与睡眠对照',
    'corr.sub': '{date} 饮用的饮品会影响 {next} 早上的睡眠记录。',
    'corr.intake': '当日咖啡因',
    'corr.lastDrink': '最后一杯',
    'corr.cups': '{n} 杯',
    'corr.cupsOne': '1 杯',
    'corr.sleepRec': '睡眠记录',
    'corr.noSleepRec': '尚未记录',
    'corr.none': '当日没有饮品记录。',
    'corr.atBed': '就寝时残留',
    'corr.plannedBed': '计划就寝 {time}',
    'corr.actualBed': '就寝 {bed} → 起床 {wake}',
    'corr.sleepHours': '卧床 {h} 小时',
    'corr.latestSafe': '建议最后一杯：{time} 之前',
    'corr.exceeded': '⚠️ 有 {n} 杯在 {time} 之后饮用。',
    'corr.noSleep': '还没有记录 {next} 早上的睡眠——下方按你设定的就寝时间进行估算。记录后即可与实际睡眠质量对比。',
    'corr.addSleep': '去记录 {next} 的睡眠 →',
    'corr.tip.lenient': '就寝时预计残留约 {mg} 毫克咖啡因，但你记录的睡眠仍有 {q}/5。你的实际敏感度可能低于设置——可在「设置」中调低敏感度。',
    'corr.tip.other': '就寝时仅残留约 {mg} 毫克，但你记录的睡眠为 {q}/5。咖啡因可能不是主因——压力、作息或屏幕时间也可能有影响。',
    'corr.tip.matchBad': '就寝时残留约 {mg} 毫克，与你记录的 {q}/5 一致。建议把最后一杯提前到 {time} 前。',
    'corr.tip.matchGood': '就寝时残留约 {mg} 毫克，与 {q}/5 的良好睡眠一致。继续保持 {time} 前结束咖啡因的习惯。',
    'corr.tip.fair': '就寝时残留约 {mg} 毫克，睡眠质量为 {q}/5（一般）。把最后一杯提前到 {time} 前会有帮助。',
    // cutoff
    'cutoff.title': '⏰ 咖啡因截止时间',
    'cutoff.subtitle': '查看未来 24 小时咖啡因的代谢曲线，找到你的建议截止时间。',
    'cutoff.summary.title': '🌙 今晚一览',
    'cutoff.cafBedtime': '就寝时体内咖啡因',
    'cutoff.cutoffTime': '建议截止时间',
    'cutoff.hoursBed': '距就寝时间',
    'cutoff.quality': '预计睡眠质量',
    'cutoff.chart.title': '📈 24 小时咖啡因代谢曲线',
    'cutoff.legend.caf': '咖啡因含量', 'cutoff.legend.bed': '你的就寝时间',
    'cutoff.tip': '💡 每添加一杯含咖啡因饮品，曲线都会上移。记录饮品以查看真实情况。',
    'cutoff.stat.hrsBed': '距就寝时间',
    'cutoff.stat.cafBed': '就寝时体内咖啡因',
    'cutoff.stat.lastSafe': '最后安全摄入时间',
    'cutoff.chart.title': '📈 咖啡因代谢曲线（未来 24 小时）',
    'cutoff.legend.bed': '就寝时间',
    'cutoff.chart.tip': '曲线基于你的 <b>{h}</b> 小时半衰期估算咖啡因浓度。',
    'cutoff.quality.title': '😴 预计睡眠质量',
    'cutoff.quality.cafAtBed': '就寝时（<b>{t}</b>）估算咖啡因含量',
    'cutoff.quality.tip': '💡 基于你的 <b>{s}</b> 敏感度，建议在 <b>{t}</b> 后不再摄入咖啡因（睡前 <b>{h}</b> 小时）。',
    'cutoff.planNote': '按今日计划就寝时间 <b>{time}</b> 计算——可在饮品记录中修改。',
    // sleep analysis levels & advice
    'sleep.level.excellent': '优秀', 'sleep.level.good': '良好', 'sleep.level.fair': '一般',
    'sleep.level.poor': '较差', 'sleep.level.verypoor': '很差',
    'sleep.advice.excellent': '咖啡因基本已代谢完毕，深度睡眠条件良好。',
    'sleep.advice.good': '残留咖啡因很少，应该能睡得不错，干扰较小。',
    'sleep.advice.fair': '仍有部分咖啡因残留——可能需要更长时间入睡，睡眠较浅。',
    'sleep.advice.poor': '就寝时咖啡因含量较高，预计入睡困难且易醒。',
    'sleep.advice.verypoor': '高咖啡因将严重干扰睡眠。避免再摄入，可考虑推迟就寝。',
    'sleep.quality.1': '1 — 很差', 'sleep.quality.2': '2 — 较差', 'sleep.quality.3': '3 — 一般',
    'sleep.quality.4': '4 — 良好', 'sleep.quality.5': '5 — 优秀',
    // sleep tracker
    'sleept.title': '🛏️ 睡眠记录',
    'sleept.subtitle': '每天记录就寝、起床时间和睡眠质量，发现规律。',
    'sleept.form.title': '📝 记录昨晚睡眠',
    'sleept.date': '日期', 'sleept.quality': '睡眠质量（1–5）',
    'sleept.bedtime': '就寝时间', 'sleept.wake': '起床时间', 'sleept.notes': '备注（选填）',
    'sleept.saveBtn': '💾 保存睡眠记录', 'sleept.delBtn': '删除', 'sleept.saved': '✓ 已保存。',
    'sleept.list.title': '📅 近期睡眠记录',
    'sleept.list.empty': '还没有睡眠记录。',
    'sleept.stats.title': '📊 睡眠概览',
    'sleept.stats.avgQ': '平均睡眠质量（近 14 天）',
    'sleept.stats.avgD': '平均睡眠时长', 'sleept.stats.count': '记录总数',
    'sleept.nightInfo': '前一晚（{date}）',
    'sleept.nightCaf': '咖啡因 {mg} 毫克 · 最后一杯 {time} · 就寝时残留约 {atBed} 毫克',
    'sleept.nightNone': '前一晚没有饮品记录。',
    'sleept.corrMatch': '你的评分 {q}/5 · 预测影响 {p}',
    'sleept.cafShort': '{mg} 毫克',
    // history
    'history.title': '📊 历史与洞察',
    'history.subtitle': '回顾过去的咖啡因和睡眠记录，发现规律。',
    'history.days.title': '📅 最近 14 天',
    'history.days.note': '睡眠质量以 ★ 表示（1–5）。超过每日限额的日期以红色高亮。',
    'history.tips.title': '🧠 学生咖啡因与睡眠小贴士',
    'history.ref.title': '☕ 常见饮品咖啡因含量',
    'history.ref.sub': '数值仅供参考，因品牌、冲泡浓度和容量而异。',
    'history.ref.tip': '💡 想快速记录饮品？前往饮品记录从下拉菜单选择。',
    'history.sleep.title': '😴 睡眠质量参考',
    'history.tbl.day': '日期', 'history.tbl.caf': '咖啡因', 'history.tbl.drinks': '杯数',
    'history.tbl.quality': '睡眠质量', 'history.tbl.bedwake': '就寝→起床',
    'history.tbl.beverage': '饮品', 'history.tbl.serving': '常见容量',
    'history.tip1.t': '⏱️ 半衰期很重要', 'history.tip1.b': '咖啡因半衰期平均 4–6 小时。以 5 小时计，下午 4 点一杯 100mg 咖啡，凌晨 2 点体内仍残留约 25mg。',
    'history.tip2.t': '🚫 6 小时原则', 'history.tip2.b': '睡前至少 6 小时不摄入咖啡因——敏感者需 8–10 小时。',
    'history.tip3.t': '📊 隐藏咖啡因', 'history.tip3.b': '能量饮料、运动前补剂、巧克力和部分汽水都含有咖啡因。',
    'history.tip4.t': '😴 质量重于数量', 'history.tip4.b': '即使能入睡，咖啡因也会减少深度睡眠，醒来仍感疲惫。',
    'history.tip5.t': '☕ 午后换低因', 'history.tip5.b': '下午试试低因咖啡或花草茶——洋甘菊、薄荷、路易波士均不含咖啡因。',
    'history.tip6.t': '💧 多喝水', 'history.tip6.b': '咖啡因有利尿作用，每杯咖啡配一杯水可减轻心悸。',
    'history.thresh.excellent.n': '< 25 mg', 'history.thresh.excellent.l': '优秀——咖啡因基本代谢完',
    'history.thresh.good.n': '25–50 mg', 'history.thresh.good.l': '良好——干扰很小',
    'history.thresh.fair.n': '50–100 mg', 'history.thresh.fair.l': '一般——睡眠变浅、入睡推迟',
    'history.thresh.poor.n': '100+ mg', 'history.thresh.poor.l': '较差——明显干扰',
    // settings
    'settings.title': '⚙️ 个人设置',
    'settings.subtitle': '个性化你的咖啡因和睡眠目标。自动保存到本地设备。',
    'settings.bedtime': '就寝时间', 'settings.wake': '起床时间',
    'settings.halflife': '咖啡因半衰期（小时）',
    'settings.limit': '每日咖啡因限额（毫克）',
    'settings.sensitivity': '咖啡因敏感度',
    'settings.sens.low': '低 — 对咖啡因耐受较好',
    'settings.sens.normal': '普通 — 一般敏感度',
    'settings.sens.high': '高 — 对咖啡因非常敏感',
    'settings.reset': '恢复默认',
    'settings.about.title': 'ℹ️ 关于这些设置',
    'settings.about.hl': '<b>半衰期</b> — 平均 4–6 小时；敏感人群、孕妇或某些药物可能延长至 8–10 小时。',
    'settings.about.limit': '<b>每日限额</b> — FDA 建议健康成人每日不超过 400 毫克；如感到焦虑可降低。',
    'settings.about.sens': '<b>敏感度</b> — 调整状态提示与睡眠质量预测的阈值。',
    'settings.about.bedtime': '<b>就寝/起床时间</b> — 默认值；在饮品记录中保存的当天计划入睡时间会覆盖它。',
    'settings.data.title': '🗂️ 数据管理',
    'settings.data.desc': '清空所有本地数据：饮品记录、睡眠记录、每日计划入睡时间，并重置设置。不可撤销。',
    'settings.data.cleared': '✓ 所有数据已清空。',
    'settings.data.btn': '🧹 清空所有数据',
    'settings.saved': '✓ 已保存',
  }
};
// simple template replacement: t('key', {a:1}) replaces {a} with 1
function t(key, vars) {
  const lang = getLang();
  let str = (I18N[lang] && I18N[lang][key]) || (I18N.en[key]) || key;
  if (vars) for (const k in vars) str = str.replace(new RegExp('\\{'+k+'\\}','g'), vars[k]);
  return str;
}
function getLang() { return localStorage.getItem('caf_lang') || 'en'; }
function setLang(lang) {
  localStorage.setItem('caf_lang', lang);
  applyI18n();
  // update nav which is rendered separately
  const nav = document.getElementById('nav');
  if (nav && window.__activeNav) nav.innerHTML = renderNav(window.__activeNav);
  // re-render page-specific dynamic content (each page registers window.__renderPage)
  if (typeof window.__renderPage === 'function') window.__renderPage();
  // re-attach nav toggle / lang button after re-render
  if (typeof initNav === 'function') initNav();
}
function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    el.textContent = t(key);
  });
  document.documentElement.lang = getLang();
}

/* ---------- Theme (light / dark) ---------- */
function getTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}
function setTheme(theme) {
  localStorage.setItem('caf_theme', theme);
  document.documentElement.setAttribute('data-theme', theme);
}

/* ---------- Navigation ---------- */
function renderNav(active) {
  window.__activeNav = active;
  const items = [
    { file:'index.html',        key:'nav.home',    icon:'🏠' },
    { file:'log.html',          key:'nav.tracker', icon:'☕' },
    { file:'sleep.html',        key:'nav.cutoff',  icon:'⏰' },
    { file:'sleep-tracker.html',key:'nav.sleep',   icon:'🛏️' },
    { file:'history.html',      key:'nav.history', icon:'📊' },
  ];
  const lang = getLang();
  const theme = getTheme();
  return `
  <nav class="nav">
    <div class="nav-inner">
      <a href="index.html" class="nav-brand" data-i18n="brand">${t('brand')}</a>
      <button class="nav-toggle" id="navToggle" aria-label="Menu">
        <span></span><span></span><span></span>
      </button>
      <div class="nav-links" id="navLinks">
        ${items.map(i => `<a href="${i.file}" class="${i.file===active?'active':''}" data-i18n="${i.key}">${i.icon} ${t(i.key)}</a>`).join('')}
        <button class="lang-switch" id="themeSwitch" title="Light / Dark" aria-label="Light / Dark">
          ${theme === 'dark' ? '☀️' : '🌙'}
        </button>
        <button class="lang-switch" id="langSwitch" title="Language / 语言">
          ${lang==='en' ? t('lang.zh') : t('lang.en')}
        </button>
      </div>
    </div>
  </nav>`;
}

/* Wire up nav toggle + language switch (call after renderNav) */
function initNav() {
  const toggle = document.getElementById('navToggle');
  const links = document.getElementById('navLinks');
  if (toggle && links) {
    toggle.addEventListener('click', () => {
      links.classList.toggle('open');
    });
  }
  const themeBtn = document.getElementById('themeSwitch');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const next = getTheme() === 'dark' ? 'light' : 'dark';
      setTheme(next);
      themeBtn.textContent = next === 'dark' ? '☀️' : '🌙';
      // let the page redraw anything with theme-dependent colours (e.g. charts)
      if (typeof window.__renderPage === 'function') window.__renderPage();
    });
  }
  const langBtn = document.getElementById('langSwitch');
  if (langBtn) {
    langBtn.addEventListener('click', () => {
      setLang(getLang() === 'en' ? 'zh' : 'en');
      initNav();
    });
  }
}

/* expose to pages */
window.CafApp = {
  DRINK_DB, DEFAULTS, settings,
  get log(){return log;}, setLog(v){log=v;},
  get sleepLogs(){return sleepLogs;},
  loadSettings, saveSettings, resetSettings, loadLog, saveLog,
  dateKey, todayKey, logForDate, todayLog, totalForDate,
  parseDateKey, shiftDateKey, bedtimeDateFor,
  plannedBedtimeFor, hasPlannedBedtime, setPlannedBedtime, resetPlannedBedtimes, bedtimeDateTime,
  sleepCorrelation, correlationVerdict, predictLevel,
  sleepForDate, addSleepRecord, deleteSleepRecord,
  fmtTime, timeToMinutes, minutesToTime, getNextBedtime,
  caffeineRemaining, caffeineAtTime, sensitivityFactor, cutoffHours,
  totalToday, currentCaffeine, remainingBudget,
  lastCutoffTime, isAfterCutoff, getHistory,
  sleepAnalysis, verdict, toast, renderNav, initNav,
  getLang, setLang, t, applyI18n, getTheme, setTheme,
};
