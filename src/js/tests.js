// 受け入れ条件(要件6章)の確認。test.html をブラウザで開くと実行される。
import { addDays, dow, isHoliday } from "./dates.js";
import { sampleState, PRESETS, newId } from "./defaults.js";
import * as SC from "./schedule.js";
import { buildIcs } from "./ics.js";
import { mergeStates, joinStates } from "./sync.js";

const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail });

// Web版の sched() をそのまま写したもの(比較用)
function webSched(q, qs, qe) {
  const S0 = "2026-10-21", E = "2027-02-20", MK = ["2026-12-06", "2026-12-09", "2026-12-16", "2026-12-23"];
  const SP = d => MK.includes(d) || ["2026-12-05", "2027-02-06", "2027-02-13"].includes(d) || d >= "2027-02-17";
  const wdx = s => (dow(s) + 6) % 7, D = [];
  for (let d = qs; d <= qe; d = addDays(d, 1)) if (d >= S0 && d <= E && !SP(d) && wdx(d) != 6) D.push(d);
  const n = D.length, N = q.length, k = q.map(() => 1);
  for (let r = n - N; r > 0; r--) { let b = 0; q.forEach((v, i) => { if (v / k[i] > q[b] / k[b]) b = i; }); k[b]++; }
  const m = {}, pos = [];
  q.forEach((x, i) => { for (let j = 0; j < k[i]; j++) pos.push([(j + .5) * n / k[i], i]); });
  pos.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const dd = q.map(() => []); pos.forEach((x, t) => dd[x[1]].push(D[t]));
  q.forEach((qq, i) => { let dn = 0; dd[i].forEach((ds, j) => { const to = Math.round(qq * (j + 1) / k[i]); m[ds] = { i, from: dn + 1, to }; dn = to; }); });
  return { D, m };
}

const plan = st => { st.plan = SC.generatePlan(st, "2026-10-22"); return st.plan; };

// 1. 本人の設定例: 学習日48日、Web版と同じ結果、同じ分野の連続0日
{
  const st = sampleState(), p = plan(st), web = webSched(st.books[0].areaQ, "2026-11-01", "2026-12-31");
  check("学習日が48日", p.days === 48, `${p.days}日`);
  const dates = Object.keys(p.m).sort();
  const same = dates.length === web.D.length && dates.every(d => {
    const a = p.m[d][0], w = web.m[d];
    return p.m[d].length === 1 && w && a.area === w.i && a.ranges[0][0] === w.from && a.ranges.at(-1)[1] === w.to;
  });
  check("Web版と同じ割り振り", same);
  let consec = 0;
  for (let i = 1; i < dates.length; i++) if (p.m[dates[i]][0].area === p.m[dates[i - 1]][0].area) consec++;
  check("同じ分野が続く日が0日", consec === 0, `${consec}日`);
  const total = Object.values(p.m).flat().reduce((a, x) => a + x.n, 0);
  check("割り振った問題数の合計 = 入力した合計(2300)", total === 2300, `${total}問`);
  check("学習時間帯からはみ出す日がない", SC.overflowDays(st).length === 0, SC.overflowDays(st).join(","));
  const t = SC.computeDay(st, dates[0]);
  check("時間割が17:00から始まる", t[0].label.startsWith("17:00-"), t[0].label);
  check("実習中は症例メモの時間を取る", t.some(x => x.label.includes("症例")), t.map(x => x.label).join(" / "));
  const sun = SC.computeDay(st, "2026-11-08");
  check("復習の日は過去問を入れない", sun.every(x => !x.assign) && sun.some(x => x.label.includes("今週の分野")), sun[2]?.label);
}

// 2. 入りきらない場合は警告できる
{
  const st = sampleState();
  st.settings.weekday = { start: "17:00", end: "18:00" }; st.settings.holiday = { start: "17:00", end: "18:00" };
  plan(st);
  check("入りきらない日を検出する", SC.overflowDays(st).length > 0, `${SC.overflowDays(st).length}日`);
}

// 3. 祝日に学習しない: 祝日の分は同じ週に寄せ、合計は変わらない
{
  const st = sampleState(); st.settings.holidayStudy = false;
  const p = plan(st), hol = Object.keys(p.m).filter(isHoliday);
  const total = Object.values(p.m).flat().reduce((a, x) => a + x.n, 0);
  const moved = Object.values(p.m).flat().filter(a => a.fromHoliday);
  check("祝日に過去問が入らない", hol.length === 0, hol.join(","));
  check("祝日の分を同じ週に寄せる", moved.length > 0 && moved.every(a => Object.entries(p.m).some(([d, l]) => l.includes(a) && addDays(d, -((dow(d) + 6) % 7)) === addDays(a.fromHoliday, -((dow(a.fromHoliday) + 6) % 7)))), `${moved.length}件`);
  check("祝日に学習しなくても合計は2300", total === 2300, `${total}問`);
}

// 4. 解き残し: 残りの日に配り直す / 復習の日に回す
for (const mode of ["spread", "review"]) {
  const st = sampleState(); st.settings.leftover = mode;
  st.plan = SC.generatePlan(st, "2026-11-01");
  const days = Object.keys(st.plan.m).sort(), d1 = days[0], d2 = days[1];
  st.done[d1] = st.plan.m[d1].map(a => a.key); // 1日目だけ済ませ、2日目は解き残す
  const left = st.plan.m[d2][0];
  st.plan = SC.generatePlan(st, addDays(d2, 2)); // 昨日の分は残すので、2日後に作り直す
  const all = Object.entries(st.plan.m).filter(([d]) => d > d2).flatMap(([, l]) => l);
  const covered = all.filter(a => a.unit === left.unit).some(a => a.ranges.some(([f, t]) => f <= left.ranges[0][0] && left.ranges[0][0] <= t));
  const total = all.reduce((a, x) => a + x.n, 0) + st.plan.m[d1].reduce((a, x) => a + x.n, 0);
  check(`解き残し(${mode === "spread" ? "残りの日" : "復習の日"})を回し先に入れる`, covered);
  check(`解き残し(${mode === "spread" ? "残りの日" : "復習の日"})のあとも合計は2300`, total === 2300, `${total}問`);
  if (mode === "review") {
    const rd = Object.keys(st.plan.m).find(d => st.plan.m[d].some(a => a.carried));
    check("解き残しは次の復習の日(日曜)に入る", rd && dow(rd) === 0, rd);
    check("復習の日の時間割に解き残しが出る", SC.computeDay(st, rd)[0].label.includes("解き残し"), SC.computeDay(st, rd)[0].label);
  }
}

// 4b. 毎日の解き残し(absorbLeftovers): 計画は組み直さず、足すだけ。翌日に終わらせたら吸収する
for (const mode of ["spread", "review"]) {
  const name = mode === "spread" ? "残りの日" : "復習の日";
  const st = sampleState(); st.settings.leftover = mode;
  st.plan = SC.generatePlan(st, "2026-11-01");
  const days = Object.keys(st.plan.m).sort(), d1 = days[0], d2 = days[1];
  st.done[d1] = st.plan.m[d1].map(a => a.key);
  const left = st.plan.m[d2][0], baseBefore = JSON.stringify(Object.entries(st.plan.m).filter(([d]) => d > d2).sort());
  const live = () => Object.entries(st.plan.m).flatMap(([, l]) => l).filter(a => !a.moved).reduce((x, a) => x + a.n, 0);
  // 翌日: まだ回さず「昨日の残り」に出る
  const next = addDays(d2, 1);
  check(`[${name}] 翌日はまだ回さない`, !SC.absorbLeftovers(st, next));
  check(`[${name}] 翌日の画面に昨日の残りが出る`, SC.pendingFromYesterday(st, next).some(a => a.key === left.key));
  // 2日後: 回すが、もとの計画は変えない
  const later = addDays(d2, 2);
  check(`[${name}] 2日後に回す`, SC.absorbLeftovers(st, later));
  const baseAfter = JSON.stringify(Object.entries(st.plan.m).filter(([d]) => d > d2).map(([d, l]) => [d, l.filter(a => !a.extra && !a.carried)]).filter(([, l]) => l.length).sort());
  check(`[${name}] もとの計画は1日もずれない`, baseAfter === baseBefore);
  check(`[${name}] 回したあとも合計は2300`, live() === 2300, `${live()}問`);
  const copies = Object.entries(st.plan.m).flatMap(([d, l]) => l.filter(a => a.originKey === left.key).map(a => [d, a]));
  check(`[${name}] 回し先に入る`, copies.length > 0 && copies.reduce((x, [, a]) => x + a.n, 0) === left.n, copies.map(([d, a]) => `${d}:${a.n}`).join(" "));
  if (mode === "spread") check("[残りの日] 次の学習日に少しずつ足す(最大5日)", copies.length > 1 && copies.length <= 5 && copies.every(([d]) => d >= later));
  else check("[復習の日] 次の日曜にまとめる", copies.length === 1 && dow(copies[0][0]) === 0);
  // そのあとで元の日にチェックした(遅れてやった) → 回した分を取り消す
  st.done[d2] = [left.key];
  check(`[${name}] 元の日にあとからチェックすると回した分を取り消す`, SC.absorbLeftovers(st, later) && !Object.values(st.plan.m).flat().some(a => a.originKey === left.key));
  check(`[${name}] 取り消したあとも合計は2300(遅れて済ませた分を含む)`, live() + left.n === 2300, `${live() + left.n}問`);
  // 作り直し(設定変更)でも、遅れて済ませた分を二重に数えない
  st.plan = SC.generatePlan(st, later);
  const cover = Object.entries(st.plan.m).filter(([d]) => d >= later).flatMap(([, l]) => l).filter(a => a.unit === left.unit && a.ranges.some(([f, t]) => f <= left.ranges[0][0] && left.ranges[0][0] <= t));
  check(`[${name}] 作り直しても済ませた問題は入らない`, cover.length === 0);
}

// 4c. 「振り直す」ボタン: 何日かできなかったとき、明日からの学習日にまとめて配り直す
for (const includeToday of [false, true]) {
  const label = includeToday ? "今日も含める" : "今日はそのまま";
  const st = sampleState(); st.settings.setupDate = "2026-10-30";
  st.plan = SC.generatePlan(st, "2026-11-01");
  const days = Object.keys(st.plan.m).sort(); // 11/2, 11/3, 11/4, 11/5 ...
  st.done[days[0]] = st.plan.m[days[0]].map(a => a.key); // 1日目だけ済ませ、2〜4日目はできなかった
  const today = days[3], tomorrow = addDays(today, 1);
  const todayKeys = st.plan.m[today].map(a => a.key);
  SC.absorbLeftovers(st, today); // アプリを開いたときの処理(解き残しが次の日に積み上がる)
  check(`[振り直し/${label}] 振り直す前は解き残しが積み上がっている`, SC.unfinishedCount(st, today) > 0, `${SC.unfinishedCount(st, today)}問`);
  SC.respread(st, today, includeToday);
  const live = Object.entries(st.plan.m).flatMap(([d, l]) => l.map(a => [d, a])).filter(([d, a]) => !a.moved || SC.isDone(st, d, a));
  const total = live.reduce((x, [, a]) => x + a.n, 0);
  check(`[振り直し/${label}] 合計は2300のまま`, total === 2300, `${total}問`);
  check(`[振り直し/${label}] 回した分の積み上げがなくなる`, !live.some(([, a]) => a.extra || a.carried));
  check(`[振り直し/${label}] 昨日以前の未済は明日以降に入る`, Object.keys(st.plan.m).filter(d => d < today && d > days[0]).every(d => st.plan.m[d].every(a => a.moved)));
  const todayNow = (st.plan.m[today] || []).map(a => a.key);
  check(`[振り直し/${label}] 今日の分は${includeToday ? "振り直しに入る" : "そのまま"}`, includeToday ? todayNow.length === 0 : JSON.stringify(todayNow) === JSON.stringify(todayKeys));
  check(`[振り直し/${label}] 明日から配る`, st.plan.from === tomorrow);
  const per = {}; live.filter(([d]) => d >= tomorrow).forEach(([d, a]) => { per[d] = (per[d] || 0) + a.n; });
  const vals = Object.values(per);
  check(`[振り直し/${label}] 1日の問題数がならされる`, Math.max(...vals) - Math.min(...vals) <= 30, `${Math.min(...vals)}〜${Math.max(...vals)}問`);
}

// 4d. 記録がまだの日と「できなかった日」
{
  const st = sampleState(); st.settings.setupDate = "2026-10-30";
  st.plan = SC.generatePlan(st, "2026-11-01");
  const days = Object.keys(st.plan.m).sort(), today = days[4];
  st.logs.push({ id: "x", date: days[0], kind: "normal", area: 0, minutes: 30, solved: 10, correct: 5, rate: 50 });
  const before = SC.unrecordedDays(st, today);
  check("記録した日は「記録がまだの日」に出ない", !before.includes(days[0]) && before.includes(days[1]), before.join(","));
  st.skipped = { [days[1]]: true };
  const after = SC.unrecordedDays(st, today);
  check("「できなかった日」にした日は出なくなる", !after.includes(days[1]) && after.includes(days[2]), after.join(","));
}

// 4e. パソコン間の同期: 2台で同時に変えても記録とチェックを失わない
{
  const base = sampleState(); base.plan = SC.generatePlan(base, "2026-11-01");
  const d1 = "2026-11-02", d2 = "2026-11-03", k1 = base.plan.m[d1][0].key, k2 = base.plan.m[d2][0].key;
  base.logs = [{ id: "old", date: d1, area: 0, minutes: 10 }, { id: "gone", date: d1, area: 0, minutes: 5 }];
  const mini = JSON.parse(JSON.stringify(base)), neo = JSON.parse(JSON.stringify(base));
  // Mac mini: 11/2 をチェックして記録、「gone」を削除(先に保存)
  mini.done = { [d1]: [k1] }; mini.doneUpdated = { [d1]: 100 }; mini.logs.push({ id: "mini", date: d1, area: 1, minutes: 50 });
  mini.logs = mini.logs.filter(l => l.id !== "gone"); mini.deletedLogs = ["gone"]; mini.savedAt = 100;
  // MacBook: 11/3 をチェックして記録(あとで保存)。11/2 は前に付けたチェックを外した
  neo.done = { [d1]: [], [d2]: [k2] }; neo.doneUpdated = { [d1]: 50, [d2]: 200 }; neo.logs.push({ id: "neo", date: d2, area: 2, minutes: 40 }); neo.savedAt = 200;
  neo.settings.targetRate = 80;
  const m = mergeStates(mini, neo), m2 = mergeStates(neo, mini);
  check("[同期] 両方の記録が残る", ["old", "mini", "neo"].every(id => m.logs.some(l => l.id === id)), m.logs.map(l => l.id).join(","));
  check("[同期] 片方で削除した記録は消える", !m.logs.some(l => l.id === "gone"));
  check("[同期] チェックは日付ごとに、あとで変えた方を使う", m.done[d1].includes(k1) && m.done[d2].includes(k2));
  check("[同期] 設定はあとで保存した方を使う", m.settings.targetRate === 80);
  check("[同期] どちらから合わせても同じ結果", JSON.stringify(m.done) === JSON.stringify(m2.done) && m.logs.length === m2.logs.length);
}

// 4f. 2台目をつなぐ: 2台目で初回設定をしても、先に使っていた方の計画を残す
for (const order of ["2台目があとで保存", "1台目があとで保存"]) {
  const main = sampleState(); Object.assign(main.settings, { setupDone: true, setupDate: "2026-10-22" });
  main.plan = SC.generatePlan(main, "2026-11-01"); main.logs = [{ id: "m1", date: "2026-11-02", area: 0, minutes: 30 }];
  const sub = sampleState(); Object.assign(sub.settings, { setupDone: true, setupDate: "2026-12-14", qStart: "2026-12-15", qEnd: "2027-01-31" });
  sub.plan = SC.generatePlan(sub, "2026-12-15"); sub.logs = [{ id: "s1", date: "2026-12-14", area: 1, minutes: 10 }];
  if (order === "2台目があとで保存") { main.savedAt = 100; sub.savedAt = 200; } else { main.savedAt = 200; sub.savedAt = 100; }
  for (const [label, j] of [["2台目からつなぐ", joinStates(sub, main)], ["1台目からつなぐ", joinStates(main, sub)]]) {
    check(`[2台目をつなぐ/${order}/${label}] 先に使っていた方の計画と設定が残る`, j.settings.qStart === main.settings.qStart && JSON.stringify(j.plan.m["2026-11-02"]) === JSON.stringify(main.plan.m["2026-11-02"]), j.settings.qStart);
    check(`[2台目をつなぐ/${order}/${label}] 記録は両方残る`, ["m1", "s1"].every(id => j.logs.some(l => l.id === id)));
  }
}

// 5. 回ごとの問題集は回と問題番号で割り振る
{
  const st = sampleState(); st.books = [{ id: newId(), ...PRESETS.daiyo() }];
  const p = plan(st), a = Object.values(p.m).flat()[0];
  check("回ごとの本は『第26回 午前…』の形で出る", /第2\d回/.test(a.label) && SC.qLabel(a).includes("午前"), SC.qLabel(a));
  const total = Object.values(p.m).flat().reduce((x, y) => x + y.n, 0);
  check("回ごとの本も合計600問を配り切る", total === 600, `${total}問`);
}

// 7. カレンダー書き出し(F-11)
{
  const st = sampleState(); plan(st);
  const ics = buildIcs(st, "2026-10-22", new Date("2026-10-22T03:00:00Z"));
  const ev = ics.split("BEGIN:VEVENT").slice(1);
  const unfold = ics.replace(/\r\n /g, "");
  check("今日から試験日までを書き出す(学習しない日は除く)", ev.length > 100 && unfold.includes("UID:20261102@st-planner") && unfold.includes("UID:20270220@st-planner"), `${ev.length}件`);
  check("過去問の日は 17:00〜20:00(日本時間)= 08:00〜11:00 UTC", unfold.includes("DTSTART:20261102T080000Z") && unfold.includes("DTEND:20261102T110000Z"));
  check("件名に分野と問題数が入る", unfold.includes("SUMMARY:【ST国試】過去問 Ⅻ 発声発語・摂食嚥下障害学 48問"));
  check("試験日は終日の予定", unfold.includes("DTSTART;VALUE=DATE:20270220"));
  check("模試の日は模試の時間から", /SUMMARY:【ST国試】模試: 模試1/.test(unfold) && unfold.includes("DTSTART:20261206T000000Z"));
  check("1行は75バイト以内に折り返す", ics.split("\r\n").every(l => new TextEncoder().encode(l).length <= 75));
  check("カンマ・改行をエスケープする", !/DESCRIPTION:[^\r]*\n(?! )/.test(ics.replace(/\r\n/g, "\r")) && unfold.includes("\\n"));
}

// 6. 祝日の計算
check("2026年の祝日(秋分の日9/23・国民の休日9/22・振替なし)", isHoliday("2026-09-23") && isHoliday("2026-09-22") && isHoliday("2026-11-23") && isHoliday("2027-01-11"));
check("祝日でない日", !isHoliday("2026-11-24") && !isHoliday("2026-12-25"));

const ok = results.filter(r => r.ok).length;
document.body.innerHTML = `<h1>${ok}/${results.length} 件 OK</h1><ul>${results.map(r => `<li style="color:${r.ok ? "green" : "crimson"}">${r.ok ? "OK" : "NG"} ${r.name} <small>${r.detail}</small></li>`).join("")}</ul>`;
window.testResults = results;
