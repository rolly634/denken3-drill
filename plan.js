'use strict';

/* =========================================================
   今日の番号（v1.40.0）
   デュエが毎晩並べ直す「今日解く番号」を Drive の「denken3-今日の番号.json」（plan-v1）から受け取り、トップに出して、押すとその順に始める。
   - 受け取るのは drive.js の drivePlanPull。ログインが生きているときだけ静かに読む（読むだけで、何も書かない）
   - 受け取ったものは端末に残す（store.d.ui.plan）。ログインが無くても、電波が無くても、開いたらすぐ出る。
     ファイルには先の日の分まで入っているので、次に受け取るまで何日か空いても、その日の番号が出る
   - このファイルには番号と短い書き添えだけが入る。問題文は端末に取り込んであるものを使う
   日の区切りは「ここから」と同じ朝 4 時（夜中に解いていても、番号が途中で変わらないように）。
   app.js のあと、drive.js の前に読み込む。
   ========================================================= */

const PLAN_FORMAT = 'denken3-drill/plan-v1';
const PLAN_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const planNow = () => Date.now();
const planToday = () => localDay(studyDayStart(planNow()));
const planDayText = (d) => { const [y, m, n] = d.split('-').map(Number); return `${m}/${n}（${'日月火水木金土'[new Date(y, m - 1, n).getDay()]}）`; };

// 「T285」「T285 (b)だけ」「t64」「{ "no": "T285", "note": "(b)だけ" }」→ { no, note }。番号の形でなければ、ドリルの id として読む
function planItem(x) {
  const o = x && typeof x === 'object' ? x : { no: x };
  const s = String(o.no ?? '').normalize('NFKC').trim();
  const m = s.match(/^([TEML])\s*0*(\d{1,3})(?!\d)\s*(.*)$/i);
  const note = (t) => String(t || '').replace(/^[★☆\s　]+/, '').replace(/\s+/g, ' ').trim().slice(0, 30);
  if (m) return { no: m[1].toUpperCase() + m[2].padStart(3, '0'), note: note(o.note || m[3]) };
  return /^(?=.*[a-z])[a-z0-9][\w-]{1,60}$/i.test(s) ? { no: s, note: note(o.note) } : null;
}
function planItems(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map(planItem).filter((x) => x && !seen.has(x.no) && seen.add(x.no)).slice(0, 60);
}
// ファイルの中身を確かめて、端末に残す形にする。plan-v1 でなければ null。形の合わない日・番号だけ捨てて、ほかは使う
function planClean(j) {
  if (!j || j.format !== PLAN_FORMAT) return null;
  const text = (t, n) => String(typeof t === 'string' ? t : '').replace(/\s+/g, ' ').trim().slice(0, n);
  const days = (Array.isArray(j.days) ? j.days : []).filter((d) => d && PLAN_DAY_RE.test(d.date)).slice(0, 200)
    .map((d) => ({ date: d.date, do: planItems(d.do), more: planItems(d.more), note: text(d.note, 60) }));
  const weeks = (Array.isArray(j.weeks) ? j.weeks : []).filter((w) => w && PLAN_DAY_RE.test(w.from) && PLAN_DAY_RE.test(w.to) && w.from <= w.to).slice(0, 60)
    .map((w) => ({ from: w.from, to: w.to, title: text(w.title, 20) || '今週の枠', do: planItems(w.do) }));
  const next = planItems(j.next);
  if (!days.length && !weeks.length && !next.length) return null;
  const at = Date.parse(j.updatedAt);
  return { at: Number.isFinite(at) ? at : 0, days, weeks, next };
}

// 番号 → この端末で出す問題。別の回の番号なら代表の問題（出題リストと同じ）。無ければ null
function planQ(no) {
  const id = canonIdOfNo(no) || (store.d.questions[no] ? canonId(no) : null);
  const q = id && store.d.questions[id];
  return q && !isHiddenQ(q) ? q : null;
}
/* その番号が済んだか。'ok' ◯／'unsure' △／'ng' ✕／'skip' スキップ／'calc' 途中式で最後まで／'' まだ
   - from（今日の朝 4 時・週の初め）から後に解いたものは、結果によらず済み
   - 番号を並べたあと from までに ◯ がついたものも済み（受け取り直す前に先取りした分）。✕・△ は、その日に出し直すので残す */
function planState(q, from, madeAt) {
  const last = (list) => list.reduce((a, b) => (!a || b.at >= a.at ? b : a), null);
  const h = last(store.d.history.filter((x) => x.id === q.id));
  if (h && h.at >= from) return h.ok ? (h.unsure ? 'unsure' : 'ok') : 'ng';
  if (h && madeAt && h.at >= madeAt && h.ok && !h.unsure) return 'ok';
  const ids = new Set(dupMemberIds(q));
  const c = last(calcData().log.filter((r) => r.done && r.at >= from && (ids.has(r.q) || (r.no && r.no === q.no))));
  if (c) return 'calc';
  const s = last(store.d.skips.filter((x) => x.id === q.id));
  return s && s.at >= from ? 'skip' : '';
}
// いま出すもの。{ day, rest, main, more, week, next, missing }（main などは [{ no, note, id, st }]）
function planView() {
  const p = store.d.ui.plan;
  if (!p || !Array.isArray(p.days)) return null;
  const today = planToday();
  const dayStart = studyDayStart(planNow());
  const day = p.days.find((d) => d.date === today) || null;
  const w = (p.weeks || []).find((x) => x.from <= today && today <= x.to) || null;
  const missing = [];
  const used = new Set();
  const pick = (list, from) => (list || []).map((x) => {
    const q = planQ(x.no);
    if (!q) { missing.push(x.no); return null; }
    if (used.has(q.id)) return null;
    used.add(q.id);
    return { no: x.no, note: x.note, id: q.id, st: planState(q, from, p.at) };
  }).filter(Boolean);
  const main = pick(day && day.do, dayStart);
  const more = pick(day && day.more, dayStart);
  const week = w ? { title: w.title, from: w.from, to: w.to, items: pick(w.do, studyDayStart(new Date(`${w.from}T12:00:00`).getTime())) } : null;
  // 積み上げリストは、上からまだ触っていないものを 3 つ
  const next = [];
  for (const x of p.next || []) {
    if (next.length >= 3) break;
    const q = planQ(x.no);
    // 前に解いたことのある問題が混ざっていたら、とばす
    if (q && !used.has(q.id) && !prog(q.id) && !planState(q, dayStart, p.at)) { used.add(q.id); next.push({ no: x.no, note: x.note, id: q.id, st: '' }); }
  }
  return { at: p.at, today, day, rest: !!day && !day.do.length && !day.more.length, main, more, week, next, missing };
}
const planLeft = (items) => items.filter((x) => !x.st);

// items の順に始める。first を渡すとその問題から（残りはそのあとに続く）
function planStart(items, first) {
  const list = first ? [first, ...planLeft(items).filter((x) => x.id !== first.id)] : planLeft(items);
  if (!list.length) return;
  const via = {};
  list.forEach((x) => { const q = store.d.questions[x.id]; if (q.no && q.no !== x.no) via[x.id] = x.no; }); // 別の回の番号で書かれていたら、その番号も残す
  startSession('order', list.map((x) => x.id), 0, 'all', 'all', { title: '今日の番号', plan: planToday(), ...(Object.keys(via).length ? { via } : {}) });
}

const PLAN_MARK = { ok: '○', unsure: '△', ng: '×', skip: 'とばした', calc: '途中式' };
function planChips(items, group) {
  return `<span class="plan-nos">${items.map((x) => `<button class="plan-no${x.st ? ' done' : ''}" data-plan="one" data-group="${group}" data-id="${esc(x.id)}">${esc(x.no)}${x.note ? `<small>${esc(x.note)}</small>` : ''}${x.st ? `<em class="${x.st}">${PLAN_MARK[x.st]}</em>` : ''}</button>`).join('')}</span>`;
}
function planHTML() {
  if (!store.d || store.readFailed || isBlank()) return '';
  const canPull = typeof drivePlanPull === 'function';
  const v = planView();
  const status = typeof driveStatusHTML === 'function' ? driveStatusHTML('plan') : '';
  const busy = typeof drive !== 'undefined' && drive.busy ? 'disabled' : '';
  if (!v) {
    if (!canPull || !store.d.ui.lastSync) return '';
    return `<section class="plan" id="plan"><h2>今日の番号</h2>
      <p class="plan-sub">デュエが並べた「今日解く番号」を、まだ受け取っていません。一度受け取ると、次からは解き終わるたびに新しくなります。</p>
      <button class="btn block" data-drive="plan" ${busy}>${I.download}今日の番号を受け取る</button>${status}</section>`;
  }
  const btn = (group, label, primary) => `<button class="btn ${primary ? 'primary ' : ''}block" data-plan="go" data-group="${group}">${I.resume}${label}</button>`;
  const left = planLeft(v.main); const more = planLeft(v.more); const week = v.week ? planLeft(v.week.items) : [];
  const s = store.d.session;
  const going = s && s.plan === v.today && Array.isArray(s.queue) && s.queue.length;
  let body = '';
  if (v.rest) body = `<p class="plan-sub">${esc(v.day.note || 'お休みの日')}。今日は解かなくて大丈夫。</p>`;
  else {
    if (v.day) {
      if (v.main.length) body += `<p class="plan-row">${planChips(v.main, 'main')}</p>`;
      if (v.day.note) body += `<p class="plan-sub">${esc(v.day.note)}</p>`;
      if (v.main.length && !left.length) body += '<p class="plan-done">今日の分は終わり。おつかれさま。</p>';
    } else body += '<p class="plan-sub">今日の日ごとの番号は、まだ並んでいません。</p>';
    if (going) body += `<a class="btn primary block" href="#/play">${I.resume}続きを解く（${s.pos + 1}/${s.queue.length}）</a>`;
    else if (left.length) body += btn('main', `今日の${left.length}問を${left.length < v.main.length ? '続ける' : '解く'}`, true);
    if (v.more.length) body += `<p class="plan-row"><b>元気なら</b>${planChips(v.more, 'more')}</p>${!going && !left.length && more.length ? btn('more', `元気なら、あと${more.length}問`) : ''}`;
    if (v.week && v.week.items.length) {
      body += `<p class="plan-row"><b>${esc(v.week.title)}</b>${planChips(v.week.items, 'week')}<small class="plan-span">${planDayText(v.week.from)}〜${planDayText(v.week.to)}のどこかで</small></p>`;
      if (!going && !left.length && week.length) body += btn('week', `${esc(v.week.title)}を解く（${week.length}問）`, !v.main.length);
    }
    if (!left.length && !more.length && !week.length && v.next.length && !going) body += `<p class="plan-row"><b>もっと解くなら</b>${planChips(v.next, 'next')}</p>`;
  }
  const miss = v.missing.length ? `<p class="plan-miss">この端末に入っていない番号：${esc(v.missing.slice(0, 8).join(' '))}。設定の「Drive の新しい問題をまとめて取り込む」で入ります。</p>` : '';
  return `<section class="plan" id="plan"><h2>今日の番号<small>${planDayText(v.today)}</small></h2>
      ${body}${miss}
      <p class="plan-foot">${v.at ? `${shortStamp(v.at)} に並べた分` : ''}${canPull ? ` <button class="linkbtn" data-drive="plan" ${busy}>新しくする</button>` : ''}</p>${status}</section>`;
}
function planSlot() { return `<div data-slot="plan">${planHTML()}</div>`; }
function planPaint() { document.querySelectorAll('[data-slot="plan"]').forEach((el) => { el.innerHTML = planHTML(); }); }

document.addEventListener('click', (e) => {
  const el = e.target.closest && e.target.closest('[data-plan]');
  if (!el) return;
  const v = planView();
  if (!v) return;
  const group = { main: v.main, more: v.more, week: v.week ? v.week.items : [], next: v.next }[el.dataset.group] || [];
  if (el.dataset.plan === 'go') planStart(group);
  else { const x = group.find((y) => y.id === el.dataset.id); if (x) planStart(group, x); }
});
// 開いたまま日をまたいだとき、戻ってきたら今日の分に描き直す
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && store.d) planPaint(); });
