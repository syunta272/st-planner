// パソコン間の同期(要件7章「保存先にOneDriveやGoogleドライブのフォルダを選べば…」)。
// 2台が同じフォルダの data.json を読み書きする。両方で同時に変えたときは、記録とチェックを失わないように合わせる。
// - 全体は、あとで保存した方(savedAt が新しい方)を土台にする
// - 学習記録は両方を合わせる(どちらかで削除したものは消す)
// - チェックは日付ごとに、あとで変えた方を使う(doneUpdated)
// - 過ぎた日の表示(frozen)は、土台にない日をもう一方から足す
// baseOf で土台を決めて渡せる(2台目をつなぐときの joinStates が使う)
export function mergeStates(a, b, baseOf = null) {
  const pickB = baseOf ? baseOf === b : (b.savedAt || 0) >= (a.savedAt || 0);
  const [base, other] = pickB ? [b, a] : [a, b];
  const out = JSON.parse(JSON.stringify(base));
  const deleted = new Set([...(a.deletedLogs || []), ...(b.deletedLogs || [])]);
  const ids = new Set((out.logs || []).map(l => l.id));
  out.logs = [...(out.logs || []), ...(other.logs || []).filter(l => !ids.has(l.id))].filter(l => !deleted.has(l.id));
  out.deletedLogs = [...deleted];
  out.done ||= {}; out.doneUpdated ||= {};
  for (const d of new Set([...Object.keys(a.done || {}), ...Object.keys(b.done || {})])) {
    const ta = a.doneUpdated?.[d] || 0, tb = b.doneUpdated?.[d] || 0;
    const la = a.done?.[d] || [], lb = b.done?.[d] || [];
    out.done[d] = ta === tb ? [...new Set([...la, ...lb])] : ta > tb ? [...la] : [...lb];
    out.doneUpdated[d] = Math.max(ta, tb);
  }
  out.frozen ||= {};
  for (const [d, v] of Object.entries(other.frozen || {})) if (!out.frozen[d]) out.frozen[d] = v;
  return out;
}

// 2台目のパソコンを同期フォルダにつなぐとき。どちらの計画を残すかは保存した時刻ではなく、
// 先に使い始めた方(初回設定の日 setupDate が早い方)にする。2台目で初回設定をしても、
// 1台目で何週間も使ってきた計画が上書きされないように。記録とチェックは両方を合わせる。
export function joinStates(local, folder) {
  const day = s => (s.settings?.setupDone && s.settings?.setupDate) || "9999-99-99";
  const base = day(local) < day(folder) ? local : folder;
  return mergeStates(local, folder, base);
}
