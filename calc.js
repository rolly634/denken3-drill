'use strict';

/* =========================================================
   計算練習モード（AI なしで動く）
   - 数字ガチャ：テンプレートの数値を毎回ランダムに変え、答えもアプリが計算する
   - 途中式ステップ：計算を小分けにして 1 段ずつ入力・判定（ヒント 3 段階）
   - 電験キーパッド：√・π・√3・k/m/μ・Ans・計算履歴つき。入力欄がそのまま電卓
   app.js のあとに読み込む（app.js のヘルパーとルーターを使う）。
   ========================================================= */

const CALC_FORMAT = 'denken3-drill/calc-v1';
const CALC_TOL = 0.01; // 相対誤差 1% 以内を正解とする
const CALC_HINT_MAX = 3;

I.calc = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8 7h8M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01" stroke-width="2.2"/></svg>';
I.dice = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01" stroke-width="2.6"/></svg>';

/* ---------------- データ ---------------- */
function calcData() {
  if (!store.d.calc || typeof store.d.calc !== 'object') store.d.calc = {};
  const c = store.d.calc;
  if (!c.templates || typeof c.templates !== 'object') c.templates = {};
  if (!c.stats || typeof c.stats !== 'object') c.stats = {};
  if (!Array.isArray(c.tape)) c.tape = [];
  if (c.live === undefined) c.live = null;
  if (!Array.isArray(c.log)) { c.log = calcOldLog(c); if (c.log.length) store.save(); }
  return c;
}

/* ---------------- 途中式の記録（v1.39.0） ----------------
   解いた 1 回ごとに 1 件。1 段でも答えたら残し、同じ回のあいだは書きかえる（途中でやめたら、そこまでが残る）。
   ふだんの解答（store.d.history）・正答率・苦手克服・計算練習の一覧の数（stats）には入れない。
   { id: 途中式の id, q・no・part: つながっている問題, start: 始めた時刻, at: 最後に答えた時刻, done, total: 段の数,
     steps: 答え終わった段ごとの '◯'（一発）'△'（ヒントのあと正解）'✕'（答えを見た）, misses: 段ごとの間違えた回数, device }
   端末の中だけの印：got（もう 1 台から取り込んだ時刻）、add（前の版の記録から起こした時刻）。
   old: true は v1.38.0 までの記録から起こしたもの。段ごとの中身は残っていないので、mark だけを持つ。 */
const CALC_STEP_MARKS = ['◯', '△', '✕'];
const CALC_SHARE_MAX = 200; // 共有用ファイルに入れる件数（新しい順）
function calcLinkOf(tpl, from) {
  if (!tpl) return {};
  const Q = store.d.questions;
  const base = String(tpl.id).replace(/-calc$/, '');
  const own = [base, base.replace(/[ab]$/, ''), ...[].concat(tpl.figuresFrom || [])].find((id) => Q[id]);
  const qid = from && Q[from] ? from : own ? canonId(own) : '';
  if (!qid) return {};
  const part = own ? calcPartOf(tpl, own).replace(/[()]/g, '') : '';
  return { q: qid, ...(Q[qid].no ? { no: Q[qid].no } : {}), ...(part ? { part } : {}) };
}
function calcRecOf(L, tpl, at) {
  const steps = L.steps.map((s) => (s.ok ? (s.hints ? '△' : '◯') : '✕'));
  const misses = L.steps.map((s) => Number(s.hints) || 0);
  if (!L.done && L.tries) misses.push(L.tries); // いま止まっている段
  return { id: L.id, ...calcLinkOf(tpl, L.from), start: L.startedAt, at, done: !!L.done, total: tpl.steps.length, steps, misses, device: deviceId() };
}
function calcRecord(L, tpl, at) {
  const log = calcData().log;
  const rec = calcRecOf(L, tpl, at);
  const i = log.findIndex((r) => r.id === rec.id && r.start === rec.start);
  if (i >= 0) log.splice(i, 1);
  log.push(rec);
}
// v1.38.0 までの端末に残っている分：最後に開いた途中式（段まで分かる）と、途中式ごとの最後の結果（いつ・一発で全部できたか だけ）
function calcOldLog(c) {
  const out = [];
  const add = Date.now();
  const L = c.live;
  const lt = L && c.templates[L.id];
  const ls = L && c.stats[L.id];
  if (lt && Array.isArray(L.steps) && Number.isFinite(L.startedAt) && (L.steps.length || L.tries)) {
    out.push({ ...calcRecOf(L, lt, L.done && ls && ls.at >= L.startedAt ? ls.at : L.startedAt), add });
  }
  Object.entries(c.stats).forEach(([id, s]) => {
    if (!s || !Number.isFinite(s.at) || out.some((r) => r.id === id && r.at === s.at)) return;
    const t = c.templates[id];
    out.push({ id, ...calcLinkOf(t), at: s.at, done: true, ...(t ? { total: t.steps.length } : {}), steps: [], misses: [], old: true, mark: s.last === 'clean' ? '◯' : '△か✕', device: deviceId(), add });
  });
  return out.sort((a, b) => a.at - b.at);
}
const calcSeenAt = (r) => Math.max(r.at, Number(r.got) || 0, Number(r.add) || 0);
function calcMark(r) {
  if (r.old) return r.mark;
  if (!r.done) return '途中';
  return ['✕', '△'].find((m) => r.steps.includes(m)) || '◯';
}
// ファイルに出す形。読む側がすぐ使えるように、◯△✕と、間違えた段・止まった段（1 から数える）を足す。問題文・段の名前・自分の答えは入れない
function calcOut(list) {
  const device = deviceId();
  return list.map((r) => {
    const q = r.q ? canonId(r.q) : '';
    const no = (q && store.d.questions[q] && store.d.questions[q].no) || r.no;
    return {
      id: r.id, ...(q ? { q } : {}), ...(no ? { no } : {}), ...(r.part ? { part: r.part } : {}),
      ...(r.start ? { start: r.start } : {}), at: r.at, mark: calcMark(r), done: r.done, ...(r.total ? { total: r.total } : {}),
      steps: r.steps.slice(), misses: r.misses.slice(),
      ...(r.old ? { old: true } : { missedAt: r.misses.map((n, i) => (n ? i + 1 : 0)).filter(Boolean) }),
      ...(r.done ? {} : { stoppedAt: r.steps.length + 1 }),
      device: r.device || device,
    };
  });
}
// ファイルから読んだ記録を確かめて、端末に残す形に直す。形の合わないものは捨てる
function calcClean(list) {
  const str = (x) => typeof x === 'string' && x.length > 0 && x.length <= 80;
  return (Array.isArray(list) ? list : []).map((r) => {
    if (!r || !str(r.id) || !Number.isFinite(r.at)) return null;
    if (r.old ? !['◯', '△か✕'].includes(r.mark) : !Number.isFinite(r.start)) return null;
    const steps = (Array.isArray(r.steps) ? r.steps : []).slice(0, 50);
    if (!steps.every((m) => CALC_STEP_MARKS.includes(m))) return null;
    return {
      id: r.id, ...(str(r.q) ? { q: r.q } : {}), ...(str(r.no) ? { no: r.no } : {}), ...(['a', 'b'].includes(r.part) ? { part: r.part } : {}),
      ...(r.old ? {} : { start: r.start }), at: r.at, done: r.done === true, ...(Number.isInteger(r.total) && r.total > 0 ? { total: r.total } : {}),
      steps, misses: (Array.isArray(r.misses) ? r.misses : []).slice(0, 50).map((n) => (Number.isInteger(n) && n > 0 ? n : 0)),
      ...(r.old ? { old: true, mark: r.mark } : {}), ...(str(r.device) ? { device: r.device } : {}),
    };
  }).filter(Boolean);
}
// 同じ回（id と始めた時刻）は、あとまで進んだほうを残す。同じなら local を優先
function calcMerge(remote, local) {
  const m = new Map();
  [...remote, ...local].forEach((r) => { const k = `${r.id}|${r.start || r.at}`; const o = m.get(k); if (!o || r.at >= o.at) m.set(k, r); });
  const full = new Set([...m.values()].filter((r) => !r.old).map((r) => `${r.id}|${r.at}`)); // 段まで分かる記録があれば、起こした分は要らない
  return [...m.values()].filter((r) => !r.old || !full.has(`${r.id}|${r.at}`)).sort((a, b) => a.at - b.at);
}
// もう 1 台の記録を足す。増えた・新しくなった件数を返す
function calcImportLog(remote) {
  const C = calcData();
  const cleared = Number(store.d.ui.historyClearedAt) || 0;
  const got = Date.now();
  const before = new Set(C.log);
  C.log = calcMerge(calcClean(remote).filter((r) => r.at > cleared).map((r) => ({ ...r, got })), C.log);
  const n = C.log.filter((r) => !before.has(r)).length;
  if (n) store.save();
  return n;
}
// 書き出すファイルに足す分。1 件も無ければ何も足さない（前の版と同じ中身になる）
function calcLogPart(list) { return list.length ? { calcLog: calcOut(list) } : {}; }
const calcList = () => Object.values(calcData().templates).sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || String(a.id).localeCompare(String(b.id)));
// 過去問の id → その途中式（v1.27.0）。テンプレートの id は「問題の id」-calc（B問題は a・b つき）、または figuresFrom で問題を指す。
function calcForQuestion(qid) {
  if (!qid) return [];
  const ids = new Set([`${qid}-calc`, `${qid}a-calc`, `${qid}b-calc`]);
  return calcList().filter((t) => ids.has(String(t.id)) || [].concat(t.figuresFrom || []).includes(qid));
}
function calcPartOf(t, qid) {
  const m = String(t.id).match(/([ab])-calc$/);
  return m && String(t.id) === `${qid}${m[1]}-calc` ? `(${m[1]})` : '';
}
// 問題画面に出すボタン。途中式がない問題では何も出さない。
function calcLinkHTML(q) {
  if (!q) return '';
  // 自分につながる途中式が無ければ、完全一致の別名（同じ問題の別の回）の途中式を出す（v1.31.0）。
  // 同じ途中式が回ごとに入っていることが多いので、並べるのは最初に見つかった 1 問分だけ
  const members = typeof dupMemberIds === 'function' ? dupMemberIds(q) : [q.id];
  let list = [];
  for (const mid of members) { list = calcForQuestion(mid).map((t) => ({ t, mid })); if (list.length) break; }
  if (!list.length) return '';
  return `<div class="to-calc"><span>詰まったら</span>${list.map(({ t, mid }) => `<button class="btn" data-act="to-calc" data-id="${esc(t.id)}" data-q="${esc(q.id)}">${I.calc}途中式で解く${calcPartOf(t, mid)}<small>${t.steps.length}段</small></button>`).join('')}</div>`;
}
// 問題画面から開いた途中式なら、その問題（いまの演習）に戻れる
function calcBackToPlay(L) {
  const s = store.d.session;
  return !!(L && L.from && s && s.cur && s.cur.id === L.from);
}

/* ---------------- 数式の計算 ----------------
   eval は使わず、小さな構文解析で計算する。
   使えるもの：+ - * / ^ ( )、× ÷ − · √ π ² ³、暗黙のかけ算（2π、√3(…)）、
   比較 < <= > >= == != と && ||（テンプレートの条件用）、
   関数 sqrt abs sin cos tan asin acos atan（角度は「度」）log ln exp round min max、
   数値の後ろの k M m μ u（電卓入力のときだけ）。 */
const CALC_FN = {
  sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log10,
  sin: (d) => Math.sin(d * Math.PI / 180), cos: (d) => Math.cos(d * Math.PI / 180), tan: (d) => Math.tan(d * Math.PI / 180),
  asin: (x) => Math.asin(x) * 180 / Math.PI, acos: (x) => Math.acos(x) * 180 / Math.PI, atan: (x) => Math.atan(x) * 180 / Math.PI,
  round: (x, n = 0) => { const k = 10 ** n; return Math.round(x * k) / k; },
  min: Math.min, max: Math.max,
};
const CALC_SI = { k: 1e3, M: 1e6, m: 1e-3, 'μ': 1e-6, u: 1e-6 };

function calcNormalize(src) {
  return String(src)
    .replace(/[０-９．（）＋－＊／]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-')
    .replace(/π/g, 'pi').replace(/²/g, '^2').replace(/³/g, '^3')
    .replace(/⁻/g, '-').replace(/[⁰¹⁴⁵⁶⁷⁸⁹]/g, (c) => '0145678 9'.charAt('⁰¹⁴⁵⁶⁷⁸⁹'.indexOf(c)).trim());
}
function calcTokens(src, si) {
  const s = calcNormalize(src);
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));
    if (num) {
      let v = Number(num[0]); i += num[0].length;
      // k・M・m・μ は 10 の何乗かとして付ける（10×0.000001 のような小数の誤差を出さないため）
      if (si && CALC_SI[s[i]] !== undefined && !/[A-Za-z]/.test(s[i + 1] || '')) { v = Number(`${num[0]}e${Math.round(Math.log10(CALC_SI[s[i]]))}`); i++; }
      out.push({ t: 'n', v }); continue;
    }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i));
    if (id) { out.push({ t: 'id', v: id[0] }); i += id[0].length; continue; }
    const op2 = s.slice(i, i + 2);
    if (['<=', '>=', '==', '!=', '&&', '||', '**'].includes(op2)) { out.push({ t: 'op', v: op2 === '**' ? '^' : op2 }); i += 2; continue; }
    if ('+-*/^(),<>√%'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    throw new Error(`読めない文字「${c}」`);
  }
  return out;
}
function calcEval(src, scope = {}, opt = {}) {
  const tk = calcTokens(src, opt.si);
  let p = 0;
  const peek = () => tk[p];
  const isOp = (v) => tk[p] && tk[p].t === 'op' && tk[p].v === v;
  const eat = (v) => { if (!isOp(v)) throw new Error(`「${v}」がありません`); p++; };
  const startsPrimary = () => { const t = peek(); return t && (t.t === 'n' || t.t === 'id' || (t.t === 'op' && (t.v === '(' || t.v === '√'))); };
  function primary() {
    const t = peek();
    if (!t) throw new Error('式が途中で終わっています');
    if (t.t === 'n') { p++; return t.v; }
    if (t.t === 'op' && t.v === '(') { p++; const v = or(); eat(')'); return v; }
    if (t.t === 'op' && t.v === '√') { p++; return Math.sqrt(power()); }
    if (t.t === 'id') {
      p++;
      if (isOp('(') && CALC_FN[t.v]) {
        p++;
        const args = [];
        if (!isOp(')')) { args.push(or()); while (isOp(',')) { p++; args.push(or()); } }
        eat(')');
        return CALC_FN[t.v](...args);
      }
      if (t.v === 'pi') return Math.PI;
      if (Object.prototype.hasOwnProperty.call(scope, t.v)) return Number(scope[t.v]);
      throw new Error(`「${t.v}」は使えません`);
    }
    throw new Error(`「${t.v}」の位置がおかしいです`);
  }
  function postfix() { let v = primary(); while (isOp('%')) { p++; v /= 100; } return v; }
  function power() { const b = postfix(); if (isOp('^')) { p++; return b ** unary(); } return b; }
  function unary() { if (isOp('-')) { p++; return -unary(); } if (isOp('+')) { p++; return unary(); } return power(); }
  function term() {
    let v = unary();
    for (;;) {
      if (isOp('*')) { p++; v *= unary(); } else if (isOp('/')) { p++; v /= unary(); } else if (startsPrimary()) v *= unary(); else return v;
    }
  }
  function sum() { let v = term(); for (;;) { if (isOp('+')) { p++; v += term(); } else if (isOp('-')) { p++; v -= term(); } else return v; } }
  function cmp() {
    let v = sum();
    for (;;) {
      const t = peek();
      if (!t || t.t !== 'op' || !['<', '<=', '>', '>=', '==', '!='].includes(t.v)) return v;
      p++; const r = sum();
      v = { '<': v < r, '<=': v <= r, '>': v > r, '>=': v >= r, '==': Math.abs(v - r) < 1e-9, '!=': Math.abs(v - r) >= 1e-9 }[t.v] ? 1 : 0;
    }
  }
  function and() { let v = cmp(); while (isOp('&&')) { p++; const r = cmp(); v = v && r ? 1 : 0; } return v; }
  function or() { let v = and(); while (isOp('||')) { p++; const r = and(); v = v || r ? 1 : 0; } return v; }
  if (!tk.length) throw new Error('式が空です');
  const v = or();
  if (p < tk.length) throw new Error(`「${tk[p].v}」の位置がおかしいです`);
  if (typeof v !== 'number' || Number.isNaN(v)) throw new Error('計算できませんでした');
  return v;
}

/* 表示用の数値（3 桁の有効数字。整数ならそのまま） */
function calcFmt(x, sig = 3) {
  if (typeof x !== 'number' || !Number.isFinite(x)) return '?';
  if (x === 0) return '0';
  // 整数として表示するのは 1 以上のときだけ（とても小さい値を 0 と表示しないため）
  if (Math.abs(x) >= 1 && Math.abs(x - Math.round(x)) < 1e-9 * Math.abs(x) && Math.abs(x) < 1e7) return String(Math.round(x));
  const a = Math.abs(x);
  if (a !== 0 && (a >= 1e5 || a < 1e-3)) {
    const e = Math.floor(Math.log10(a));
    const m = Number((x / 10 ** e).toPrecision(sig));
    return `${m}×10^${e}`;
  }
  return String(Number(x.toPrecision(sig)));
}

/* ---------------- 厳密な値（分数・√・π） ----------------
   式を小数ではなく「有理数 × √n × π^k」の和のまま計算して、
   途中で自然に出てくる分数・ルート・π の形で答えを見せる。
   表せないもの（sin・cos など）は null。約分と分母の有理化はする。 */
const SYM_MAX = 1e12;
function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a || 1; }
function symTerm(p, q, r = 1, k = 0) {
  if (!Number.isInteger(p) || !Number.isInteger(q) || q === 0 || Math.abs(p) > SYM_MAX || Math.abs(q) > SYM_MAX) throw new Error('sym');
  if (q < 0) { p = -p; q = -q; }
  // √r の r から平方因数を外に出す
  for (let f = 2; f * f <= r; f++) while (r % (f * f) === 0) { r /= f * f; p *= f; }
  const g = gcd(p, q);
  return { p: p / g, q: q / g, r, k };
}
function symNum(x) {
  if (!Number.isFinite(x)) throw new Error('sym');
  let str = String(x);
  if (/e/i.test(str)) {
    const [m, e] = str.toLowerCase().split('e');
    const n = Number(e);
    const t = symNum(Number(m));
    const scale = 10 ** Math.abs(n);
    return t.map((u) => (n >= 0 ? symTerm(u.p * scale, u.q, u.r, u.k) : symTerm(u.p, u.q * scale, u.r, u.k)));
  }
  const neg = str.startsWith('-'); if (neg) str = str.slice(1);
  const [i, d = ''] = str.split('.');
  if (d.length > 9) throw new Error('sym'); // 循環小数などは表せない
  return [symTerm((neg ? -1 : 1) * Number(i + d), 10 ** d.length)];
}
function symClean(list) {
  const map = new Map();
  for (const t of list) {
    const key = `${t.r}|${t.k}`;
    const o = map.get(key);
    map.set(key, o ? symTerm(o.p * t.q + t.p * o.q, o.q * t.q, t.r, t.k) : t);
  }
  const out = [...map.values()].filter((t) => t.p !== 0);
  if (out.length > 4) throw new Error('sym');
  return out.length ? out : [symTerm(0, 1)];
}
const symAdd = (a, b) => symClean(a.concat(b));
const symNeg = (a) => a.map((t) => symTerm(-t.p, t.q, t.r, t.k));
function symMul(a, b) {
  const out = [];
  for (const x of a) for (const y of b) {
    const g = gcd(x.r, y.r);
    out.push(symTerm(x.p * y.p * g, x.q * y.q, (x.r / g) * (y.r / g), x.k + y.k));
  }
  return symClean(out);
}
function symInv(a) {
  if (a.length !== 1 || a[0].p === 0) throw new Error('sym');
  const t = a[0]; // 1/(p/q·√r·π^k) = q√r / (p r) · π^-k
  return [symTerm(t.q, t.p * t.r, t.r, -t.k)];
}
function symPow(a, e) {
  if (!Number.isInteger(e) || Math.abs(e) > 8) throw new Error('sym');
  let out = [symTerm(1, 1)];
  for (let i = 0; i < Math.abs(e); i++) out = symMul(out, a);
  return e < 0 ? symInv(out) : out;
}
function symSqrt(a) {
  if (a.length !== 1) throw new Error('sym');
  const t = a[0];
  if (t.p < 0 || t.r !== 1 || t.k % 2) throw new Error('sym');
  if (t.p === 0) return a;
  return [symTerm(1, t.q, t.p * t.q, t.k / 2)]; // √(p/q) = √(pq)/q
}
const symValue = (a) => a.reduce((s, t) => s + (t.p / t.q) * Math.sqrt(t.r) * Math.PI ** t.k, 0);

/* calcEval と同じ文法で、厳密な値を計算する */
function calcSym(src, scope = {}, opt = {}) {
  const tk = calcTokens(src, opt.si);
  let p = 0;
  const peek = () => tk[p];
  const isOp = (v) => tk[p] && tk[p].t === 'op' && tk[p].v === v;
  const eat = (v) => { if (!isOp(v)) throw new Error('sym'); p++; };
  const startsPrimary = () => { const t = peek(); return t && (t.t === 'n' || t.t === 'id' || (t.t === 'op' && (t.v === '(' || t.v === '√'))); };
  const asInt = (a) => { if (a.length !== 1 || a[0].q !== 1 || a[0].r !== 1 || a[0].k !== 0) throw new Error('sym'); return a[0].p; };
  function primary() {
    const t = peek();
    if (!t) throw new Error('sym');
    if (t.t === 'n') { p++; return symNum(t.v); }
    if (t.t === 'op' && t.v === '(') { p++; const v = sum(); eat(')'); return v; }
    if (t.t === 'op' && t.v === '√') { p++; return symSqrt(power()); }
    if (t.t === 'id') {
      p++;
      if (isOp('(')) {
        if (t.v !== 'sqrt' && t.v !== 'abs') throw new Error('sym');
        p++; const v = sum(); eat(')');
        if (t.v === 'sqrt') return symSqrt(v);
        return symValue(v) < 0 ? symNeg(v) : v;
      }
      if (t.v === 'pi') return [symTerm(1, 1, 1, 1)];
      if (Object.prototype.hasOwnProperty.call(scope, t.v)) {
        const v = scope[t.v];
        if (Array.isArray(v)) return v;
        return symNum(Number(v));
      }
      throw new Error('sym');
    }
    throw new Error('sym');
  }
  function postfix() { let v = primary(); while (isOp('%')) { p++; v = symMul(v, [symTerm(1, 100)]); } return v; }
  function power() { const b = postfix(); if (isOp('^')) { p++; return symPow(b, asInt(unary())); } return b; }
  function unary() { if (isOp('-')) { p++; return symNeg(unary()); } if (isOp('+')) { p++; return unary(); } return power(); }
  function term() {
    let v = unary();
    for (;;) {
      if (isOp('*')) { p++; v = symMul(v, unary()); } else if (isOp('/')) { p++; v = symMul(v, symInv(unary())); } else if (startsPrimary()) v = symMul(v, unary()); else return v;
    }
  }
  function sum() { let v = term(); for (;;) { if (isOp('+')) { p++; v = symAdd(v, term()); } else if (isOp('-')) { p++; v = symAdd(v, symNeg(term())); } else return v; } }
  const v = sum();
  if (p < tk.length) throw new Error('sym');
  return v;
}
function calcSymSafe(src, scope, opt) { try { return calcSym(src, scope, opt); } catch (e) { return null; } }

/* 小数と並べる意味があるか（整数や有限小数だけなら出さない） */
function symWorthShowing(a) {
  if (!a) return false;
  if (a.length > 1) return true;
  const t = a[0];
  if (t.r !== 1 || t.k !== 0) return true;
  if (t.q === 1) return false;
  let q = t.q; while (q % 2 === 0) q /= 2; while (q % 5 === 0) q /= 5;
  return q !== 1; // 1/3 など、小数で割り切れないものだけ
}
/* 表示：文字（例 10√3/3、500/π）と KaTeX（\tfrac{10\sqrt{3}}{3}） */
const SUP = (n) => String(n).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);
/* 1 項を「分子・分母」の部品にする。有理化した形（10√3/3）と、分母にルートを残す形（10/√3）のうち短いほうを使う */
function symParts(t) {
  const a = Math.abs(t.p);
  const cands = [{ n: a, nr: t.r, d: t.q, dr: 1 }];
  if (t.r !== 1 && t.q !== 1 && (a * t.r) % t.q === 0) cands.push({ n: (a * t.r) / t.q, nr: 1, d: 1, dr: t.r });
  const len = (c) => String(c.n).length + String(c.d === 1 ? '' : c.d).length + (c.nr !== 1 ? 1 + String(c.nr).length : 0) + (c.dr !== 1 ? 1 + String(c.dr).length : 0);
  return cands.sort((x, y) => len(x) - len(y))[0];
}
function symFormat(a, f) {
  return a.map((t, i) => {
    const c = symParts(t);
    const numPi = t.k > 0 ? f.pi(t.k) : ''; const denPi = t.k < 0 ? f.pi(-t.k) : '';
    const numSq = c.nr !== 1 ? f.sqrt(c.nr) : ''; const denSq = c.dr !== 1 ? f.sqrt(c.dr) : '';
    const num = `${c.n === 1 && (numSq || numPi) ? '' : c.n}${numSq}${numPi}`;
    const den = `${c.d !== 1 ? c.d : ''}${denSq}${denPi}`;
    const body = den ? f.frac(num, den) : num;
    const neg = t.p < 0;
    return i === 0 ? `${neg ? f.minus : ''}${body}` : `${neg ? f.sub : f.add}${body}`;
  }).join('');
}
const symText = (a) => symFormat(a, { pi: (n) => (n === 1 ? 'π' : `π${SUP(n)}`), sqrt: (r) => `√${r}`, frac: (n, d) => `${n}/${d}`, minus: '−', sub: ' − ', add: ' + ' });
const symTex = (a) => symFormat(a, { pi: (n) => (n === 1 ? '\\pi' : `\\pi^{${n}}`), sqrt: (r) => `\\sqrt{${r}}`, frac: (n, d) => `\\tfrac{${n}}{${d}}`, minus: '-', sub: '-', add: '+' });
/* テンプレートの各段の厳密な値（変数 → 段の順に計算。表せない段は null） */
function calcSymScope(tpl, vars) {
  const sc = {};
  for (const [k, v] of Object.entries(vars)) { try { sc[k] = symNum(Number(v)); } catch (e) { /* 表せない変数 */ } }
  for (const [k, ex] of Object.entries(tpl.let || {})) { const v = calcSymSafe(ex, sc); if (v) sc[k] = v; }
  const out = {};
  for (const st of tpl.steps) {
    if (st.choices || !st.name) continue;
    const v = calcSymSafe(st.expr, sc);
    if (v) { sc[st.name] = v; out[st.name] = v; }
  }
  return out;
}

/* ---------------- テンプレート ---------------- */
function calcPick(spec) {
  if (Array.isArray(spec)) return spec[Math.floor(Math.random() * spec.length)];
  if (spec && Array.isArray(spec.choices)) return spec.choices[Math.floor(Math.random() * spec.choices.length)];
  if (spec && Number.isFinite(spec.min) && Number.isFinite(spec.max)) {
    const step = spec.step > 0 ? spec.step : 1;
    const n = Math.floor((spec.max - spec.min) / step + 1e-9);
    return Number((spec.min + step * Math.floor(Math.random() * (n + 1))).toPrecision(12));
  }
  return Number(spec);
}
/* 数値を決めて、途中の値をすべて計算する */
function calcInstance(tpl, fixed) {
  for (let tries = 0; tries < 300; tries++) {
    const scope = {};
    for (const [k, spec] of Object.entries(tpl.vars || {})) scope[k] = fixed && fixed[k] !== undefined ? fixed[k] : calcPick(spec);
    try {
      for (const [k, ex] of Object.entries(tpl.let || {})) scope[k] = calcEval(ex, scope);
      const okWhere = (tpl.where ? [].concat(tpl.where) : []).every((w) => calcEval(w, scope));
      if (!okWhere) { if (fixed) break; continue; }
      for (const st of tpl.steps) {
        if (st.choices) continue;
        const v = calcEval(st.expr, scope);
        if (!Number.isFinite(v)) throw new Error('not finite');
        if (st.name) scope[st.name] = v;
      }
      const vars = {};
      for (const k of Object.keys(tpl.vars || {})) vars[k] = scope[k];
      return { vars, scope };
    } catch (e) { if (fixed) throw e; }
  }
  throw new Error(`「${tpl.title || tpl.id}」の数値を決められませんでした（条件を見直してください）`);
}
/* {{名前}} を値に、{{=式}} を計算結果に置きかえる */
function calcFill(str, scope) {
  return String(str || '').replace(/\{\{\s*(=)?\s*([^}]+?)\s*\}\}/g, (m, isExpr, body) => {
    try {
      if (isExpr) return calcFmt(calcEval(body, scope));
      if (Object.prototype.hasOwnProperty.call(scope, body)) return calcFmt(scope[body], 4);
    } catch (e) { /* noop */ }
    return m;
  });
}
const calcStepValue = (st, scope) => (st.choices ? st.answer : calcEval(st.expr, scope));

/* ---------------- 取り込み ---------------- */
function calcValidate(t, i) {
  const at = `テンプレート${i + 1}${t && t.id ? `（${t.id}）` : ''}`;
  if (!t || typeof t !== 'object') return `${at}：形式が正しくありません`;
  if (!t.id || !t.title || !t.text) return `${at}：id・title・text は必須です`;
  if (!Array.isArray(t.steps) || !t.steps.length) return `${at}：steps がありません`;
  for (const [j, st] of t.steps.entries()) {
    if (!st.label) return `${at}：ステップ${j + 1} に label がありません`;
    if (st.choices) {
      if (!Array.isArray(st.choices) || st.choices.length < 2 || !Number.isInteger(st.answer) || !st.choices[st.answer]) return `${at}：ステップ${j + 1} の choices / answer が正しくありません`;
    } else if (!st.expr) return `${at}：ステップ${j + 1} に expr がありません`;
  }
  try { calcInstance(t); } catch (e) { return `${at}：${e.message}`; }
  return null;
}
async function calcImport(list, v) {
  const r = calcApply(list, v);
  store.touch('calcTemplates');
  if (!(await store.flush())) return;
  importReport([['計算練習', '問', r]]);
  viewSettings();
}
function calcApply(list, v = 0) {
  const C = calcData();
  const r = newCounts();
  list.forEach((t, i) => {
    const err = calcValidate(t, i);
    if (err) { r.errors.push(err); return; }
    const clean = JSON.parse(JSON.stringify(t));
    clean.subject = String(clean.subject || '理論');
    r[putItem(C.templates, clean, v)] += 1; // 古い版では上書きしない（v1.36.0）
  });
  return r;
}

/* ---------------- セッション ---------------- */
function calcStart(id, keepVars, from) {
  const C = calcData();
  const tpl = C.templates[id];
  if (!tpl) { toast('問題が見つかりません'); return; }
  let inst;
  try { inst = calcInstance(tpl); } catch (e) { toast(e.message); return; }
  if (keepVars && C.live && C.live.id === id) {
    // 同じ数字が出たら、もう一回だけ引き直す
    const same = Object.keys(inst.vars).every((k) => inst.vars[k] === C.live.vars[k]);
    if (same && Object.keys(inst.vars).length) { try { inst = calcInstance(tpl); } catch (e) { /* noop */ } }
  }
  const back = from || (keepVars && C.live && C.live.id === id ? C.live.from : null) || null;
  C.live = { id, vars: inst.vars, si: 0, tries: 0, hints: 0, steps: [], input: '', layer: 0, done: false, startedAt: Date.now(), ...(back ? { from: back } : {}) };
  store.save();
  if (location.hash === '#/calcplay') viewCalcPlay(); else go('#/calcplay');
}
function calcNextId(excludeId) {
  const C = calcData();
  const list = calcList().filter((t) => t.id !== excludeId);
  if (!list.length) return excludeId;
  const score = (t) => { const s = C.stats[t.id]; if (!s) return 0; return s.last === 'clean' ? 2 : 1; };
  const min = Math.min(...list.map(score));
  const pool = list.filter((t) => score(t) === min);
  return pool[Math.floor(Math.random() * pool.length)].id;
}
function calcScope() {
  const C = calcData(); const L = C.live; const tpl = C.templates[L.id];
  return calcInstance(tpl, L.vars).scope;
}
const CALC_PRAISE = ['せいか〜い！🎉', 'いいじゃん✨', 'ナイス計算！💯', 'その調子〜🔥', 'バッチリ👏'];
const CALC_OOPS = ['おしい〜！ヒントいくよ💡', 'ちょい待って😏 ヒント見てみて', 'もう一回いこ🔥'];

function calcSubmit(raw) {
  const C = calcData(); const L = C.live; const tpl = C.templates[L.id];
  if (!L || L.done) return;
  const st = tpl.steps[L.si];
  const scope = calcScope();
  const want = calcStepValue(st, scope);
  let got; let ok;
  if (st.choices) { got = raw; ok = raw === want; }
  else {
    try { got = calcEval(raw, { Ans: calcAns() }, { si: true }); } catch (e) { L.msg = { kind: 'err', text: e.message }; calcRender(); return; }
    const tol = Number.isFinite(st.tol) ? st.tol : Number.isFinite(tpl.tol) ? tpl.tol : CALC_TOL;
    // 相対誤差で判定（とても小さい値でも 0 を正解にしないよう、絶対誤差の下限は正解が 0 のときだけ）
    ok = want === 0 ? Math.abs(got) <= 1e-12 : Math.abs(got - want) <= Math.abs(want) * tol;
  }
  if (ok) {
    L.steps[L.si] = { got, ok: true, hints: L.tries };
    if (!st.choices) calcPushTape(raw, got, true);
    L.msg = { kind: 'ok', text: CALC_PRAISE[Math.floor(Math.random() * CALC_PRAISE.length)] };
    calcAdvance();
  } else {
    L.tries += 1; L.hints += 1;
    const hints = calcHints(st);
    if (L.tries > Math.min(CALC_HINT_MAX, hints.length)) {
      L.steps[L.si] = { got, ok: false, shown: true, hints: L.tries };
      const sym = st.choices || !st.name ? null : calcSymScope(tpl, L.vars)[st.name];
      const fr = symWorthShowing(sym) ? symText(sym) : null;
      L.msg = { kind: 'ng', text: `答えは ${st.choices ? st.choices[want] : `${calcFmt(want)}${fr ? `（＝ ${fr}）` : ''}${st.unit ? ` ${st.unit}` : ''}`} だよ。次のステップはこの値で進めよ👍` };
      calcAdvance();
    } else {
      L.msg = { kind: 'ng', text: `${CALC_OOPS[Math.min(L.tries - 1, CALC_OOPS.length - 1)]}${st.choices ? '' : `（キミの答え：${calcFmt(got)}）`}` };
    }
  }
  calcRecord(L, tpl, L.done ? C.stats[L.id].at : Date.now());
  store.save(); calcRender();
  // ふだんの解答と同じ（v1.39.0）：最後の段まで終わったら送り、途中の段はログインが生きていれば送る
  if (L.done) { if (typeof driveAuto === 'function') driveAuto({ ask: true }); } else if (typeof driveSoon === 'function') driveSoon();
}
function calcHints(st) {
  const h = Array.isArray(st.hints) ? st.hints.slice(0, CALC_HINT_MAX) : [];
  if (!h.length && st.expr) h.push('使う式を思い出してみて。問題文の数字が、どの量（電圧・電流・電力…）なのか単位で確かめよ💡');
  return h;
}
function calcAdvance() {
  const C = calcData(); const L = C.live; const tpl = C.templates[L.id];
  L.si += 1; L.tries = 0; L.input = '';
  if (L.si >= tpl.steps.length) {
    L.done = true;
    const clean = L.steps.every((s) => s.ok && !s.hints);
    const s = C.stats[L.id] || { n: 0, clean: 0 };
    s.n += 1; if (clean) s.clean += 1; s.last = clean ? 'clean' : 'miss'; s.at = Date.now();
    C.stats[L.id] = s;
  }
}
function calcAns() {
  const C = calcData();
  return C.tape.length ? C.tape[0].v : 0;
}
function calcPushTape(expr, v, judged = false) {
  const C = calcData();
  const e = String(expr).trim();
  if (e === 'Ans') return; // 「＝」のあとの Ans をそのまま判定したときは二重に残さない
  if (C.tape[0] && C.tape[0].e === e && C.tape[0].v === v) return;
  C.tape.unshift({ e, v, j: judged ? 1 : 0 });
  C.tape = C.tape.slice(0, 30);
}

/* ---------------- キーパッド ---------------- */
const CALC_KEYS = [
  [
    ['7'], ['8'], ['9'], ['÷'], ['√'],
    ['4'], ['5'], ['6'], ['×'], ['π'],
    ['1'], ['2'], ['3'], ['−'], ['²'],
    ['0'], ['.'], ['('], [')'], ['+'],
  ],
  [
    ['sin', 'sin('], ['cos', 'cos('], ['tan', 'tan('], ['^'], ['√3', '√3'],
    ['asin', 'asin('], ['acos', 'acos('], ['atan', 'atan('], ['2π', '2π'], ['1/x', '1/('],
    ['k', 'k'], ['M', 'M'], ['m', 'm'], ['μ', 'μ'], ['%'],
    ['×10ⁿ', '×10^'], ['×10⁻ⁿ', '×10^-'], ['³', '^3'], [','], ['Ans', 'Ans'],
  ],
];
function calcKeypadHTML(L) {
  const keys = CALC_KEYS[L.layer || 0];
  return `<div class="ck-grid">${keys.map(([label, ins]) => `<button type="button" class="ck ${/^[0-9.]$/.test(label) ? 'num' : ''}" data-c="key" data-ins="${esc(ins ?? label)}">${esc(label)}</button>`).join('')}
    <button type="button" class="ck fn" data-c="layer" aria-pressed="${L.layer === 1}">${L.layer === 1 ? '123' : 'fn'}</button>
    <button type="button" class="ck" data-c="key" data-ins="Ans">Ans</button>
    <button type="button" class="ck" data-c="bs" aria-label="1文字消す">⌫</button>
    <button type="button" class="ck" data-c="eq">＝</button>
    <button type="button" class="ck go" data-c="submit">判定</button></div>`;
}

/* ---------------- 画面 ---------------- */
/* 図：テンプレート自身の figures と、figuresFrom（取り込み済みの問題 id）の図をあわせて使う。
   過去問の途中式は、問題データの図を参照して容量を節約する */
function calcFigures(tpl) {
  const own = (tpl.figures || []).map((f) => (typeof f === 'string' ? { svg: f } : f));
  const from = [].concat(tpl.figuresFrom || []).flatMap((id) => {
    const q = store.d.questions[id];
    return q && q.figures ? q.figures : [];
  });
  return own.concat(from);
}
const calcHasVars = (tpl) => Object.keys(tpl.vars || {}).length > 0;
function calcProblemHTML(tpl, scope) {
  return `<article class="card c-prob"><div class="g-qmeta"><span class="tag">${esc(tpl.unit || tpl.subject)}</span><span>${esc(tpl.title)}</span></div>
    <div class="qtext">${rich(calcFill(tpl.text, scope))}${figuresHTML(calcFigures(tpl).map((f) => ({ ...f, svg: calcFill(f.svg, scope) })))}</div>
    ${tpl.figuresFrom && !calcFigures(tpl).length ? '<p class="g-note">図は、同じ回の問題ファイルを取り込むと表示されます。</p>' : ''}</article>`;
}
function calcStepsHTML(tpl, L, scope) {
  const symS = calcSymScope(tpl, L.vars);
  return `<ol class="c-steps">${tpl.steps.map((st, i) => {
    const label = calcFill(st.label, scope);
    if (i < L.si || L.done) {
      const r = L.steps[i] || {};
      const want = calcStepValue(st, scope);
      const sym = st.choices || !st.name ? null : symS[st.name];
      const fr = symWorthShowing(sym) ? symTex(sym) : '';
      const val = st.choices ? st.choices[want] : `${calcFmt(want)}${st.unit ? ` ${esc(st.unit)}` : ''}${fr ? `<small class="c-frac">（$${fr}$）</small>` : ''}`;
      return `<li class="c-step done ${r.ok ? (r.hints ? 'hinted' : 'ok') : 'ng'}"><span class="mk">${r.ok ? (r.hints ? '△' : '○') : '×'}</span><span class="lb">${inlineRich(label)}</span><b>${st.choices ? inlineRich(val) : val}</b></li>`;
    }
    if (i === L.si) {
      const hints = calcHints(st).slice(0, L.tries);
      return `<li class="c-step cur"><span class="mk">${i + 1}</span><span class="lb">${inlineRich(label)}${st.unit ? `<small>〔${esc(st.unit)}〕</small>` : ''}</span>
        ${hints.map((h, k) => `<div class="c-hint"><span class="g-av" aria-hidden="true">ギャ</span><div class="c-hint-b"><b>ヒント${k + 1}</b>${rich(calcFill(h, scope))}</div></div>`).join('')}</li>`;
    }
    return `<li class="c-step todo"><span class="mk">${i + 1}</span><span class="lb">${inlineRich(label)}</span></li>`;
  }).join('')}</ol>`;
}
function calcDisplayHTML(L, st) {
  let preview = '';
  if (L.input.trim()) {
    try {
      const v = calcEval(L.input, { Ans: calcAns() }, { si: true });
      const sym = calcSymSafe(L.input, {}, { si: true });
      const fr = symWorthShowing(sym) ? symText(sym) : null;
      preview = `= ${calcFmt(v, 6)}${fr ? `（${fr}）` : ''}`;
    } catch (e) { preview = '…'; }
  }
  return `<div class="c-disp" aria-live="polite"><div class="c-expr">${esc(L.input) || `<span class="ph">${st ? '式や数値を入力（例：40÷0.8）' : ''}</span>`}<span class="caret"></span></div><div class="c-prev">${esc(preview)}${st && st.unit ? ` <small>${esc(st.unit)}</small>` : ''}</div></div>`;
}
/* 電卓の上に「いま求める値」を 1 行で出す */
function calcNowHTML(tpl, L, st, scope) {
  const n = calcHints(st).slice(0, L.tries).length;
  return `<div class="c-now"><span class="mk">${L.si + 1}</span><span class="lb">${inlineRich(calcFill(st.label, scope))}${st.unit ? `<small>〔${esc(st.unit)}〕</small>` : ''}</span>${n ? `<button type="button" class="c-now-h" data-c="showhint">ヒント${n}</button>` : ''}</div>`;
}
function calcTapeHTML() {
  const t = calcData().tape.slice(0, 6);
  if (!t.length) return '';
  return `<div class="c-tape" aria-label="計算履歴">${t.map((x, i) => `<button type="button" data-c="tape" data-i="${i}"><span>${esc(x.e)}</span><b>${esc(calcFmt(x.v, 6))}</b></button>`).join('')}</div>`;
}
function calcMsgHTML(L) {
  if (!L.msg) return '';
  return `<p class="c-msg ${L.msg.kind}">${inlineRich(L.msg.text)}</p>`;
}
function calcDoneHTML(tpl, L, scope) {
  const clean = L.steps.filter((s) => s.ok && !s.hints).length;
  return `<section class="card c-done">
    <p class="c-score"><b>${clean}</b> / ${tpl.steps.length} ステップを一発正解${clean === tpl.steps.length ? ' 🎉 パーフェクト！' : ''}</p>
    ${tpl.explanation ? `<h3>解説</h3><div class="expl">${rich(calcFill(tpl.explanation, scope))}</div>` : ''}
    <div class="btns">
      ${calcBackToPlay(L) ? '<a class="btn primary" href="#/play">問題に戻る</a>' : ''}
      <button class="btn${calcBackToPlay(L) ? '' : ' primary'}" data-c="again">${calcHasVars(tpl) ? `${I.dice}同じ問題を別の数字で` : 'もう一回解く'}</button>
      <button class="btn" data-c="next">次の問題 ${I.next}</button>
      <button class="btn" data-c="ask">Claude に聞く文をコピー</button>
      <a class="btn" href="#/calc">一覧へ</a>
    </div>${typeof driveAutoSlot === 'function' ? driveAutoSlot('done') : ''}<div id="kaori-out"></div></section>`;
}

function calcRender() {
  if (location.hash !== '#/calcplay') return;
  const C = calcData(); const L = C.live;
  const tpl = L && C.templates[L.id];
  if (!tpl) { go('#/calc'); return; }
  const scope = calcScope();
  const st = L.done ? null : tpl.steps[L.si];
  const y = window.scrollY;
  app().innerHTML = `${topbar('計算練習', `${esc(tpl.unit || tpl.subject)} ・ ステップ ${Math.min(L.si + 1, tpl.steps.length)}/${tpl.steps.length}`, (calcHasVars(tpl) ? `<button class="iconbtn" data-c="again" aria-label="別の数字で解き直す">${I.dice}</button>` : ''), calcBackToPlay(L) ? '#/play' : '#/calc')}
    ${calcProblemHTML(tpl, scope)}
    ${calcStepsHTML(tpl, L, scope)}
    ${calcMsgHTML(L)}
    ${L.done ? calcDoneHTML(tpl, L, scope) : ''}
    ${st ? `<div class="c-dock"><div class="c-dock-in">
      ${calcNowHTML(tpl, L, st, scope)}
      ${st.choices
        ? `<div class="choices">${st.choices.map((ch, k) => `<button class="choice" data-c="choice" data-k="${k}"><span class="k">${KANA[k]}</span><span class="v">${inlineRich(ch)}</span></button>`).join('')}</div>`
        : `${calcTapeHTML()}${calcDisplayHTML(L, st)}${calcKeypadHTML(L)}`}
    </div></div>` : ''}`;
  typeset(app());
  requestAnimationFrame(() => {
    const dock = document.querySelector('.c-dock');
    app().style.paddingBottom = dock ? `${dock.offsetHeight + 20}px` : '';
    const cur = document.querySelector('.c-step.cur') || document.querySelector('.c-done');
    if (cur && L.scroll) {
      const r = cur.getBoundingClientRect();
      const bottom = window.innerHeight - (dock ? dock.offsetHeight : 0);
      if (r.top < 60 || r.bottom > bottom) window.scrollTo({ top: window.scrollY + r.top - 70, behavior: 'smooth' });
      L.scroll = false;
    } else window.scrollTo(0, y);
  });
}
/* キーを押したときは表示部分だけ書きかえる（全体を描き直すとちらつくため） */
function calcRefreshDisplay() {
  const C = calcData(); const L = C.live; const tpl = C.templates[L.id];
  const el = document.querySelector('.c-disp');
  if (el) el.outerHTML = calcDisplayHTML(L, tpl.steps[L.si]);
}

function viewCalcPlay() {
  const L = calcData().live;
  if (!L) { go('#/calc'); return; }
  L.scroll = true;
  if (typeof driveAutoOn === 'function' && driveAutoOn()) driveWarm();
  calcRender();
}

function viewCalc() {
  const C = calcData();
  const list = calcList();
  const tried = list.filter((t) => C.stats[t.id]).length;
  const clean = list.filter((t) => C.stats[t.id] && C.stats[t.id].last === 'clean').length;
  const units = [...new Set(list.map((t) => t.unit || t.subject))];
  app().innerHTML = `${topbar('計算練習', '数字が毎回変わる・途中式を1段ずつ')}
    ${!list.length ? `<div class="callout"><p>まだ計算問題がないよ。計算問題ファイル（<code>${CALC_FORMAT}</code>）を取り込むと始められるよ。</p><a class="btn primary block" href="#/settings">${I.upload}問題を取り込む</a></div>` : `
    <section class="stats"><div class="stat"><b>${list.length}</b><span>問題</span></div><div class="stat"><b>${tried}</b><span>挑戦した</span></div><div class="stat"><b>${clean}</b><span>前回パーフェクト</span></div></section>
    <button class="btn primary block" data-c="pick">${I.dice}おまかせで1問（未挑戦・ミス優先）</button>
    ${units.map((u) => `<section class="section"><h2>${esc(u)}</h2><div class="c-list">${list.filter((t) => (t.unit || t.subject) === u).map((t) => {
      const s = C.stats[t.id];
      return `<button class="c-row" data-c="open" data-id="${esc(t.id)}"><span class="c-st ${s ? s.last : ''}">${s ? (s.last === 'clean' ? '○' : '△') : '・'}</span><span class="tx"><b>${esc(t.title)}</b><small>${t.steps.length}ステップ${s ? ` ・ ${s.n}回挑戦 ・ パーフェクト${s.clean}回` : ''}</small></span>${I.next}</button>`;
    }).join('')}</div></section>`).join('')}`}
    <p class="g-note">キーパッドの「fn」で sin・cos（角度は度）、√3、k・m・μ、×10ⁿ が出るよ。</p>`;
  $('[data-c="pick"]')?.addEventListener('click', () => calcStart(calcNextId(null)));
  app().querySelectorAll('[data-c="open"]').forEach((b) => b.addEventListener('click', () => calcStart(b.dataset.id)));
}

function calcAskText() {
  const C = calcData(); const L = C.live; const tpl = C.templates[L.id];
  const scope = calcScope();
  const symAll = calcSymScope(tpl, L.vars);
  const lines = tpl.steps.map((st, i) => {
    const r = L.steps[i] || {};
    const want = calcStepValue(st, scope);
    const mine = st.choices ? st.choices[r.got] ?? '' : r.got !== undefined ? calcFmt(r.got, 4) : '';
    const sym = st.choices || !st.name ? null : symAll[st.name];
    const fr = symWorthShowing(sym) ? symText(sym) : null;
    return `${i + 1}. ${calcFill(st.label, scope)}：正解 ${st.choices ? st.choices[want] : `${calcFmt(want)}${fr ? `（＝${fr}）` : ''} ${st.unit || ''}`}／自分 ${mine}${r.ok ? (r.hints ? '（ヒントで正解）' : '（一発正解）') : '（答えを見た）'}`;
  }).join('\n');
  return `電験三種の計算練習をしていて、この問題でつまずいたところを、ギャル先生の口調で「なんでそうなるか」から教えてほしいです。

【問題】${calcFill(tpl.text, scope).replace(/\$/g, '')}

【途中式と自分の答え】
${lines}`;
}

/* ---------------- イベント ---------------- */
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-c]');
  if (!el || location.hash !== '#/calcplay') return;
  const C = calcData(); const L = C.live;
  if (!L) return;
  const a = el.dataset.c;
  if (a === 'key') { L.input += el.dataset.ins; if (L.layer === 1) { L.layer = 0; calcRender(); return; } calcRefreshDisplay(); store.save(); }
  else if (a === 'bs') {
    const m = /(Ans|asin\(|acos\(|atan\(|sin\(|cos\(|tan\(|×10\^-?|.)$/u.exec(L.input);
    L.input = m ? L.input.slice(0, -m[0].length) : '';
    calcRefreshDisplay(); store.save();
  } else if (a === 'layer') { L.layer = L.layer === 1 ? 0 : 1; calcRender(); }
  else if (a === 'eq') {
    if (!L.input.trim()) return;
    try {
      const v = calcEval(L.input, { Ans: calcAns() }, { si: true });
      calcPushTape(L.input, v); L.input = 'Ans'; L.msg = null;
    } catch (err) { L.msg = { kind: 'err', text: err.message }; }
    store.save(); calcRender();
  } else if (a === 'tape') {
    const t = C.tape[Number(el.dataset.i)];
    if (t) { L.input += calcFmt(t.v, 6).replace('×10^', '×10^'); calcRefreshDisplay(); store.save(); }
  } else if (a === 'submit') { if (L.input.trim()) { L.scroll = true; calcSubmit(L.input); } }
  else if (a === 'choice') { L.scroll = true; calcSubmit(Number(el.dataset.k)); }
  else if (a === 'showhint') {
    const cur = document.querySelector('.c-step.cur .c-hint:last-child') || document.querySelector('.c-step.cur');
    if (cur) window.scrollTo({ top: window.scrollY + cur.getBoundingClientRect().top - 80, behavior: 'smooth' });
  }
  else if (a === 'again') calcStart(L.id, true);
  else if (a === 'next') calcStart(calcNextId(L.id));
  else if (a === 'ask') {
    copyAndOpen(calcAskText(), document.getElementById('kaori-out')); // 開き先を決めてあれば、かおりのチャットも開く（v1.38.0）
  }
});
document.addEventListener('keydown', (e) => {
  if (location.hash !== '#/calcplay') return;
  const L = calcData().live;
  if (!L || L.done || e.target.closest('input, textarea, select')) return;
  if (/^[0-9.+\-*/^()]$/.test(e.key)) { L.input += { '*': '×', '/': '÷', '-': '−' }[e.key] || e.key; calcRefreshDisplay(); e.preventDefault(); }
  else if (e.key === 'Backspace') { L.input = L.input.slice(0, -1); calcRefreshDisplay(); e.preventDefault(); }
  else if (e.key === 'Enter') { if (L.input.trim()) { L.scroll = true; calcSubmit(L.input); } e.preventDefault(); }
});

function calcHomeSub() {
  const list = calcList();
  if (!list.length) return '数字が毎回変わる計算問題（要取り込み）';
  const C = calcData();
  const miss = list.filter((t) => C.stats[t.id] && C.stats[t.id].last !== 'clean').length;
  return `${list.length}問${miss ? ` ・ ミス ${miss}問` : ''} ・ 途中式を1段ずつ、電卓つき`;
}

routes.calc = viewCalc;
routes.calcplay = viewCalcPlay;
