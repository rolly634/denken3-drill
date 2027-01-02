'use strict';

/* =========================================================
   電験三種 短答ドリル
   データはすべて端末のブラウザ (IndexedDB) に保存する。
   IndexedDB が使えないときだけ、前と同じ localStorage に保存する。
   ========================================================= */

const APP_VERSION = '1.40.0';
const KEY = 'denken3-drill:v1';
const SUBJECTS = ['理論', '電力', '機械', '法規', '物理', '数学', '積分', '工担基礎', '工担技術', '工担法規'];
const KANA = ['ア', 'イ', 'ウ', 'エ', 'オ', 'カ'];
const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
const CLEAR_STREAK = 2; // 苦手克服から外れるのに必要な連続正解数

/* ---------------- icons ---------------- */
const I = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2" fill="currentColor"/><circle cx="4.5" cy="12" r="1.2" fill="currentColor"/><circle cx="4.5" cy="18" r="1.2" fill="currentColor"/></svg>',
  resume: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5.5v13l10-6.5z"/></svg>',
  target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>',
  order: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M3.5 13.5c0-1 .8-1.5 1.5-1.5s1.5.5 1.5 1.3c0 1.2-3 2.2-3 3.7h3"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4h4v4M4 20l16-16M20 16v4h-4M15 15l5 5M4 4l5 5"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4M7 9l5-5 5 5M5 20h14"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="13" height="15" rx="2"/><path d="M7.5 5V4a1 1 0 0 1 1-1H19.5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-3"/><path d="M7 10.5h6M7 14h4"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
};

/* ---------------- storage ----------------
   IndexedDB の 1 つのストア（kv）に、次の 4 つのレコードに分けて保存する。
     state         … 学習記録・ブックマーク・設定など（小さい。答えるたびに保存）
     questions     … 問題（大きい。取り込み・リセットのときだけ保存）
     cards         … 公式カード（同上）
     calcTemplates … 計算練習のテンプレート（同上）
   大きいレコードを書き直すときは、変えた側で store.touch('questions') などを呼ぶ。
   保存はまとめて少し遅らせて行い（store.save）、画面を離れるときに必ず書き出す（store.flush）。 */
const DB_NAME = 'denken3-drill';
const DB_STORE = 'kv';
const BIG_PARTS = ['questions', 'cards', 'calcTemplates'];
// 画面を閉じる瞬間は IndexedDB の書き込みが間に合わないことがあるので、学習記録だけ localStorage にも控えておく
const PENDING_KEY = 'denken3-drill:pending';
// IndexedDB を使ったことのある端末の印。あるのに開けないときは「空」ではなく「読めない」とみなす（v1.37.0）
const IDB_USED_KEY = 'denken3-drill:idb';

function idbOpen() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) { reject(new Error('no indexedDB')); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(DB_STORE)) req.result.createObjectStore(DB_STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('blocked'));
  });
}
function idbReq(r) { return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); }

const store = {
  d: null,
  db: null,          // IndexedDB。使えないときは null（localStorage に保存）
  dirty: new Set(),  // 次の flush で書くレコード
  timer: null,
  chain: Promise.resolve(true),
  migrated: false,   // localStorage から引っ越したばかりか
  failed: false,
  // 保存してあるはずの記録を読めなかった（v1.37.0）。空のデータで上書きしないよう、開き直すまで何も書かない
  readFailed: false,
  async load() {
    this.readFailed = false;
    try { this.db = await idbOpen(); } catch (e) { this.db = null; }
    let used = false;
    try { used = !!localStorage.getItem(IDB_USED_KEY); } catch (e) { /* noop */ }
    if (!this.db && used) { try { this.db = await idbOpen(); } catch (e) { this.db = null; } }
    let raw = null;
    if (this.db) {
      for (let i = 0; ; i++) {
        try { raw = await this.readAll(); this.readFailed = false; break; } catch (e) {
          this.readFailed = true;
          if (i >= 2) break;
          try { this.db.close(); } catch (e2) { /* noop */ }
          try { this.db = await idbOpen(); } catch (e2) { /* 次の読み込みで失敗として数える */ }
        }
      }
      if (this.readFailed) { this.d = normalize(null); return; }
      try { localStorage.setItem(IDB_USED_KEY, '1'); } catch (e) { /* noop */ }
      let pend = null;
      try { pend = JSON.parse(localStorage.getItem(PENDING_KEY)); } catch (e) { pend = null; }
      if (raw && pend && pend.state) {
        // 前回、書き込みが終わる前に閉じた：控えておいた学習記録を戻して書き直す
        const keep = { questions: raw.questions, cards: raw.cards, tpls: raw.calc && raw.calc.templates };
        raw = Object.assign({}, pend.state, { questions: keep.questions, cards: keep.cards });
        if (keep.tpls) { raw.calc = Object.assign({}, raw.calc || {}, { templates: keep.tpls }); }
        this.d = normalize(raw);
        await this.flush();
        return;
      }
      if (!raw) {
        // 初めて IndexedDB を使う：localStorage にある前のデータを引っ越す
        let old = null;
        try { old = JSON.parse(localStorage.getItem(KEY)); } catch (e) { old = null; }
        if (old) {
          this.d = normalize(old);
          this.touch('all');
          if (await this.flush()) { try { localStorage.removeItem(KEY); } catch (e) { /* noop */ } this.migrated = true; }
          return;
        }
      }
    } else {
      try { raw = JSON.parse(localStorage.getItem(KEY)); } catch (e) { raw = null; }
      if (!raw && used) this.readFailed = true;
    }
    this.d = normalize(raw);
  },
  async readAll() {
    const tx = this.db.transaction(DB_STORE, 'readonly');
    const os = tx.objectStore(DB_STORE);
    const [state, questions, cards, tpls] = await Promise.all(['state', ...BIG_PARTS].map((k) => idbReq(os.get(k))));
    if (!state && !questions && !cards && !tpls) return null;
    const d = state || {}; // 学習記録だけ無くなっていても、問題は使う（v1.37.0）
    d.questions = questions || {};
    d.cards = cards || {};
    if (tpls) { d.calc = d.calc && typeof d.calc === 'object' ? d.calc : {}; d.calc.templates = tpls; }
    return d;
  },
  // 大きいレコードを「書き直し」にする。'all' ですべて
  touch(part) { (part === 'all' ? BIG_PARTS : [part]).forEach((p) => this.dirty.add(p)); },
  // 学習記録などの保存。すぐには書かず、少しまとめてから書く
  save() {
    this.dirty.add('state');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.flush(); }, 150);
    return true;
  },
  // 今たまっている変更をすぐ書く。成功したら true
  flush() {
    clearTimeout(this.timer);
    if (this.readFailed) return Promise.resolve(false);
    this.dirty.add('state');
    const parts = [...this.dirty];
    this.dirty.clear();
    const run = () => (this.db ? this.writeIdbRetry(parts) : this.writeLs()).then((ok) => {
      if (!ok) parts.forEach((p) => this.dirty.add(p));
      if (ok && this.failed) this.failed = false;
      if (ok && this.db && !this.dirty.size) { try { localStorage.removeItem(PENDING_KEY); } catch (e) { /* noop */ } }
      if (ok && this.db && typeof storeChannel !== 'undefined' && storeChannel) storeChannel.postMessage({ saved: Date.now() });
      return ok;
    });
    this.chain = this.chain.then(run, run);
    return this.chain;
  },
  // 閉じる直前：学習記録（小さい部分）だけ localStorage に同期的に控えてから書き出す
  stash() {
    if (!this.db || this.readFailed) return;
    try { localStorage.setItem(PENDING_KEY, JSON.stringify({ t: Date.now(), state: this.stateOnly() })); } catch (e) { /* noop */ }
  },
  stateOnly() {
    const d = this.d;
    const state = Object.assign({}, d);
    delete state.questions; delete state.cards;
    if (d.calc) { state.calc = Object.assign({}, d.calc); delete state.calc.templates; }
    return state;
  },
  // iPad・iPhone の Safari は、アプリを裏に回したあと IndexedDB との接続が切れることがある
  // （「Connection to Indexed Database server lost」など）。そのときは開き直して 1 回だけ書き直す。
  async writeIdbRetry(parts) {
    let r = await this.writeIdb(parts);
    if (r.ok) return true;
    try {
      try { this.db.close(); } catch (e) { /* noop */ }
      this.db = await idbOpen();
      r = await this.writeIdb(parts);
      if (r.ok) return true;
    } catch (e) { r = { ok: false, err: e }; }
    this.onFail(r.err);
    return false;
  },
  writeIdb(parts) {
    return new Promise((resolve) => {
      let tx;
      try {
        tx = this.db.transaction(DB_STORE, 'readwrite');
        const os = tx.objectStore(DB_STORE);
        const d = this.d;
        if (parts.includes('state')) os.put(this.stateOnly(), 'state');
        if (parts.includes('questions')) os.put(d.questions, 'questions');
        if (parts.includes('cards')) os.put(d.cards, 'cards');
        if (parts.includes('calcTemplates')) os.put((d.calc && d.calc.templates) || {}, 'calcTemplates');
      } catch (e) { resolve({ ok: false, err: e }); return; }
      tx.oncomplete = () => resolve({ ok: true });
      tx.onerror = () => resolve({ ok: false, err: tx.error });
      tx.onabort = () => resolve({ ok: false, err: tx.error });
    });
  },
  writeLs() {
    try { localStorage.setItem(KEY, JSON.stringify(this.d)); return Promise.resolve(true); }
    catch (e) { this.onFail(e); return Promise.resolve(false); }
  },
  onFail(e) {
    if (this.failed) return;
    this.failed = true;
    const name = e && (e.name || '') ;
    const why = name === 'QuotaExceededError' ? '端末の空き容量が足りないようです'
      : `ブラウザの保存領域に書けませんでした（${name || 'エラー'}${e && e.message ? `：${String(e.message).slice(0, 80)}` : ''}）。アプリを閉じて開き直してください`;
    toast(`この端末への保存に失敗しました。${why}`, 9000);
    if (e) console.warn('save failed', e);
  },
};
// 別のタブで保存されたら読み込み直す
const storeChannel = 'BroadcastChannel' in window ? new BroadcastChannel('denken3-drill-store') : null;
if (storeChannel) {
  storeChannel.onmessage = async () => {
    if (!store.db || store.dirty.size) return;
    try { const raw = await store.readAll(); if (raw) { store.readFailed = false; store.d = normalize(raw); render(); } } catch (e) { /* noop */ }
  };
}
window.addEventListener('pagehide', () => { if (store.d) { curPause(store.d.session && store.d.session.cur); store.stash(); store.flush(); } });
document.addEventListener('visibilitychange', () => {
  if (!store.d) return;
  const c = store.d.session && store.d.session.cur;
  if (document.visibilityState === 'hidden') { curPause(c); store.stash(); store.flush(); }
  else if (/^#\/play/.test(location.hash)) curResume(c);
});

function normalize(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  return {
    v: 1,
    questions: d.questions && typeof d.questions === 'object' ? d.questions : {},
    progress: d.progress && typeof d.progress === 'object' ? d.progress : {},
    history: Array.isArray(d.history) ? d.history : [], // 回答履歴（1回答1件。バックアップに含まれる）
    skips: Array.isArray(d.skips) ? d.skips : [], // 解かずにスキップした記録（v1.33.0）。回答履歴・正誤には入れない
    bookmarks: Array.isArray(d.bookmarks) ? d.bookmarks : [],
    session: d.session || null,
    lastSession: d.lastSession || null,
    ui: Object.assign({ subject: 'all', kind: 'all', mode: 'output', cardSubject: 'all' }, d.ui || {}), // mode: output（演習）/ input（暗記）
    // 公式カード
    cards: d.cards && typeof d.cards === 'object' ? d.cards : {},
    cprog: d.cprog && typeof d.cprog === 'object' ? d.cprog : {},
    csession: d.csession || null,
    clast: d.clast || null,
    // 計算練習（calc.js）。中身の整形は calc.js の calcData() で行う
    calc: d.calc && typeof d.calc === 'object' ? d.calc : null,
  };
}

/* ---------------- 記録を消えにくくする（v1.37.0） ----------------
   ブラウザに「容量が足りなくなっても、この保存データを勝手に消さないで」と頼む（storage.persist）。
   断られることがあるので、結果を覚えて画面に出す。'yes' 保護あり／'no' 断られた／'none' 頼めないブラウザ／'' まだ聞いていない */
let keepState = '';
async function askPersist() {
  const s = navigator.storage;
  if (!s || !s.persist || !s.persisted) keepState = 'none';
  else {
    try { keepState = (await s.persisted()) || (await s.persist()) ? 'yes' : 'no'; } catch (e) { keepState = 'no'; }
  }
  document.querySelectorAll('[data-slot="persist"]').forEach((el) => { el.innerHTML = persistHTML(); });
  if (typeof driveAutoPaint === 'function') driveAutoPaint();
  return keepState;
}
function persistHTML() {
  if (keepState === 'yes') return '<b class="keep-ok">端末の保護：あり</b> 容量が足りなくなっても、ブラウザが勝手に消すことはありません。自分で閲覧データを消したり、アプリを削除したりしたときは消えます。';
  if (keepState === 'no') {
    return `<b class="keep-ng">端末の保護：まだ</b> ブラウザに頼みましたが、断られました。ホーム画面に追加したアイコンから開いて何日か使うと、通りやすくなります。アプリを開くたびに自動で頼み直します。
      <button class="linkbtn" data-act="ask-persist">いま頼み直す</button>`;
  }
  if (keepState === 'none') return '<b class="keep-ng">端末の保護：頼めません</b> このブラウザには、保存データの保護を頼む機能がありません。';
  return '端末の保護：確かめています…';
}
// この端末が空か（消えた・別のブラウザで開いた・初めて使う）。復旧の途中もここに入る
function isBlank() {
  const d = store.d;
  if (store.readFailed) return false;
  if (d.ui.restorePending || !Object.keys(d.questions).length) return true;
  return !d.history.length && !Object.keys(d.progress).length && !d.ui.historyClearedAt && !d.ui.lastSync;
}
function readFailedHTML() {
  return `<div class="callout" id="read-failed"><p><b>この端末の記録を読めませんでした。</b>消えたとは限りません。アプリを一度閉じて、開き直してください。それまでは、残っている記録を守るため、この端末には何も保存しません。</p>
      <button class="btn primary block" data-act="reload">開き直す</button></div>`;
}

/* ---------------- helpers ---------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const app = () => document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function subjectRank(s) { const i = SUBJECTS.indexOf(s); return i < 0 ? 99 : i; }
function compareQ(a, b) {
  return subjectRank(a.subject) - subjectRank(b.subject)
    || String(a.subject).localeCompare(String(b.subject), 'ja')
    || (a.order ?? 1e9) - (b.order ?? 1e9)
    || String(a.id).localeCompare(String(b.id), 'ja', { numeric: true });
}
/* 過去問かドリルか。問題データの kind（'past'／'drill'）があればそれを使う。
   無ければ、番号・出典・単元・id の形から見分ける（今あるパックは取り込み直さなくても分かれる）。
   どちらとも言えないものは null で、「すべて」のときだけ出る */
const KIND_LABEL = { all: 'すべて', past: '過去問', drill: 'ドリル' };
function kindOf(q) {
  if (q.kind === 'past' || q.kind === 'drill') return q.kind;
  const id = String(q.id || ''); const src = String(q.source || '');
  if (/^[TEML]\d{3}$/.test(String(q.no || ''))) return 'past';          // 電験の通し番号 T001・E123 など
  if (/[□☐]/.test(src) || /^オリジナル/.test(src) || /^gal-/.test(id)) return 'drill'; // 教材の □番号・オリジナル問題
  if (/^過去問/.test(String(q.unit || ''))) return 'past';               // 電力の過去問パックの単元「過去問 水力発電」
  if (/^(h\d{1,2}|r\d{1,2}[fs]?)-\d+$/.test(id)) return 'past';         // 理論の過去問 h25-05・r4f-05（番号なしで取り込んだ分）
  if (/^kt-/.test(id) || /^工担/.test(String(q.subject || ''))) return 'past'; // 工担 2デジの過去問
  return null;
}
/* 工担 2デジ：試験を受け終えたので、ふだんは画面に出さない（v1.25.0）。問題と記録は消さず、設定の「工担 2デジを表示する」で戻せる */
const isKotan = (q) => /^kt-/.test(String(q.id || '')) || /^工担/.test(String(q.subject || ''));
const isHiddenQ = (q) => !!q && !store.d.ui.showKotan && isKotan(q);
function allQ(subject = 'all', kind = 'all') {
  return Object.values(store.d.questions)
    .filter((q) => !isHiddenQ(q) && !isAliasQ(q))
    .filter((q) => (subject === 'all' || q.subject === subject) && (kind === 'all' || kindOf(q) === kind))
    .sort(compareQ);
}
/* 出典表示。教材のチェック欄「□」は表示しない（例: 法規 □159 → 法規 159）
   問題の通し番号 no（例 E123）があり、出典にまだ書かれていなければ「E123（R7下 問5）」の形で前に付ける */
const srcLabel = (q) => {
  const src = String(q.source || '').replace(/\s*[□☐]\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const no = q.no ? String(q.no) : '';
  if (no && !src.includes(no)) return src ? `${no}（${src}）` : no;
  return src || String(q.id);
};
/* 通し番号の整形。文字列か数を受け取り、前後の空白を落とす。空や長すぎるものは捨てる */
function normNo(v) {
  if (typeof v !== 'string' && !(typeof v === 'number' && Number.isFinite(v))) return '';
  const s = String(v).trim();
  return s && s.length <= 32 ? s : '';
}
const prog = (id) => store.d.progress[id] || null;
const isWeak = (id) => !!(store.d.progress[id] && store.d.progress[id].weak);
const isBm = (id) => store.d.bookmarks.includes(id);
function weakQ(subject = 'all', kind = 'all') { return allQ(subject, kind).filter((q) => isWeak(q.id)); }
// 出し直し（v1.29.0）：過去問のうち、最後の記録が ✕ か △（正解したが自信なし）の問題
const isRedo = (id) => { const p = store.d.progress[id]; return !!p && (p.last === 'ng' || (p.last === 'ok' && !!p.unsure)); };
function redoQ(subject = 'all') { return allQ(subject, 'past').filter((q) => isRedo(q.id)); }
function bmQ(subject = 'all', kind = 'all') { return allQ(subject, kind).filter((q) => isBm(q.id)); }
/* ---------------- 過去問の重複（v1.31.0） ----------------
   dups.js の DUPS（tools/dedup.py が作る。番号と回だけで、問題文は入っていない）を使う。
   - 完全一致：一番古い番号を代表にし、ほかの番号は代表の別名。別名の問題は消さずに残すが、一覧・苦手・ランダムなどには出さない。
     別名の番号で探しても、出題リストに書いても、代表が出る。番号は振り直さない。
     代表が取り込まれていない端末では、取り込まれている中で一番古い番号が代表の代わりになる。
   - 類題（数値違い・記述違い）：まとめずに、問題画面から互いに飛べるようにする。
   - 別名の番号で解いた記録（回答履歴・正誤・ブックマーク）は代表にまとめる。履歴には元の番号を via に残す。 */
const DUP_KIND = { num: '数値違い', part: '記述違い' };
let dupOverride = null; // テスト用（setDupTable）
let dupCache = null;
let qVersion = 0; // 問題を取り込むたびに上げる（重複の索引を作り直す合図）
function dupTable() {
  const t = dupOverride || (typeof DUPS === 'object' && DUPS ? DUPS : null);
  return t || { same: {}, similar: [], src: {} };
}
function setDupTable(t) { dupOverride = t; dupCache = null; }
function dupIndex() {
  const qs = store.d.questions;
  const n = qVersion;
  if (dupCache && dupCache.qs === qs && dupCache.n === n && dupCache.t === dupTable()) return dupCache;
  const t = dupTable();
  const noToId = new Map();
  Object.values(qs).forEach((q) => { if (q.no && !noToId.has(q.no)) noToId.set(q.no, q.id); });
  const groupOf = new Map(); // 番号 → [代表, 別名…]（表のとおりの並び）
  Object.entries(t.same || {}).forEach(([rep, al]) => { const g = [rep, ...[].concat(al || [])]; g.forEach((x) => groupOf.set(x, g)); });
  const canonNo = new Map(); // 番号 → この端末での代表の番号（取り込まれている中で一番古いもの）
  groupOf.forEach((g, x) => { const c = g.find((y) => noToId.has(y)); if (c) canonNo.set(x, c); });
  const similar = new Map(); // 表の代表の番号 → [{ no, kind }]
  (t.similar || []).forEach(([a, b, k]) => {
    [[a, b], [b, a]].forEach(([x, y]) => { if (!similar.has(x)) similar.set(x, []); similar.get(x).push({ no: y, kind: k }); });
  });
  dupCache = { qs, n, t, noToId, groupOf, canonNo, similar, src: t.src || {} };
  return dupCache;
}
// この問題の代表の問題（自分が代表なら自分）。重複表に無ければ自分
function repQ(q) {
  if (!q || !q.no) return q;
  const ix = dupIndex();
  const c = ix.canonNo.get(q.no);
  if (!c || c === q.no) return q;
  return store.d.questions[ix.noToId.get(c)] || q;
}
function isAliasQ(q) { return !!q && !!q.no && repQ(q) !== q; }
function canonId(id) { const q = store.d.questions[id]; return q ? repQ(q).id : id; }
// 番号 → この端末での代表の問題 id（無ければ null）
function canonIdOfNo(no) { const ix = dupIndex(); const c = ix.canonNo.get(no) || no; return ix.noToId.get(c) || null; }
// 代表に、同じ問題の別名の番号（表のとおり、取り込んでいないものも含む）
function aliasNos(q) {
  if (!q || !q.no) return [];
  const g = dupIndex().groupOf.get(q.no);
  return g ? g.filter((x) => x !== q.no) : [];
}
// 同じ問題として取り込まれている問題の id（自分も含む）。途中式のつながりを探すのに使う
function dupMemberIds(q) {
  if (!q) return [];
  const ix = dupIndex();
  const g = q.no && ix.groupOf.get(q.no);
  if (!g) return [q.id];
  return [q.id, ...g.map((x) => ix.noToId.get(x)).filter((id) => id && id !== q.id)];
}
// 代表に出す重複の情報：出題回数・出た回・類題
function dupInfo(q) {
  if (!q || !q.no) return null;
  const ix = dupIndex();
  const g = ix.groupOf.get(q.no);
  const examOf = (no) => {
    if (ix.src[no]) return ix.src[no];
    const x = store.d.questions[ix.noToId.get(no)];
    const m = x && String(x.source || '').match(/[（(]([^（）()]+)[）)]\s*$/);
    return m ? m[1] : '';
  };
  const exams = (g || [q.no]).map((no) => ({ no, exam: examOf(no) }));
  const sims = [];
  const seen = new Set();
  (g || [q.no]).forEach((no) => (ix.similar.get(no) || []).forEach((s) => {
    const id = canonIdOfNo(s.no);
    const key = id || s.no;
    if (seen.has(key) || id === q.id) return;
    seen.add(key);
    const tq = id ? store.d.questions[id] : null;
    sims.push({ no: tq && tq.no ? tq.no : s.no, id, kind: s.kind, exam: tq ? examOf(tq.no) : examOf(s.no) });
  }));
  if (!g && !sims.length) return null;
  return { times: exams.length, same: !!g, exams, sims };
}
// 法改正の注記（v1.35.0）。元の正解は残し、今の扱いを添える
function revisionHTML(q) {
  return q && q.revision ? `<div class="revnote"><b>改正あり</b>${inlineRich(q.revision)}</div>` : '';
}
function dupBadgeHTML(q) {
  const n = aliasNos(q).length;
  return n ? `<span class="times" title="同じ問題が ${n + 1} 回出ています">${n + 1}回出題</span>` : '';
}
function dupHTML(q) {
  const d = dupInfo(q);
  if (!d) return '';
  const examsText = d.exams.map((e) => `${e.exam ? esc(e.exam) : ''}<small>${esc(e.no)}</small>`).join('・');
  const sameLine = d.same
    ? `<p><span class="dk same">完全一致</span><b>${d.times}回出題</b>　${examsText}</p>`
    : '';
  const simLine = d.sims.length
    ? `<p><span class="dk sim">類題</span>${d.sims.map((s) => (s.id
      ? `<button class="simlink" data-act="similar" data-id="${esc(s.id)}">${esc(s.no)}${s.exam ? `（${esc(s.exam)}）` : ''}<small>${esc(DUP_KIND[s.kind] || '')}</small></button>`
      : `<span class="simlink off">${esc(s.no)}${s.exam ? `（${esc(s.exam)}）` : ''}<small>${esc(DUP_KIND[s.kind] || '')}・未取り込み</small></span>`)).join('')}</p>`
    : '';
  return `<div class="dupinfo">${sameLine}${simLine}</div>`;
}
// 類題を「次の問題」として今の演習に差し込む（今の並びはそのまま）
function queueSimilar(id) {
  const s = store.d.session;
  const q = store.d.questions[id];
  if (!s || !q) return;
  s.queue = [...s.queue.slice(0, s.pos + 1), id, ...s.queue.slice(s.pos + 1)];
  s.added = [...(Array.isArray(s.added) ? s.added : []), id];
  store.save();
  toast(`${q.no || srcLabel(q)} を次に出します`);
  render();
}
// 正誤の記録を 1 つにまとめる（a が代表、b が別名）。新しく解いたほうの連続正解・最後の正誤を使う
function mergeProg(a, b) {
  if (!a) return Object.assign({}, b);
  const [old, neu] = (Number(a.at) || 0) >= (Number(b.at) || 0) ? [b, a] : [a, b];
  const p = { n: (a.n || 0) + (b.n || 0), ok: (a.ok || 0) + (b.ok || 0), streak: neu.streak || 0 };
  p.weak = !!neu.weak || (!!old.weak && p.streak < CLEAR_STREAK);
  if (neu.last || old.last) p.last = neu.last || old.last;
  if (neu.at || old.at) p.at = neu.at || old.at;
  p.unsure = !!(p.last === 'ok' && (neu.last ? neu.unsure : old.unsure));
  return p;
}
const DUP_SINCE = Date.parse('2026-12-20T00:00:00+09:00'); // 別名の番号から代表を出すようになった日（v1.31.0）
// 番号 no は、この問題と同じ問題か（自分の番号か、重複表で同じ組の番号）
function sameNo(q, no) { return !!q && !!no && (q.no === no || aliasNos(q).includes(no)); }
// 重複表を直して別の問題に分かれたとき（v1.36.0）：前の表で代表にまとめた記録を、解いた番号の問題に戻す。
// 出題リストの別名で代表の問題を解いた記録（指紋 qh が代表のもの）は、その問題を解いたのだから動かさない。
// 戻す先の問題 id を返す。動かさないときは null
function unfoldId(h) {
  if (typeof h.via !== 'string' || !h.via) return null;
  const q = store.d.questions[h.id];
  if (!q || sameNo(q, h.via)) return null;
  const v = store.d.questions[dupIndex().noToId.get(h.via)];
  if (!v || v === q) return null;
  if (h.qh === questionHash(q)) return null;
  if (h.qh !== questionHash(v)) {
    // 解いたあとで図などが直っていて指紋が合わないときは、選んだ答えと正誤がどちらの正解に合うかで決める。
    // どちらにも合うなら、まとめる仕組み（v1.31.0）より前の記録だけ戻す
    const fits = (x) => Array.isArray(h.picks) && Array.isArray(h.results) && x.blanks.length === h.results.length
      && x.blanks.every((b, i) => (h.picks[i] === b.answer) === !!h.results[i]);
    if (!fits(v) || (fits(q) && h.at >= DUP_SINCE)) return null;
  }
  return canonId(v.id);
}
// 回答 1 件を代表の番号に直す（別名で解いた記録なら新しいものを返す。そうでなければそのまま）
function canonAnswer(h) {
  if (!h || typeof h.id !== 'string') return h;
  const back = unfoldId(h);
  if (back) {
    const r = store.d.questions[back];
    const o = Object.assign({}, h, { id: back, no: r.no });
    if (r.no === h.via) delete o.via;
    return o;
  }
  const q = store.d.questions[h.id];
  let rid = q ? canonId(h.id) : null;
  if (!q && typeof h.no === 'string') rid = canonIdOfNo(h.no); // この端末に別名の問題が無くても、番号で代表に寄せる
  if (!rid || rid === h.id) return h;
  const r = store.d.questions[rid];
  return Object.assign({}, h, { id: rid, ...(r && r.no ? { no: r.no } : {}), via: h.via || h.no || (q && q.no) || h.id });
}
// 回答履歴（時刻順）から、連続正解と「間違いがあるか」を数える。△（自信なし）は正解に数えるが、連続正解は 0 に戻す
function streakOf(all) {
  const clean = (h) => h.ok && !h.unsure;
  let tail = 0;
  for (let i = all.length - 1; i >= 0 && clean(all[i]); i--) tail += 1;
  return { tail, hasNg: all.some((h) => !clean(h)) };
}
const historyOf = (id) => store.d.history.filter((h) => h.id === id).sort((a, b) => a.at - b.at);
// 履歴に足した回答 news を、その問題の正誤・苦手克服に数え入れる
function addProg(id, news) {
  const p = Object.assign({ n: 0, ok: 0, streak: 0, weak: false }, store.d.progress[id] || {});
  const all = historyOf(id);
  const { tail, hasNg } = streakOf(all);
  p.n += news.length;
  p.ok += news.filter((h) => h.ok).length;
  // 履歴に誤答があれば、最後の誤答からの連続正解で決める。誤答が無ければ、前の状態に正解が続いたものとして扱う
  p.streak = hasNg ? tail : p.streak + news.length;
  p.weak = (hasNg || p.weak) && p.streak < CLEAR_STREAK;
  const last = all[all.length - 1];
  if (!p.at || last.at >= p.at) { p.last = last.ok ? 'ok' : 'ng'; p.unsure = !!(last.ok && last.unsure); p.at = last.at; }
  store.d.progress[id] = p;
}
// 履歴から別の問題へ移した回答 gone を、元の問題の正誤・苦手克服から引く（v1.36.0）
function dropProg(id, gone) {
  const p = store.d.progress[id];
  if (!p) return;
  const all = historyOf(id);
  const n = Math.max(all.length, (p.n || 0) - gone.length);
  if (!n) { delete store.d.progress[id]; return; }
  const full = all.length === n; // 履歴が残っていない古い解答があると、履歴だけでは決められない
  const { tail, hasNg } = streakOf(all);
  const o = Object.assign({}, p, { n, ok: Math.max(all.filter((h) => h.ok).length, (p.ok || 0) - gone.filter((h) => h.ok).length) });
  if (hasNg || full) { o.streak = tail; o.weak = hasNg && tail < CLEAR_STREAK; }
  const last = all[all.length - 1];
  if (last) { o.last = last.ok ? 'ok' : 'ng'; o.unsure = !!(last.ok && last.unsure); o.at = last.at; }
  store.d.progress[id] = o;
}
// 別名で解いた記録を代表にまとめる。何度呼んでも同じ。変わったら true
function foldAliases() {
  const d = store.d;
  const map = new Map();
  Object.values(d.questions).forEach((q) => { if (q.no) { const r = repQ(q); if (r !== q) map.set(q.id, r.id); } });
  let changed = false;
  const moved = []; // 別の問題に分かれて、元の番号に戻した記録（v1.36.0）
  if (Array.isArray(d.history)) {
    d.history = d.history.map((h) => {
      const c = canonAnswer(h);
      if (c !== h) { changed = true; if (unfoldId(h)) moved.push([h.id, c]); }
      return c;
    });
  }
  if (moved.length) {
    const from = new Map(); const to = new Map();
    const put = (m, id, h) => { if (!m.has(id)) m.set(id, []); m.get(id).push(h); };
    moved.forEach(([id, c]) => { put(from, id, c); put(to, c.id, c); });
    from.forEach((list, id) => dropProg(id, list));
    to.forEach((list, id) => addProg(id, list));
  }
  if (Array.isArray(d.skips)) {
    d.skips = d.skips.map((h) => { const c = canonAnswer(h); if (c !== h) changed = true; return c; });
  }
  map.forEach((rid, aid) => {
    if (d.progress[aid]) { d.progress[rid] = mergeProg(d.progress[rid], d.progress[aid]); delete d.progress[aid]; changed = true; }
    if (d.bookmarks.includes(aid)) {
      d.bookmarks = d.bookmarks.filter((x) => x !== aid);
      if (!d.bookmarks.includes(rid)) d.bookmarks.push(rid);
      changed = true;
    }
  });
  [d.session, d.lastSession].forEach((s) => {
    if (s && Array.isArray(s.queue) && s.queue.some((id) => map.has(id))) { s.queue = s.queue.map((id) => map.get(id) || id); changed = true; }
  });
  if (changed) store.save();
  return changed;
}

function subjectsPresent(list) {
  const set = new Set(list.map((q) => q.subject));
  return [...set].sort((a, b) => subjectRank(a) - subjectRank(b) || a.localeCompare(b, 'ja'));
}

/* 文章 → HTML（$...$ は KaTeX に任せる / {{n}} は空欄） */
function rich(str, slotFn) {
  let html = esc(str);
  if (slotFn) html = html.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, k) => slotFn(k));
  return html.split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
}
function inlineRich(str) { return esc(str).replace(/\n/g, '<br>'); }
function plainSnippet(q) {
  return q.text.replace(/\{\{\s*([^}]+?)\s*\}\}/g, '［$1］').replace(/\n+/g, ' ');
}
function typeset(root) {
  if (!window.renderMathInElement) return;
  try {
    window.renderMathInElement(root, {
      delimiters: [{ left: '$$', right: '$$', display: true }, { left: '$', right: '$', display: false }],
      throwOnError: false,
      strict: 'ignore',
    });
  } catch (e) { /* 数式の表示に失敗しても本文は読めるようにする */ }
}

/* ---------------- figures (SVG) ----------------
   問題データの図は SVG 文字列で受け取り、危険な要素・属性を取り除いてから表示する。 */
const SVG_BLOCK = new Set(['script', 'foreignobject', 'iframe', 'object', 'embed', 'audio', 'video', 'style',
  'animate', 'set', 'animatemotion', 'animatetransform', 'handler', 'listener']);
const svgCache = new Map();
const isSvg = (s) => typeof s === 'string' && /^\s*<svg[\s>]/i.test(s);
function sanitizeSvg(src) {
  if (svgCache.has(src)) return svgCache.get(src);
  let out = '';
  try {
    const doc = new DOMParser().parseFromString(String(src), 'image/svg+xml');
    const root = doc.documentElement;
    if (root && root.nodeName.toLowerCase() === 'svg' && !doc.getElementsByTagName('parsererror').length) {
      const walk = (el) => {
        for (const ch of [...el.children]) {
          if (SVG_BLOCK.has(ch.nodeName.toLowerCase())) { ch.remove(); continue; }
          walk(ch);
        }
        for (const a of [...el.attributes]) {
          const n = a.name.toLowerCase();
          const v = a.value.trim().toLowerCase();
          if (n.startsWith('on')) el.removeAttribute(a.name);
          else if ((n === 'href' || n.endsWith(':href')) && !(v.startsWith('#') || v.startsWith('data:image/png') || v.startsWith('data:image/jpeg'))) el.removeAttribute(a.name);
          else if (/url\s*\(\s*['"]?(?!#)|javascript:|expression\s*\(/.test(v)) el.removeAttribute(a.name);
        }
      };
      walk(root);
      const w = parseFloat(root.getAttribute('width'));
      const h = parseFloat(root.getAttribute('height'));
      if (!root.getAttribute('viewBox') && w && h) root.setAttribute('viewBox', `0 0 ${w} ${h}`);
      root.removeAttribute('width');
      root.removeAttribute('height');
      /* 黒線の画像だけの図は、暗い画面でも白い台の上に出す（has-ink）。 */
      const ink = root.querySelector('image.ink') ? ' has-ink' : '';
      root.setAttribute('class', `fig-svg${ink} ${root.getAttribute('class') || ''}`.trim());
      root.setAttribute('role', 'img');
      out = new XMLSerializer().serializeToString(root);
    }
  } catch (e) { out = ''; }
  svgCache.set(src, out);
  return out;
}
function normFigures(v) {
  if (!v) return [];
  const list = Array.isArray(v) ? v : [v];
  return list.map((f) => (typeof f === 'string' ? { svg: f } : f))
    .filter((f) => f && isSvg(f.svg))
    .map((f) => ({ svg: String(f.svg), caption: f.caption ? String(f.caption) : undefined }));
}
function figuresHTML(list) {
  return normFigures(list).map((f) => {
    const svg = sanitizeSvg(f.svg);
    if (!svg) return '';
    const ink = /class="fig-svg has-ink/.test(svg) ? ' has-ink' : '';
    return `<figure class="figure${ink}" data-act="zoom" tabindex="0" aria-label="図（タップで拡大）">${svg}${f.caption ? `<figcaption>${inlineRich(f.caption)}</figcaption>` : ''}</figure>`;
  }).join('');
}
function choiceHTML(s) {
  if (!isSvg(s)) return inlineRich(s);
  const svg = sanitizeSvg(s);
  return `<span class="choice-fig${/class="fig-svg has-ink/.test(svg) ? ' has-ink' : ''}">${svg}</span>`;
}
function openZoom(fig) {
  const svg = fig.querySelector('svg');
  if (!svg) return;
  const ov = document.createElement('div');
  ov.className = 'zoom-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-label', '図の拡大表示（タップで閉じる）');
  ov.innerHTML = `<div class="zoom-inner${svg.classList.contains('has-ink') ? ' has-ink' : ''}">${svg.outerHTML}</div><p class="zoom-hint">タップで閉じる ・ 2本指で拡大</p>`;
  ov.addEventListener('click', () => ov.remove());
  document.body.appendChild(ov);
}

let toastTimer = 0;
function toast(msg, ms = 2600) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

function topbar(title, sub = '', right = '', backHref = '#/') {
  return `<header class="topbar">
    <a class="iconbtn" href="${backHref}" aria-label="戻る">${I.back}</a>
    <h1>${esc(title)}${sub ? `<small>${sub}</small>` : ''}</h1>
    ${right}
  </header>`;
}
function starBtn(id) {
  const on = isBm(id);
  return `<button class="iconbtn star ${on ? 'on' : ''}" data-act="bm" data-id="${esc(id)}" aria-pressed="${on}" aria-label="ブックマーク">${I.star}</button>`;
}
function toggleBookmark(id) {
  const b = store.d.bookmarks;
  const i = b.indexOf(id);
  if (i >= 0) b.splice(i, 1); else b.push(id);
  store.save();
  const on = i < 0;
  document.querySelectorAll(`[data-act="bm"][data-id="${CSS.escape(id)}"]`).forEach((el) => {
    el.classList.toggle('on', on);
    el.setAttribute('aria-pressed', String(on));
    const lab = el.querySelector('.lab');
    if (lab) lab.textContent = on ? 'ブックマーク済み' : 'ブックマーク';
  });
  toast(on ? 'ブックマークに追加しました' : 'ブックマークを外しました');
}

function chipsHTML(list, selected) {
  const subs = subjectsPresent(list);
  const chips = [['all', 'すべて', list.length]].concat(subs.map((s) => [s, s, list.filter((q) => q.subject === s).length]));
  return `<div class="chips" role="group" aria-label="科目で絞り込み">${chips.map(([v, label, n]) =>
    `<button class="chip" data-act="subject" data-v="${esc(v)}" aria-pressed="${v === selected}">${esc(label)}<small>${n}</small></button>`).join('')}</div>`;
}
/* 「すべて／過去問／ドリル」の切り替え。科目チップの上に出す。最後に選んだものを覚える（ui.kind） */
function kindChipsHTML(list, selected) {
  return `<div class="chips kinds" role="group" aria-label="過去問かドリルかで絞り込み">${['all', 'past', 'drill'].map((v) => {
    const n = v === 'all' ? list.length : list.filter((q) => kindOf(q) === v).length;
    return `<button class="chip" data-act="kind" data-v="${v}" aria-pressed="${v === selected}">${KIND_LABEL[v]}<small>${n}</small></button>`;
  }).join('')}</div>`;
}
/* 選んだ種類が一覧に1問も無いときは、表示だけ「すべて」にする（覚えている選択は変えない） */
function currentKind(list) {
  const k = store.d.ui.kind;
  if (k !== 'past' && k !== 'drill') return 'all';
  return list.some((q) => kindOf(q) === k) ? k : 'all';
}
function byKind(list, kind) { return kind === 'all' ? list : list.filter((q) => kindOf(q) === kind); }
function currentSubject(list) {
  const s = store.d.ui.subject;
  if (s !== 'all' && !list.some((q) => q.subject === s)) return 'all';
  return s;
}

function statusOf(id) {
  const p = prog(id);
  if (!p) return ['', '–'];
  if (p.last === 'ok' && p.unsure) return ['unsure', '△'];
  return p.last === 'ok' ? ['ok', '○'] : ['ng', '×'];
}
function rowsHTML(list, { grouped = true, via = null } = {}) {
  let html = '';
  let curGroup = null;
  let open = false;
  for (const q of list) {
    const g = `${q.subject} ・ ${q.unit || 'その他'}`;
    if (grouped && g !== curGroup) {
      if (open) html += '</ul>';
      html += `<h2 class="group-h">${esc(g)}</h2><ul class="qlist">`;
      curGroup = g; open = true;
    } else if (!grouped && !open) { html += '<ul class="qlist">'; open = true; }
    const [cls, mark] = statusOf(q.id);
    html += `<li><button class="qrow" data-act="open" data-id="${esc(q.id)}">
      <span class="st ${cls}" aria-hidden="true">${mark}</span>
      <span class="body">
        <span class="src">${esc(srcLabel(q))}${dupBadgeHTML(q)}${q.revision ? '<span class="rev">改正あり</span>' : ''}${isWeak(q.id) ? '<span class="weak">苦手</span>' : ''}</span>
        ${via && via.get(q.id) ? `<span class="via">${esc(via.get(q.id))} と同じ問題</span>` : ''}
        <span class="snip">${esc(plainSnippet(q))}</span>
      </span>
      ${isBm(q.id) ? `<span class="bm" aria-label="ブックマーク済み">${I.star}</span>` : ''}
    </button></li>`;
  }
  if (open) html += '</ul>';
  return html;
}

/* ---------------- sessions ---------------- */
const MODE_TITLE = { list: '問題一覧', weak: '苦手克服', redo: '出し直し', bookmark: 'ブックマーク', random: 'ランダム演習', order: '出題リスト' };

function startSession(mode, ids, pos = 0, subject = 'all', kind = 'all', extra = null) {
  if (!ids.length) { toast('出題できる問題がありません'); return; }
  store.d.session = {
    mode, subject, kind, title: MODE_TITLE[mode] || '演習',
    queue: ids, pos, endless: mode === 'random', cur: null,
    stats: { n: 0, ok: 0 }, startedAt: Date.now(),
    ...(extra || {}),
  };
  store.save();
  go('#/play');
}
function randomQueue(subject, avoidFirst, kind = 'all') {
  const ids = allQ(subject, kind).map((q) => q.id);
  let q = shuffle(ids);
  if (q.length > 1 && q[0] === avoidFirst) { [q[0], q[1]] = [q[1], q[0]]; }
  return q;
}

function go(hash) {
  if (location.hash === hash) render(); else location.hash = hash;
}

/* ---------------- views ---------------- */
function viewHome() {
  const qs = allQ();
  const answered = qs.filter((q) => prog(q.id));
  const lastOk = answered.filter((q) => prog(q.id).last === 'ok').length;
  const weakN = weakQ().length;
  const redoN = redoQ().length;
  const bmN = bmQ().length;
  const ck = cardCounts();
  const s = store.d.session;
  let resumeSub = 'まだ記録がありません';
  let resumeOn = false;
  if (s && s.queue && s.queue.length) {
    const q = store.d.questions[s.queue[s.pos]];
    resumeOn = true;
    resumeSub = `${esc(s.title)}${s.endless ? '' : `（${s.pos + 1}/${s.queue.length}）`}${q ? ` ・ ${esc(srcLabel(q))}` : ''}`;
  }
  app().innerHTML = `
    <header class="brand">
      <div class="brand-text">
        <div class="kicker">電験三種 ・ 短答式</div>
        <h1>短答ドリル</h1>
      </div>
      <a class="iconbtn" href="#/settings" aria-label="設定と問題の取り込み">${I.gear}</a>
    </header>
    <section class="stats" aria-label="学習状況">
      <div class="stat"><b>${qs.length}</b><span>収録問題</span></div>
      <div class="stat"><b>${answered.length}</b><span>回答済み</span></div>
      <div class="stat"><b>${answered.length ? pct(lastOk, answered.length) + '<small style="font-size:13px">%</small>' : '–'}</b><span>直近の正答率</span></div>
    </section>
    ${store.readFailed ? readFailedHTML() : typeof driveRestoreHTML === 'function' ? driveRestoreHTML() : ''}
    ${qs.length || store.readFailed ? '' : `<div class="callout"><p>まだ問題がありません。Claude が作った問題ファイル（.json）を取り込むと演習を始められます。</p>
      <a class="btn block" href="#/settings">${I.upload}問題を取り込む</a></div>`}
    ${typeof planSlot === 'function' ? planSlot() : ''}
    ${typeof driveAutoSlot === 'function' ? driveAutoSlot('home') : ''}
    <nav class="menu">
      <a class="menu-item ${resumeOn ? 'primary' : ''}" href="#/resume" aria-disabled="${!resumeOn}">
        <span class="ic">${I.resume}</span><span class="tx"><b>続きから</b><span>${resumeSub}</span></span></a>
      <a class="menu-item calc" href="#/calc">
        <span class="ic">${I.calc}</span><span class="tx"><b>計算練習</b><span>${typeof calcHomeSub === 'function' ? calcHomeSub() : '数字が毎回変わる計算問題'}</span></span></a>
      <a class="menu-item" href="#/order" aria-disabled="${!qs.length}">
        <span class="ic">${I.order}</span><span class="tx"><b>出題リスト</b><span>${store.d.ui.orderText ? `前回：${esc(orderSummary(store.d.ui.orderText))}` : 'かおりの番号の並び（T064 T082 …）を貼って、その順に解く'}</span></span></a>
      <a class="menu-item" href="#/list" aria-disabled="${!qs.length}">
        <span class="ic">${I.list}</span><span class="tx"><b>問題一覧</b><span>科目・単元ごとに選んで解く</span></span>
        <span class="badge">${qs.length}</span></a>
      <a class="menu-item" href="#/weak" aria-disabled="${!qs.length}">
        <span class="ic">${I.target}</span><span class="tx"><b>苦手克服</b><span>間違えた問題（${CLEAR_STREAK}回連続正解で卒業）${redoN ? `・出し直し ${redoN}問` : ''}</span></span>
        <span class="badge ${weakN ? 'ng' : ''}">${weakN}</span></a>
      <a class="menu-item" href="#/bookmarks" aria-disabled="${!qs.length}">
        <span class="ic">${I.star}</span><span class="tx"><b>ブックマーク</b><span>あとで見返したい問題</span></span>
        <span class="badge">${bmN}</span></a>
      <a class="menu-item" href="#/random" aria-disabled="${!qs.length}">
        <span class="ic">${I.shuffle}</span><span class="tx"><b>ランダム演習</b><span>区切りなく次々に出題</span></span></a>
      <a class="menu-item" href="#/cards">
        <span class="ic">${I.book}</span><span class="tx"><b>公式カード</b><span>${ck.total ? `学習済み ${ck.learned} / ${ck.total}枚` : 'カードを取り込むと使えます'}</span></span>
        <span class="badge">${ck.total}</span></a>
    </nav>
    ${installHTML()}
  `;
}

let deferredInstall = null;
function installHTML() {
  if (!deferredInstall) return '';
  return `<div style="margin-top:16px"><button class="btn block" data-act="install">ホーム画面にアプリとして追加</button></div>`;
}

/* ---------- 問題一覧の検索 ----------
   番号（T005、T5 でも）・出典（「理論 1」は教材の「理論 □1」に当たる）・id がぴったり合う問題があればそれだけを出す。
   無ければ番号・出典・id・単元・問題文に含む問題を出す。科目・種類の切り替えとは関係なく全問から探す。
   数字だけ（289、0289、5 など）のときは、番号の数字がぴったり合う問題（T289・E289…）を科目の順で先頭に並べ、
   そのあとに数字を含むほかの問題を今までどおり続ける（v1.28.0）。結果の配列の top は先頭に並べた件数。
   探している言葉は画面を離れても覚えておく（問題を解いて一覧に戻っても結果が残る）。保存はしない */
let listQuery = '';
const searchKeyCache = new WeakMap();
function normKey(v) { return String(v || '').normalize('NFKC').toUpperCase().replace(/[\s□☐()（）［］[\]「」・、。,.]/g, ''); }
function searchKeys(q) {
  let k = searchKeyCache.get(q);
  if (!k) {
    // 完全一致の別名（T203 など）とその回（R5上 問5）でも代表が見つかるように（v1.31.0）
    const al = aliasNos(q);
    const src = dupTable().src || {};
    const alKeys = al.flatMap((no) => [no, src[no] ? `${no}（${src[no]}）` : '', src[no] || '']).filter(Boolean);
    k = { exact: [q.no, q.source, srcLabel(q), q.id, ...alKeys].filter(Boolean).map(normKey),
      any: normKey(`${q.no || ''}|${srcLabel(q)}|${q.id}|${q.unit || ''}|${alKeys.join('|')}|${q.text}`), al };
    searchKeyCache.set(q, k);
  }
  return k;
}
const noNum = (q) => { const m = String(q.no || '').match(/^[TEML](\d{3})$/); return m ? Number(m[1]) : null; };
const numOf = (no) => { const m = String(no || '').match(/^[TEML](\d{3})$/); return m ? Number(m[1]) : null; };
// 検索で、代表ではなく別名の番号に当たったとき、その番号（一覧に「T203 と同じ問題」と出す）
function viaAlias(q, k, n) {
  const al = searchKeys(q).al || [];
  if (n != null) return noNum(q) === n ? '' : (al.find((no) => numOf(no) === n) || '');
  if (searchKeys(q).exact.slice(0, 4).includes(k)) return '';
  const src = dupTable().src || {};
  return al.find((no) => normKey(no) === k || k.startsWith(normKey(no)) || (src[no] && normKey(src[no]) === k)) || '';
}
function searchQ(query) {
  let k = normKey(query);
  if (!k) return null;
  const m = k.match(/^([TEML])0*(\d{1,3})$/);
  if (m) k = m[1] + m[2].padStart(3, '0');
  const all = allQ();
  if (/^\d+$/.test(k)) {
    const n = Number(k);
    const top = n >= 1 && n <= 999 ? all.filter((q) => noNum(q) === n || (searchKeys(q).al || []).some((no) => numOf(no) === n)) : [];
    const seen = new Set(top.map((q) => q.id));
    const exact = all.filter((q) => !seen.has(q.id) && searchKeys(q).exact.includes(k));
    exact.forEach((q) => seen.add(q.id));
    const rest = all.filter((q) => !seen.has(q.id) && searchKeys(q).any.includes(k));
    const list = [...top, ...exact, ...rest];
    return Object.assign(list, { top: top.length, num: n, via: new Map(top.map((q) => [q.id, viaAlias(q, k, n)]).filter((x) => x[1])) });
  }
  const exact = all.filter((q) => searchKeys(q).exact.includes(k));
  const list = exact.length ? exact : all.filter((q) => searchKeys(q).any.includes(k));
  return Object.assign(list, { top: 0, via: new Map(exact.map((q) => [q.id, viaAlias(q, k, null)]).filter((x) => x[1])) });
}

function viewList() {
  /* 見出しと検索欄はひとまとめにして、スクロールしても上に出しておく */
  app().innerHTML = `<div class="listhead">${topbar('問題一覧', '<span id="listcount"></span>')}
    <div class="qsearch"><input type="search" data-act="qsearch" enterkeyhint="go" autocomplete="off"
      placeholder="番号・出典で探す（289、T005、理論1）" aria-label="番号・出典で探す" value="${esc(listQuery)}"></div></div>
    <div id="listbody"></div>`;
  const box = $('[data-act="qsearch"]');
  let timer = null;
  box.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { listQuery = box.value; listBody(); }, 150);
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { box.value = ''; listQuery = ''; listBody(); return; }
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return; // 日本語入力の確定の Enter では開かない
    e.preventDefault();
    clearTimeout(timer); listQuery = box.value;
    const hits = searchQ(listQuery);
    // 1 件だけ、または番号がぴったり合う問題が 1 つだけなら、それをすぐ開く
    if (hits && (hits.length === 1 || hits.top === 1)) { box.blur(); startSession('list', [hits[0].id], 0); return; }
    listBody(); box.blur();
  });
  listBody();
}
function listBody() {
  const body = $('#listbody');
  if (!body) return;
  const hits = searchQ(listQuery);
  const sub = $('#listcount');
  if (hits) {
    if (sub) sub.textContent = `${hits.length}件`;
    const top = hits.top || 0;
    const lead = hits.length === 1 ? 'この問題を開けます（Enter でもすぐ開く）。'
      : top === 1 ? `番号が ${hits.num} の問題を先頭に出しています（Enter ですぐ開く）。ほかに数字を含む問題も続きます。`
      : top ? `番号が ${hits.num} の問題 ${top}件を先頭に、ほかに数字を含む問題も続けて出しています。タップした問題から、この並び順で出題します。`
      : `${hits.length}件見つかりました。タップした問題から、この並び順で出題します。`;
    // 番号が合う問題は見出しを分けて先頭に置く（あとに続く問題の単元の見出しと混ざらないように）
    const rows = top && hits.length > top
      ? `<h2 class="group-h" data-top="1">番号が ${hits.num} の問題</h2>${rowsHTML(hits.slice(0, top), { grouped: false, via: hits.via })}${rowsHTML(hits.slice(top))}`
      : rowsHTML(hits, { via: hits.via });
    body.innerHTML = hits.length
      ? `<p class="lead">${lead}</p>${rows}`
      : '<div class="empty">見つかりません。番号（T005、数字だけでも）や出典（理論 1）で探せます。</div>';
    const ids = hits.map((q) => q.id);
    bindRows((id) => startSession('list', ids, Math.max(0, ids.indexOf(id))), body);
    return;
  }
  const every = allQ();
  const kd = currentKind(every);
  const all = byKind(every, kd);
  const sb = currentSubject(all);
  const list = allQ(sb, kd);
  if (sub) sub.textContent = `${list.length}問`;
  body.innerHTML = `${every.length ? kindChipsHTML(every, kd) : ''}
    ${chipsHTML(all, sb)}
    <p class="lead">タップした問題から、この並び順で出題します。</p>
    ${list.length ? rowsHTML(list) : `<div class="empty">問題がありません</div>`}`;
  bindRows((id) => {
    const ids = list.map((q) => q.id);
    startSession('list', ids, Math.max(0, ids.indexOf(id)), sb, kd);
  }, body);
}

function viewCollection(kind) {
  const isWeakView = kind === 'weak';
  // 苦手克服の中の「出し直し」：過去問で最後が ✕・△ の問題だけ（v1.29.0）。最後に選んだほうを覚える（ui.weakScope）
  const redoN = isWeakView ? redoQ().length : 0;
  const redo = isWeakView && store.d.ui.weakScope === 'redo';
  const every = redo ? redoQ() : isWeakView ? weakQ() : bmQ();
  const kd = redo ? 'past' : currentKind(every);
  const base = byKind(every, kd);
  const sub = currentSubject(base);
  const list = redo ? redoQ(sub) : isWeakView ? weakQ(sub, kd) : bmQ(sub, kd);
  const title = redo ? '出し直し' : isWeakView ? '苦手克服' : 'ブックマーク';
  const mode = redo ? 'redo' : isWeakView ? 'weak' : 'bookmark';
  const emptyMsg = redo
    ? `${I.target}<p>出し直す問題はありません。<br>過去問で、最後に ✕ だった問題と、正解でも「自信なし △」を付けた問題がここに集まります。</p>`
    : isWeakView
      ? `${I.target}<p>苦手な問題はありません。<br>間違えた問題はここに集まり、${CLEAR_STREAK}回連続で正解すると外れます。</p>`
      : `${I.star}<p>ブックマークした問題はありません。<br>問題画面・解説画面の ☆ から追加できます。</p>`;
  const scopeHTML = isWeakView ? `<div class="chips scope" role="group" aria-label="苦手克服の範囲">
      <button class="chip" data-act="wscope" data-v="all" aria-pressed="${!redo}">苦手すべて<small>${weakQ().length}</small></button>
      <button class="chip" data-act="wscope" data-v="redo" aria-pressed="${redo}">出し直し（最後が ✕・△ の過去問）<small>${redoN}</small></button>
    </div>` : '';
  app().innerHTML = `${topbar(title, `${list.length}問`)}
    ${scopeHTML}
    ${redo ? '<p class="lead">過去問で、最後の記録が ✕ か △（自信なし）の問題です。○ で答えると外れ、△ を付けるとまた残ります。</p>' : ''}
    ${!redo && every.length ? kindChipsHTML(every, kd) : ''}
    ${base.length ? chipsHTML(base, sub) : ''}
    ${list.length ? `
      <button class="btn primary block" data-act="start">${I.resume}${list.length}問を解く</button>
      <div style="height:8px"></div>
      ${rowsHTML(list)}` : `<div class="empty">${emptyMsg}</div>`}`;
  const ids = list.map((q) => q.id);
  $('[data-act="start"]')?.addEventListener('click', () => startSession(mode, ids, 0, sub, kd));
  bindRows((id) => startSession(mode, ids, Math.max(0, ids.indexOf(id)), sub, kd));
}

function viewRandom() {
  const every = allQ();
  const kd = currentKind(every);
  const all = byKind(every, kd);
  const sub = currentSubject(all);
  const n = allQ(sub, kd).length;
  const scope = `${kd === 'all' ? '' : `${KIND_LABEL[kd]}・`}${sub === 'all' ? '全科目' : esc(sub)}`;
  app().innerHTML = `${topbar('ランダム演習')}
    <p class="lead">選んだ範囲からランダムに出題します。全問を一巡すると並びを変えてまた最初から。好きなところでやめられます。</p>
    ${every.length ? kindChipsHTML(every, kd) : ''}
    ${chipsHTML(all, sub)}
    <button class="btn primary block" data-act="start" ${n ? '' : 'disabled'}>${I.shuffle}${scope}（${n}問）で始める</button>`;
  $('[data-act="start"]').addEventListener('click', () => startSession('random', randomQueue(sub, undefined, kd), 0, sub, kd));
}

/* ---------------- 出題リスト（v1.30.0） ----------------
   かおり（教える役の Claude）が出す番号の並び「T064 T082 T046 T262」を貼ると、その順に 1 問ずつ出す。
   番号は過去問の通し番号（理論 T・電力 E・機械 M・法規 L ＋ 3 桁。T64 も T064 と読む）。
   番号のないドリルは問題の id（gal-… など）をそのまま書けば同じように出せる。
   区切りは空白・改行・カンマ・読点・矢印など何でもよく、「T064（R5上 問3）」のような書き添えは読みとばす。
   見つからない番号はとばして、何をとばしたかを出す。
   リンク：#/order?q=T064,T082,T046 で開くと、その並びですぐ始まる。 */
const ORDER_SPLIT = /[\s,、，;；・\/|()（）[\]［］「」『』【】<>＜＞→⇒➡+＋]+/;
function orderIndex() {
  const byNo = new Map(); const byId = new Map();
  allQ().forEach((q) => {
    if (q.no) { const k = normKey(q.no); if (!byNo.has(k)) byNo.set(k, q.id); }
    byId.set(normKey(q.id), q.id);
  });
  // 完全一致の別名の番号・id は代表を出す（v1.31.0）。取り込んでいない別名の番号でも代表が出る
  const alias = new Map();
  allQ().forEach((q) => aliasNos(q).forEach((no) => {
    const k = normKey(no);
    if (!byNo.has(k)) { byNo.set(k, q.id); alias.set(k, q.no); }
    const a = store.d.questions[dupIndex().noToId.get(no)];
    if (a && !byId.has(normKey(a.id))) { byId.set(normKey(a.id), q.id); alias.set(normKey(a.id), q.no); }
  }));
  return { byNo, byId, alias };
}
// テキスト → { ids: 出題順の id, items: [{ tok, id }], missing: [見つからない番号] }
function parseOrder(text) {
  const { byNo, byId, alias } = orderIndex();
  const items = []; const missing = [];
  const pushNo = (L, d) => {
    const key = L + String(Number(d)).padStart(3, '0');
    const id = byNo.get(key);
    if (id) items.push({ tok: alias.has(key) ? `${key}→${alias.get(key)}` : key, id }); else missing.push(key);
  };
  String(text || '').normalize('NFKC').split(ORDER_SPLIT).forEach((raw) => {
    const t = normKey(raw).replace(/[:：.．!！?？*＊#＃。]+/g, '');
    if (!t) return;
    const m = t.match(/^([TEML])0*(\d{1,3})$/);
    if (m) { pushNo(m[1], m[2]); return; }
    if (byId.has(t)) { items.push({ tok: alias.has(t) ? `${raw.trim()}→${alias.get(t)}` : raw.trim(), id: byId.get(t) }); return; }
    if (byNo.has(t)) { items.push({ tok: raw.trim(), id: byNo.get(t) }); return; }
    if (/^\d+$/.test(t)) return; // 「1.」「2)」のような箇条書きの番号
    const inner = [...t.matchAll(/(?:^|[^A-Z])([TEML])(\d{1,3})(?!\d)/g)];
    if (inner.length) { inner.forEach((x) => pushNo(x[1], x[2])); return; }
    if (/^[A-Z0-9]+(?:-[A-Z0-9]+)+$/.test(t)) missing.push(raw.trim()); // id の形なのに無い
    // それ以外（R5上・問3 などの書き添え）は読みとばす
  });
  return { ids: items.map((x) => x.id), items, missing };
}
function orderSummary(text) {
  const r = parseOrder(text);
  if (!r.items.length) return '問題が見つかりません';
  const head = r.items.slice(0, 4).map((x) => x.tok).join(' ');
  return `${head}${r.items.length > 4 ? ' …' : ''}（${r.items.length}問）`;
}
function orderQueryText() {
  const h = location.hash; const i = h.indexOf('?');
  if (i < 0) return null;
  const qs = h.slice(i + 1);
  const sp = new URLSearchParams(qs);
  const v = sp.get('q') ?? sp.get('list') ?? sp.get('order');
  if (v != null) return v;
  try { return decodeURIComponent(qs.replace(/\+/g, ' ')); } catch (e) { return qs; }
}
function orderLink(ids) {
  const toks = ids.map((id) => { const q = store.d.questions[id]; return q && q.no ? q.no : id; });
  return `${location.origin}${location.pathname}#/order?q=${toks.map(encodeURIComponent).join(',')}`;
}
function missingText(missing) { return `見つからない番号をとばしました：${missing.slice(0, 8).join(' ')}${missing.length > 8 ? ` ほか${missing.length - 8}件` : ''}`; }
function startOrder(text) {
  const r = parseOrder(text);
  store.d.ui.orderText = String(text || '').slice(0, 4000);
  store.save();
  if (!r.ids.length) { toast(r.missing.length ? `${missingText(r.missing)}。出せる問題がありません` : '番号が見つかりません（T064 のように書いてください）', 5000); return false; }
  // 別名の番号で書かれていた問題は、その番号を覚えておく（解いた記録の via、「かおりに送る」のまとめに出す）
  const via = {};
  r.items.forEach((x) => { const i = x.tok.indexOf('→'); if (i > 0 && !via[x.id]) via[x.id] = x.tok.slice(0, i); });
  startSession('order', r.ids, 0, 'all', 'all', { ...(r.missing.length ? { missing: r.missing.slice(0, 50) } : {}), ...(Object.keys(via).length ? { via } : {}) });
  if (r.missing.length) toast(missingText(r.missing), 5000);
  return true;
}
function viewOrder() {
  const fromLink = orderQueryText();
  if (fromLink != null) {
    // リンクで開いたとき：アドレスから並びを外して（戻るで始まり直さないように）、すぐ始める
    try { history.replaceState(null, '', '#/order'); } catch (e) { /* noop */ }
    if (startOrder(fromLink)) return;
  }
  const text = store.d.ui.orderText || '';
  // 出題リストで解いた分があれば、途中でも前回でも「かおりに送る」を出す（v1.32.0）
  const cur = store.d.session && store.d.session.mode === 'order' && kaoriText(store.d.session) ? store.d.session : null;
  const last = !cur && store.d.lastSession && store.d.lastSession.mode === 'order' && kaoriText(store.d.lastSession) ? store.d.lastSession : null;
  const sent = cur ? { s: cur, live: true } : last ? { s: last, live: false } : null;
  app().innerHTML = `${topbar('出題リスト')}
    <p class="lead">かおりが出す番号の並びを貼ると、その順に 1 問ずつ出します。解き終わると次へ進みます。</p>
    <textarea class="ordertext" data-act="otext" rows="4" autocomplete="off" spellcheck="false"
      placeholder="例：T064 T082 T046 T262" aria-label="番号の並び">${esc(text)}</textarea>
    <div id="opreview"></div>
    <button class="btn primary block" data-act="ostart">${I.resume}この順で解く</button>
    <div style="height:8px"></div>
    <button class="btn block" data-act="olink">${I.list}この並びのリンクをコピー</button>
    <p class="lead small">番号は 理論 T・電力 E・機械 M・法規 L ＋ 数字（T64 も T064 と同じ）。区切りは空白・改行・カンマどれでも。「T064（R5上 問3）」のような書き添えは読みとばします。</p>
    ${sent ? `<div style="height:8px"></div><button class="btn block" data-act="okaori">${I.list}${sent.live ? '解いたところまでをかおりに送る' : '前回の結果をかおりに送る'}</button><div id="kaori-out"></div>` : ''}`;
  const box = $('[data-act="otext"]');
  const preview = () => {
    const r = parseOrder(box.value);
    const el = $('#opreview');
    if (!box.value.trim()) { el.innerHTML = ''; return r; }
    el.innerHTML = `<p class="lead">${r.items.length ? `${r.items.length}問：${esc(r.items.map((x) => x.tok).join(' → '))}` : '問題が見つかりません'}</p>
      ${r.missing.length ? `<p class="lead warn">見つからない番号（とばします）：${esc(r.missing.join(' '))}</p>` : ''}`;
    $('[data-act="ostart"]').disabled = !r.ids.length;
    $('[data-act="olink"]').disabled = !r.ids.length;
    return r;
  };
  let timer = null;
  box.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { store.d.ui.orderText = box.value.slice(0, 4000); store.save(); preview(); }, 150); });
  preview();
  if (!box.value.trim()) { $('[data-act="ostart"]').disabled = true; $('[data-act="olink"]').disabled = true; }
  $('[data-act="ostart"]').addEventListener('click', () => startOrder(box.value));
  $('[data-act="okaori"]')?.addEventListener('click', () => copyKaori(sent.s, $('#kaori-out'), { partial: sent.live }));
  $('[data-act="olink"]').addEventListener('click', async () => {
    const r = parseOrder(box.value);
    if (!r.ids.length) return;
    const url = orderLink(r.ids);
    try { await navigator.clipboard.writeText(url); toast('リンクをコピーしました'); }
    catch (e) { window.prompt('このリンクをコピーしてください', url); }
  });
}

/* 一覧の抜粋の数式は、画面に近づいた行から組む（1000問を超える一覧で全部を一度に組むと数秒かかるため） */
let rowMathObserver = null;
function typesetRows(root) {
  if (rowMathObserver) { rowMathObserver.disconnect(); rowMathObserver = null; }
  const rows = [...root.querySelectorAll('.qlist > li')].filter((li) => li.textContent.includes('$'));
  if (!rows.length) return;
  if (!('IntersectionObserver' in window)) { typeset(root); return; }
  const ob = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) { ob.unobserve(e.target); typeset(e.target); } });
  }, { rootMargin: '600px 0px' });
  rows.forEach((li) => ob.observe(li));
  rowMathObserver = ob;
}
function bindRows(onOpen, root = app()) {
  typesetRows(root);
  root.querySelectorAll('[data-act="open"]').forEach((el) => el.addEventListener('click', () => onOpen(el.dataset.id)));
}

/* ---------- play ---------- */
function ensureCur(s) {
  // 削除された問題・隠している問題はとばす
  let guard = 0;
  while (s.pos < s.queue.length && (!store.d.questions[s.queue[s.pos]] || isHiddenQ(store.d.questions[s.queue[s.pos]])) && guard++ < 10000) s.pos++;
  if (s.pos >= s.queue.length) return null;
  // 前の版で積んだ並び・ブックマークなどに別名が残っていたら代表を出す（v1.31.0）
  if (canonId(s.queue[s.pos]) !== s.queue[s.pos]) { s.queue[s.pos] = canonId(s.queue[s.pos]); store.save(); }
  const id = s.queue[s.pos];
  const q = store.d.questions[id];
  if (!s.cur || s.cur.id !== id || !Array.isArray(s.cur.picks) || s.cur.picks.length !== q.blanks.length) {
    s.cur = {
      id,
      orders: q.blanks.map((b) => shuffle(b.choices.map((_, i) => i))),
      picks: q.blanks.map(() => null),
      graded: false,
      active: 0, // 最初から1つ目の空欄の選択肢を出す
      spent: 0, since: Date.now(), // かかった時間（画面に出ていたあいだだけ数える。v1.32.0）
    };
    store.save();
  }
  return q;
}

/* かかった時間（v1.32.0）：問題を開いてから採点するまで、画面に出ていたあいだだけ数える。
   別のアプリに切り替えた・ホームに戻ったあいだは止める（spent に足して since を消す）。 */
function curPause(c) {
  if (!c || c.graded || !c.since) return;
  c.spent = (Number(c.spent) || 0) + Math.max(0, Date.now() - c.since);
  c.since = null;
}
function curResume(c) {
  if (!c || c.graded || c.since) return;
  c.since = Date.now();
}

function viewPlay() {
  app().style.paddingBottom = '';
  const s = store.d.session;
  if (!s) { go('#/'); return; }
  const q = ensureCur(s);
  if (!q) { finishSession(); return; }
  if (typeof driveAutoOn === 'function' && driveAutoOn()) driveWarm();
  const c = s.cur;
  curResume(c);
  const multi = q.blanks.length > 1;
  const labels = q.blanks.map((b, i) => (b.label != null ? String(b.label) : String(i + 1)));
  const counter = s.endless
    ? `${(s.count || 0) + 1}問目 ・ 正解 ${s.stats.ok}`
    : `${s.pos + 1} / ${s.queue.length}`;
  if (store.d.ui.mode === 'input') { viewInput(s, q, counter); return; }
  if (c.active === undefined) c.active = null;
  // 空欄が1つの問題は、公式カードと同じく問題の下に選択肢を並べてそのまま答える
  const direct = q.blanks.length === 1;
  if (direct) c.active = null;

  /* 空欄ボタン：タップで下から選択肢パネルを開く */
  const slotBtn = (bi, labelText, extraCls = '') => {
    const b = q.blanks[bi];
    if (direct) {
      if (!c.graded) return `<span class="slot">${esc(labelText)}</span>`;
      return `<span class="slot ${c.results[bi] ? 'ok' : 'ng'}">${esc(labelText)}<b>${choiceHTML(b.choices[b.answer])}</b></span>`;
    }
    let cls = `slot tap ${extraCls}`;
    let inner = labelText ? `<span class="sl">${esc(labelText)}</span>` : '';
    if (c.graded) {
      const ok = c.results[bi];
      cls += ok ? ' ok' : ' ng';
      inner += `<b>${choiceHTML(b.choices[b.answer])}</b>`;
    } else if (c.picks[bi] != null) {
      cls += ' filled';
      inner += `<b>${choiceHTML(b.choices[c.picks[bi]])}</b>`;
    }
    if (c.active === bi) cls += ' active';
    return `<button class="${cls}" data-act="slot" data-b="${bi}" aria-label="空欄 ${esc(labels[bi])}">${inner}</button>`;
  };
  const inText = new Set();
  const textHTML = rich(q.text, (k) => {
    const bi = labels.indexOf(k);
    if (bi < 0) return `<span class="slot">${esc(k)}</span>`;
    inText.add(bi);
    return slotBtn(bi, k);
  });
  // 文中に空欄がない解答欄は、問題の下に解答欄を置く
  const rest = q.blanks.map((_, bi) => bi).filter((bi) => !inText.has(bi));
  const single = rest.length === 1 && q.blanks.length === 1;
  const restHTML = rest.length && !direct ? `<section class="answers" aria-label="解答欄">${rest.map((bi) => {
    const b = q.blanks[bi];
    const head = b.prompt ? inlineRich(b.prompt) : (single ? '答え' : `解答欄 ${esc(labels[bi])}`);
    const ph = !c.graded && c.picks[bi] == null ? '<span class="ph">タップして選ぶ</span>' : '';
    return `<div class="ans-row"><div class="ans-h">${head}</div>${slotBtn(bi, single ? '' : labels[bi], 'wide').replace('</button>', `${ph}</button>`)}</div>`;
  }).join('')}</section>` : '';

  /* 選択肢パネル */
  let sheetHTML = '';
  if (c.active != null && q.blanks[c.active]) {
    const bi = c.active;
    const b = q.blanks[bi];
    const order = c.orders[bi];
    const longest = Math.max(...b.choices.map((t) => t.length));
    const cols2 = !b.choices.some((t) => t.includes('$') || isSvg(t)) && ((b.choices.length === 4 && longest <= 6) || (b.choices.length === 2 && longest <= 12));
    const title = inText.has(bi) ? `空欄 <span class="lbl">${esc(labels[bi])}</span>` : (b.prompt ? inlineRich(b.prompt) : (single ? '答え' : `解答欄 <span class="lbl">${esc(labels[bi])}</span>`));
    const sub = inText.has(bi) && b.prompt ? `<p class="prompt">${inlineRich(b.prompt)}</p>` : '';
    const res = c.graded ? `<span class="res ${c.results[bi] ? 'ok' : 'ng'}">${c.results[bi] ? '○ 正解' : '× 不正解'}</span>` : '';
    const btns = order.map((ci, pos) => {
      let cls = 'choice';
      let mk = '';
      if (c.graded) {
        if (ci === b.answer) { cls += ' is-answer'; mk = '○'; }
        else if (ci === c.picks[bi]) { cls += ' is-wrong'; mk = '×'; }
        else cls += ' dim';
      } else if (c.picks[bi] === ci) cls += ' sel';
      return `<button class="${cls}" data-act="pick" data-b="${bi}" data-c="${ci}" ${c.graded ? 'disabled' : ''} aria-pressed="${c.picks[bi] === ci}">
        <span class="k">${KANA[pos]}</span><span class="v">${choiceHTML(b.choices[ci])}</span><span class="mk">${mk}</span></button>`;
    }).join('');
    sheetHTML = `<div class="sheet" role="dialog" aria-label="選択肢"><div class="sheet-in">
      <div class="sheet-h"><div class="sheet-t">${title}</div>${res}${c.graded ? '' : '<button class="sheet-skip" data-act="skip" aria-label="解かずにスキップ">スキップ</button>'}<button class="iconbtn" data-act="sheet-close" aria-label="閉じる">${I.close}</button></div>
      ${sub}<div class="choices ${cols2 ? 'cols2' : ''}">${btns}</div></div></div>`;
  }

  let directHTML = '';
  if (direct) {
    const b = q.blanks[0];
    const order = c.orders[0];
    const longest = Math.max(...b.choices.map((t) => t.length));
    const cols2 = !b.choices.some((t) => t.includes('$') || isSvg(t)) && ((b.choices.length === 4 && longest <= 6) || (b.choices.length === 2 && longest <= 12));
    const promptHTML = !inText.size && b.prompt ? `<p class="prompt">${inlineRich(b.prompt)}</p>` : '';
    directHTML = `<section class="blank" aria-label="選択肢">${promptHTML}<div class="choices ${cols2 ? 'cols2' : ''}">${order.map((ci, pos) => {
      let cls = 'choice';
      let mk = '';
      if (c.graded) {
        if (ci === b.answer) { cls += ' is-answer'; mk = '○'; }
        else if (ci === c.picks[0]) { cls += ' is-wrong'; mk = '×'; }
        else cls += ' dim';
      }
      return `<button class="${cls}" data-act="pick" data-b="0" data-c="${ci}" ${c.graded ? 'disabled' : ''}>
        <span class="k">${KANA[pos]}</span><span class="v">${choiceHTML(b.choices[ci])}</span><span class="mk">${mk}</span></button>`;
    }).join('')}</div></section>`;
  }

  let resultHTML = '';
  if (c.graded) {
    const okN = c.results.filter(Boolean).length;
    const all = okN === c.results.length;
    resultHTML = `<div class="result ${all ? 'ok' : 'ng'}" id="result">
        <span class="big">${all ? '○' : '×'}</span>
        <div><b>${all ? '正解' : '不正解'}${multi ? `（${okN}/${c.results.length}）` : `（答え：${KANA[c.orders[0].indexOf(q.blanks[0].answer)] || ''}）`}</b><span>${esc(c.note || '')}${multi ? `${c.note ? '<br>' : ''}空欄をタップすると選択肢を確認できます` : ''}</span></div>
      </div>
      ${all && c.after ? unsureBtnHTML(c) : ''}
      ${judgeHTML(q, false, c.orders[0])}
      <section class="explain" aria-label="解説">
        <h2>解説 ${bmLineBtn(q.id)}</h2>
        ${explainHTML(q, c.orders[0])}
      </section>`;
  }

  const allPicked = c.picks.every((p) => p !== null);
  let action = '';
  if (c.graded) {
    const isLast = !s.endless && s.pos + 1 >= s.queue.length;
    action = `<button class="btn primary" data-act="next">${isLast ? '結果を見る' : '次の問題'}${I.next}</button>`;
  } else if (multi) {
    action = `${skipBtnHTML(false)}<button class="btn primary" data-act="grade" ${allPicked ? '' : 'disabled'}>${allPicked ? '採点する' : `あと${c.picks.filter((p) => p === null).length}か所 選んでください`}</button>`;
  } else {
    action = skipBtnHTML(true);
  }

  app().innerHTML = `${topbar(s.title, counter, starBtn(q.id))}
    ${modeSwitchHTML()}
    <div class="meta">
      <span class="tag">${esc(q.subject)}</span>
      ${q.unit ? `<span>${esc(q.unit)}</span>` : ''}
      <span>${esc(srcLabel(q))}</span>
      ${isWeak(q.id) ? '<span class="tag weak">苦手</span>' : ''}
    </div>
    ${dupHTML(q)}
    ${revisionHTML(q)}
    ${s.mode === 'order' && Array.isArray(s.missing) && s.missing.length && !s.count ? `<p class="lead warn order-miss">${esc(missingText(s.missing))}</p>` : ''}
    ${!direct && !c.graded && c.active == null && !c.picks.some((p) => p !== null) ? '<p class="tap-hint">空欄をタップすると選択肢が出ます</p>' : ''}
    <article class="qtext">${textHTML}${figuresHTML(q.figures)}</article>
    ${typeof calcLinkHTML === 'function' ? calcLinkHTML(q) : ''}
    ${restHTML}
    ${directHTML}
    ${resultHTML}
    ${sheetHTML || `<div class="actionbar"><div class="inner">${prevBtnHTML(s)}${action}</div></div>`}`;
  typeset(app());

  // パネルの高さぶん下に余白を取り、選んでいる空欄が隠れないようにする
  const sheet = $('.sheet');
  app().style.paddingBottom = sheet ? `${sheet.offsetHeight + 24}px` : '';
  if (sheet) setTimeout(() => keepActiveVisible(false), 0);
  const rerender = () => { const y = window.scrollY; viewPlay(); window.scrollTo(0, y); keepActiveVisible(); };
  app().querySelectorAll('[data-act="slot"]').forEach((el) => el.addEventListener('click', () => {
    const bi = +el.dataset.b;
    c.active = c.active === bi ? null : bi;
    store.save(); rerender();
  }));
  $('[data-act="sheet-close"]')?.addEventListener('click', () => { c.active = null; store.save(); rerender(); });
  app().querySelectorAll('[data-act="pick"]').forEach((el) => el.addEventListener('click', () => {
    const bi = +el.dataset.b; const ci = +el.dataset.c;
    if (c.graded) return;
    c.picks[bi] = ci;
    if (!multi) { c.active = null; store.save(); grade(q); return; }
    // 次の未回答の空欄へ（なければ閉じる）
    const n = q.blanks.length;
    let nx = null;
    for (let k = 1; k <= n; k++) { const j = (bi + k) % n; if (c.picks[j] == null) { nx = j; break; } }
    c.active = nx;
    store.save(); rerender();
  }));
  $('[data-act="grade"]')?.addEventListener('click', () => { c.active = null; grade(q); });
  app().querySelectorAll('[data-act="skip"]').forEach((el) => el.addEventListener('click', () => { c.active = null; skipQuestion(q); }));
  $('[data-act="unsure"]')?.addEventListener('click', () => { toggleUnsure(q); rerender(); });
  $('[data-act="next"]')?.addEventListener('click', nextQuestion);
}
/* スキップ（v1.33.0）：答えを選ばずに次の問題へ進む。解かずにかおりに解説を頼みたいとき用。
   正誤（progress）・回答履歴（history）・この演習の正解数には入れず、store.d.skips に別に残す。
   この演習の log には skip: true で入り、「かおりに送る」のまとめに「スキップ（解説希望）」として出る。
   前へで戻れば、ふつうに解き直せる（そのときはあとから解いたほうがまとめに出る）。 */
function skipBtnHTML(wide) {
  return `<button class="btn skip ${wide ? 'wide' : ''}" data-act="skip" aria-label="解かずにスキップ">スキップ${wide ? '<small>解かずにかおりに聞く</small>' : ''}</button>`;
}
function skipQuestion(q) {
  const s = store.d.session;
  const c = s && s.cur;
  if (!c || c.graded) return;
  curPause(c);
  const sec = Math.round((Number(c.spent) || 0) / 1000);
  const at = Date.now();
  const via = s.via && typeof s.via[q.id] === 'string' && s.via[q.id] !== q.no && sameNo(q, s.via[q.id]) ? s.via[q.id] : '';
  if (!Array.isArray(store.d.skips)) store.d.skips = [];
  store.d.skips.push({ id: q.id, ...(q.no ? { no: q.no } : {}), qh: questionHash(q), at, ...(sec > 0 ? { sec } : {}), ...(via ? { via } : {}), mode: s.mode, subject: q.subject, device: deviceId() });
  if (!Array.isArray(s.log)) s.log = [];
  s.log.push({ id: q.id, at, skip: true });
  toast('スキップしました。終わったら「かおりに送る」で解説を頼めます');
  nextQuestion();
}
/* 自信なし（△）：正解したが勘・迷ったとき、採点のあとに付ける（v1.29.0）。
   記録（history）は ok: true のまま unsure: true を足す。連続正解は 0 に戻り、苦手克服に入る（詰まりメモの「△で 0 に戻す」と同じ）。
   もう一度押すと外れて、採点したときの状態に戻る。 */
function unsureBtnHTML(c) {
  const on = !!c.unsure;
  return `<button class="btn block unsure ${on ? 'on' : ''}" data-act="unsure" aria-pressed="${on}">`
    + `<span class="umk">△</span>${on ? '自信なし で記録しました（もう一度押すと取り消し）' : '自信なし（勘・迷った）なら △ を付ける'}</button>`;
}
function toggleUnsure(q) {
  const s = store.d.session;
  const c = s && s.cur;
  if (!c || !c.graded || !c.results || !c.results.every(Boolean) || !c.after) return;
  const on = !c.unsure;
  c.unsure = on;
  const p = store.d.progress[q.id];
  if (p) {
    if (on) {
      p.unsure = true; p.streak = 0;
      c.note = p.weak && c.after.weak ? '自信なし（△）で記録しました。苦手克服に入ったままです' : '自信なし（△）で記録しました。苦手克服に入れました';
      p.weak = true;
    } else {
      p.unsure = false; p.streak = c.after.streak; p.weak = c.after.weak; c.note = c.after.note;
    }
  }
  const h = Array.isArray(store.d.history) ? [...store.d.history].reverse().find((x) => x.id === q.id && x.at === c.at) : null;
  if (h) {
    if (on) h.unsure = true; else delete h.unsure;
    if (typeof driveUnsendFrom === 'function') { driveUnsendFrom(h.at); driveSoon(); } // 送ったあとに付けた △ も、もう一度送る（v1.37.0）
  }
  store.save();
}
function keepActiveVisible(smooth = true) {
  const sheet = $('.sheet');
  const c = store.d.session && store.d.session.cur;
  if (!sheet || !c || c.active == null) return;
  const slot = app().querySelector(`[data-act="slot"][data-b="${c.active}"]`);
  if (!slot) return;
  const r = slot.getBoundingClientRect();
  const limit = window.innerHeight - sheet.offsetHeight - 16;
  const behavior = smooth ? 'smooth' : 'auto';
  if (r.bottom > limit) window.scrollBy({ top: r.bottom - limit + 8, behavior });
  else if (r.top < 70) window.scrollBy({ top: r.top - 90, behavior });
}

/* ---------- 選択肢の表示ラベル ----------
   演習では選択肢をシャッフルし、画面の並び順にア・イ・ウ…を振る（order[pos] = 元の選択肢番号）。
   答え・解説・○✕一覧も、その画面の並びとラベルで出す。
   回答履歴（picks）は元の選択肢番号のまま記録する（並びに左右されない）。 */
const CHOICE_TOKEN_RE = /^\s*(?:[①-⑩]|[(（]\s*[0-9０-９]{1,2}\s*[)）])\s*$/;
// 選択肢そのものが「③」「(2)」のような記号（図の番号など）なら、解説の番号は選択肢の文字そのままで合う
function choicesAreTokens(b) { return b.choices.every((t) => CHOICE_TOKEN_RE.test(String(t))); }
// 解説の中で元の選択肢番号がどう書かれているか：'paren'＝(1)〜(5)、'circled'＝①〜⑤、'none'＝置き換えない
function choiceRefStyle(q) {
  if (!q || !Array.isArray(q.blanks) || q.blanks.length !== 1) return 'none';
  const b = q.blanks[0];
  if (b.refs === 'none' || b.refs === 'paren' || b.refs === 'circled') return b.refs;
  if (choicesAreTokens(b)) return 'none';
  return /^工担/.test(String(q.subject || '')) ? 'circled' : 'paren';
}
// 元の選択肢番号（0 始まり）の書き方。回答の書き出し（marks）でも使う
function origMark(subject, i) {
  return /^工担/.test(String(subject || '')) ? (CIRCLED[i] || `(${i + 1})`) : `(${i + 1})`;
}
const toHalfDigit = (d) => String.fromCharCode(d.charCodeAt(0) >= 0xff10 ? d.charCodeAt(0) - 0xfee0 : d.charCodeAt(0));
// 解説の文の中の元の番号（「(4) が誤り」「①が正しい」「(1)〜(3)」）を画面のラベル（ア・イ・ウ…）に置き換える。
// $…$（数式）の中は触らない。範囲は画面の並び順に「ア・ウ・エ」と並べる。
function relabelRefs(text, q, order) {
  const style = choiceRefStyle(q);
  if (!text || style === 'none' || !Array.isArray(order)) return text;
  const n = q.blanks[0].choices.length;
  const posOf = (k) => (Number.isInteger(k) && k >= 1 && k <= n ? order.indexOf(k - 1) : -1);
  const mk = (pos) => `\uE000${KANA[pos] || String(pos + 1)}\uE001`; // 目印で囲み、表示のときに太字にする
  const lab = (k) => { const pos = posOf(k); return pos >= 0 ? mk(pos) : null; };
  const range = (a, b) => {
    if (posOf(a) < 0 || posOf(b) < 0 || b <= a) return null;
    const ps = [];
    for (let k = a; k <= b; k++) ps.push(posOf(k));
    return ps.sort((x, y) => x - y).map(mk).join('・');
  };
  const re = style === 'circled'
    ? /([①-⑩])(?:\s*[〜～~]\s*([①-⑩]))?/g
    : /[(（]\s*([1-9１-９])\s*[)）](?:\s*[〜～~]\s*[(（]\s*([1-9１-９])\s*[)）])?/g;
  const num = (t) => (style === 'circled' ? t.charCodeAt(0) - 0x2460 + 1 : Number(toHalfDigit(t)));
  const swap = (seg) => seg.replace(re, (m, a, b) => {
    if (b != null) return range(num(a), num(b)) || m;
    return lab(num(a)) || m;
  });
  // 数式（$…$ と $$…$$）を除いた部分だけ置き換える。
  // 別の問題（ほかの回・前問など）を指す文の番号は、その問題の元の番号なので置き換えない（v1.29.0）
  const own = sessionKeys(`${q.source || ''} ${q.no || ''}`);
  return mathSentences(text).map((parts) => {
    if (refersOther(parts.filter((x) => !x.math).map((x) => x.t).join(''), own)) return parts.map((x) => x.t).join('');
    return parts.map((x) => (x.math ? x.t : swap(x.t))).join('');
  }).join('')
    .replace(/\uE001\uE000/g, '\uE001・\uE000'); // 「②③」のように並んだ番号は「イ・ウ」
}
// 文（。か改行まで）ごとに分ける。数式の中では区切らない。[[{ t, math }, …], …]
function mathSentences(text) {
  const out = [];
  let cur = [];
  String(text).split(/(\$\$[\s\S]*?\$\$|\$[^$]*\$)/).forEach((seg, i) => {
    if (!seg) return;
    if (i % 2) { cur.push({ t: seg, math: true }); return; }
    seg.split(/(?<=[。\n])/).forEach((piece) => {
      cur.push({ t: piece, math: false });
      if (/[。\n]$/.test(piece)) { out.push(cur); cur = []; }
    });
  });
  if (cur.length) out.push(cur);
  return out;
}
// 試験の回の印（R4上・R7下・H27 など）を拾う。R・H は「上期・下期・年度・問」が続くときだけ（抵抗 R2 などと見分けるため）
function sessionKeys(text) {
  const keys = [];
  const t = String(text || '').replace(/[０-９]/g, toHalfDigit);
  t.replace(/(令和|平成)\s*(\d{1,2})\s*年度?\s*(上|下)?/g, (m, era, n, h) => { keys.push({ e: era === '令和' ? 'R' : 'H', n: +n, h: h || '' }); return m; });
  t.replace(/(?<![A-Za-z_])([RH])\s*(\d{1,2})\s*(?:(上|下)期?|年度?|(?=\s*問))/g, (m, e, n, h) => { keys.push({ e, n: +n, h: h || '' }); return m; });
  return keys;
}
// 文が別の問題を指しているか：自分と違う回が書いてある、または「前問」「類題」など
function refersOther(sentence, own) {
  if (/前問|次問|別の問題|他の問題|ほかの問題|類題/.test(sentence)) return true;
  return sessionKeys(sentence).some((k) => !own.some((o) => o.e === k.e && o.n === k.n && (!o.h || !k.h || o.h === k.h)));
}
// relabelRefs の目印を太字に（rich() のあとに使う）
function crefHTML(html) { return html.replace(/\uE000([^\uE001]*)\uE001/g, '<b class="cref">$1</b>'); }
function explainHTML(q, order) {
  return `${q.explanation ? crefHTML(rich(relabelRefs(q.explanation, q, order))) : '<p>解説はありません。</p>'}
        ${figuresHTML(q.explanationFigures)}`;
}

/* ---------- 選択肢の○✕一覧 ----------
   「正しいもの／誤っているものは」型（選択肢が文章）のとき、全部の文に○✕を付けて並べる。
   blank.truth（各選択肢が正しい文か）があればそれを、なければ問題文から判断する。
   blank.fixes[i] があれば、✕の文の下に「正しくは」を出す。 */
function judgeOf(q) {
  if (!q || q.blanks.length !== 1) return null;
  const b = q.blanks[0];
  if (b.choices.some(isSvg)) return null;
  let truth = Array.isArray(b.truth) && b.truth.length === b.choices.length ? b.truth.map(Boolean) : null;
  if (!truth) {
    const avg = b.choices.reduce((n, t) => n + String(t).length, 0) / b.choices.length;
    if (avg < 12) return null;
    if (/誤っている(もの|のは)/.test(q.text)) truth = b.choices.map((_, i) => i !== b.answer);
    else if (/正しい(もの|のは)/.test(q.text)) truth = b.choices.map((_, i) => i === b.answer);
    else return null;
  }
  return b.choices.map((t, i) => ({ text: t, ok: truth[i], fix: Array.isArray(b.fixes) ? b.fixes[i] : null, answer: i === b.answer }));
}
// order（画面の並び）があれば、その順に並べてア・イ・ウ…を振る。なければ元の順に①②③…
function judgeHTML(q, hidden, order) {
  const list = judgeOf(q);
  if (!list) return '';
  const useOrder = Array.isArray(order) && order.length === list.length;
  const rows = useOrder ? order.map((ci, pos) => ({ ...list[ci], mark: KANA[pos] || String(pos + 1) }))
    : list.map((it, i) => ({ ...it, mark: CIRCLED[i] || String(i + 1) }));
  return `<section class="judge" data-judge ${hidden ? 'hidden' : ''} aria-label="選択肢の正誤">
    <h2>選択肢の○✕</h2>
    <ol>${rows.map((it) => `<li class="${it.ok ? 'ok' : 'ng'}${it.answer ? ' ans' : ''}">
      <span class="jm">${it.ok ? '○' : '✕'}</span>
      <div class="jt"><span class="jn">${it.mark}</span>${choiceHTML(it.text)}
        ${!it.ok && it.fix ? `<p class="jf"><b>正しくは</b>${choiceHTML(it.fix)}</p>` : ''}</div></li>`).join('')}</ol>
  </section>`;
}

/* ---------- インプット（暗記）モード ----------
   赤シートのように空欄を隠し、タップでその空欄の答えを表示／もう一度タップで隠す。
   正誤は記録しない。問題・答え・解説を1画面にまとめる。 */
function modeSwitchHTML() {
  const m = store.d.ui.mode === 'input' ? 'input' : 'output';
  return `<div class="modesw" role="group" aria-label="モード切り替え">
    <button data-act="mode" data-v="output" aria-pressed="${m === 'output'}">アウトプット<small>解いて採点</small></button>
    <button data-act="mode" data-v="input" aria-pressed="${m === 'input'}">インプット<small>隠して暗記</small></button>
  </div>`;
}
function maskHTML(bi, label, ans, shown) {
  return `<button class="mask ${shown ? 'shown' : ''}" data-act="reveal" data-b="${bi}" aria-pressed="${shown}" aria-label="空欄 ${esc(label)} の答え">`
    + `<span class="ml">${esc(label)}</span><span class="ma">${choiceHTML(ans)}</span></button>`;
}
function viewInput(s, q, counter) {
  const c = s.cur;
  const labels = q.blanks.map((b, i) => (b.label != null ? String(b.label) : String(i + 1)));
  if (!Array.isArray(c.shown) || c.shown.length !== q.blanks.length) c.shown = q.blanks.map(() => false);
  const ansOf = (bi) => q.blanks[bi].choices[q.blanks[bi].answer];
  const inText = new Set();
  const textHTML = rich(q.text, (k) => {
    const bi = labels.indexOf(k);
    if (bi < 0) return `<span class="slot">${esc(k)}</span>`;
    inText.add(bi);
    return maskHTML(bi, k, ansOf(bi), c.shown[bi]);
  });
  // 文中に空欄がない解答欄は、問題の下に答えの欄を置く
  const rest = q.blanks.map((b, bi) => bi).filter((bi) => !inText.has(bi));
  const single = rest.length === 1 && q.blanks.length === 1;
  const restHTML = rest.length ? `<section class="answers" aria-label="答え">${rest.map((bi) => {
    const b = q.blanks[bi];
    const head = b.prompt ? inlineRich(b.prompt) : (single ? '答え' : `解答欄 ${esc(labels[bi])}`);
    return `<div class="ans-row"><div class="ans-h">${head}</div>${maskHTML(bi, single ? '答え' : labels[bi], ansOf(bi), c.shown[bi])}</div>`;
  }).join('')}</section>` : '';
  const multi = q.blanks.length > 1;
  const allShown = c.shown.every(Boolean);
  const isLast = !s.endless && s.pos + 1 >= s.queue.length;
  app().innerHTML = `${topbar(s.title, counter, starBtn(q.id))}
    ${modeSwitchHTML()}
    <div class="meta">
      <span class="tag">${esc(q.subject)}</span>
      ${q.unit ? `<span>${esc(q.unit)}</span>` : ''}
      <span>${esc(srcLabel(q))}</span>
      ${isWeak(q.id) ? '<span class="tag weak">苦手</span>' : ''}
    </div>
    ${dupHTML(q)}
    ${revisionHTML(q)}
    <article class="qtext input">${textHTML}${figuresHTML(q.figures)}</article>
    ${typeof calcLinkHTML === 'function' ? calcLinkHTML(q) : ''}
    ${restHTML}
    ${judgeHTML(q, !c.shown[0], c.orders && c.orders[0])}
    <section class="explain" aria-label="解説">
      <h2>解説 ${bmLineBtn(q.id)}</h2>
      ${explainHTML(q, c.orders && c.orders[0])}
    </section>
    <div class="actionbar"><div class="inner">
      ${prevBtnHTML(s)}
      ${multi ? `<button class="btn" data-act="reveal-all">${allShown ? 'すべて隠す' : 'すべて表示'}</button>` : ''}
      <button class="btn primary" data-act="next">${isLast ? '終わる' : '次へ'}${I.next}</button>
    </div></div>`;
  typeset(app());
  const sync = () => {
    app().querySelectorAll('[data-act="reveal"]').forEach((el) => {
      const on = !!c.shown[+el.dataset.b];
      el.classList.toggle('shown', on);
      el.setAttribute('aria-pressed', String(on));
    });
    const jg = $('[data-judge]');
    if (jg) jg.hidden = !c.shown[0];
    const all = $('[data-act="reveal-all"]');
    if (all) all.textContent = c.shown.every(Boolean) ? 'すべて隠す' : 'すべて表示';
    store.save();
  };
  app().querySelectorAll('[data-act="reveal"]').forEach((el) => el.addEventListener('click', () => {
    const bi = +el.dataset.b;
    c.shown[bi] = !c.shown[bi];
    sync();
  }));
  $('[data-act="reveal-all"]')?.addEventListener('click', () => {
    const v = !c.shown.every(Boolean);
    c.shown = c.shown.map(() => v);
    sync();
  });
  $('[data-act="next"]').addEventListener('click', nextQuestion);
}
function prevBtnHTML(s) {
  return `<button class="btn prev" data-act="prev" ${s.pos > 0 ? '' : 'disabled'} aria-label="前の問題">${I.back}前へ</button>`;
}
function bmLineBtn(id) {
  const on = isBm(id);
  return `<button class="iconbtn star bmline ${on ? 'on' : ''}" data-act="bm" data-id="${esc(id)}" aria-pressed="${on}">${I.star}<span class="lab">${on ? 'ブックマーク済み' : 'ブックマーク'}</span></button>`;
}

// 問題の指紋：本文・空欄・選択肢・正解から作る短い印（FNV-1a 32bit）。同じ id で中身が変わったら別の値になる
function questionHash(q) {
  const src = JSON.stringify([q.text || '', (q.blanks || []).map((b) => [b.label || '', b.prompt || '', b.choices || [], b.answer])]);
  let h = 0x811c9dc5;
  for (let i = 0; i < src.length; i++) { h ^= src.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
function grade(q) {
  const s = store.d.session;
  const c = s.cur;
  if (c.graded || c.picks.some((p) => p === null)) return;
  curPause(c);
  const sec = Math.round((Number(c.spent) || 0) / 1000);
  c.results = q.blanks.map((b, i) => c.picks[i] === b.answer);
  const ok = c.results.every(Boolean);
  const p = store.d.progress[q.id] || { n: 0, ok: 0, streak: 0, weak: false };
  p.n += 1;
  if (ok) {
    p.ok += 1;
    p.streak += 1;
    if (p.weak && p.streak >= CLEAR_STREAK) { p.weak = false; c.note = `${CLEAR_STREAK}回連続正解！ 苦手克服から外れました`; }
    else if (p.weak) c.note = `あと${CLEAR_STREAK - p.streak}回連続で正解すると苦手克服から外れます`;
    else c.note = p.n > 1 ? `通算 ${p.ok}/${p.n} 回正解` : '';
  } else {
    p.streak = 0;
    c.note = p.weak ? '苦手克服に入ったままです' : '苦手克服に追加しました';
    p.weak = true;
  }
  p.last = ok ? 'ok' : 'ng';
  p.at = Date.now();
  p.unsure = false; // △ は採点のあとに付ける。新しく答えたら外す
  store.d.progress[q.id] = p;
  c.at = p.at; c.unsure = false;
  c.after = { streak: p.streak, weak: p.weak, note: c.note || '' }; // △ を取り消したときに戻す状態
  // 回答履歴：順序と選んだ選択肢まで残す（前は正解→今は誤答、の抽出用）
  if (!Array.isArray(store.d.history)) store.d.history = [];
  // no（過去問の番号）と qh（問題の指紋）も残す。パックが入れ替わっても、どの問題を解いた記録か後で確かめられるように
  // orders は画面に出した選択肢の並び（空欄ごとに、画面のア・イ・ウ…の位置に来た元の選択肢番号、0 始まり。v1.30.0）
  // sec はかかった時間（秒、v1.32.0）。via は出題リストに別名の番号で書かれていたときのその番号（v1.32.0）
  const via = s.via && typeof s.via[q.id] === 'string' && s.via[q.id] !== q.no && sameNo(q, s.via[q.id]) ? s.via[q.id] : '';
  store.d.history.push({ id: q.id, ...(q.no ? { no: q.no } : {}), qh: questionHash(q), at: p.at, ok, picks: c.picks.slice(), results: c.results.slice(), ...(validOrders(c.orders, q) ? { orders: c.orders.map((o) => o.slice()) } : {}), ...(sec > 0 ? { sec } : {}), ...(via ? { via } : {}), mode: s.mode, subject: q.subject, device: deviceId() });
  // この演習で解いた分（「かおりに送る」のまとめに使う）
  if (!Array.isArray(s.log)) s.log = [];
  s.log.push({ id: q.id, at: p.at });
  s.stats.n += 1;
  if (ok) s.stats.ok += 1;
  c.graded = true;
  store.save();
  if (typeof driveSoon === 'function') driveSoon(); // ログインが生きていれば、1 問ごとに送る（v1.37.1）
  const y = window.scrollY;
  viewPlay();
  window.scrollTo(0, y);
  const r = document.getElementById('result');
  if (r) {
    const rect = r.getBoundingClientRect();
    if (rect.top > window.innerHeight * 0.55) window.scrollTo({ top: window.scrollY + rect.top - 90, behavior: 'smooth' });
  }
}

function prevQuestion() {
  const s = store.d.session;
  if (!s || s.pos <= 0) return;
  s.pos -= 1;
  s.count = Math.max(0, (s.count || 0) - 1);
  s.cur = null;
  store.save();
  viewPlay();
  window.scrollTo(0, 0);
}

function nextQuestion() {
  const s = store.d.session;
  s.count = (s.count || 0) + 1;
  s.pos += 1;
  s.cur = null;
  if (s.pos >= s.queue.length) {
    if (s.endless) {
      const last = s.queue[s.queue.length - 1];
      s.queue = randomQueue(s.subject, last, s.kind || 'all');
      s.pos = 0;
      if (!s.queue.length) { finishSession(); return; }
    } else { finishSession(); return; }
  }
  store.save();
  viewPlay();
  window.scrollTo(0, 0);
}

function finishSession() {
  const s = store.d.session;
  if (s) {
    store.d.lastSession = { mode: s.mode, subject: s.subject, kind: s.kind || 'all', title: s.title, queue: s.queue, stats: s.stats,
      startedAt: s.startedAt, endedAt: Date.now(), log: Array.isArray(s.log) ? s.log : [], added: Array.isArray(s.added) ? s.added : [] };
    store.d.session = null;
    store.save();
  }
  // 解き終わるたびに自動で Drive に送る（v1.37.0）。押した流れの中で呼ぶ（ログイン画面が要るとき、あとからだと止められる）
  if (typeof driveAuto === 'function') driveAuto({ ask: true });
  if (keepState === 'no') askPersist();
  go('#/done');
}

function viewDone() {
  const l = store.d.lastSession;
  if (!l) { go('#/'); return; }
  const weakN = weakQ().length;
  const canSend = !!kaoriText(l);
  const skipN = [...sessionTries(l).values()].filter((g) => g[g.length - 1].skip).length;
  app().innerHTML = `${topbar('おつかれさまでした')}
    <div class="done">
      <p>${esc(l.title)} の演習が終わりました</p>
      ${l.stats.n ? `<div class="ring">${l.stats.ok} / ${l.stats.n}</div>
      <p>正答率 ${pct(l.stats.ok, l.stats.n)}%</p>` : (skipN ? '' : '<p>最後の問題まで確認しました</p>')}
      ${skipN ? `<p>スキップ ${skipN}問（正答率には入れていません）</p>` : ''}
      <div class="btns">
        ${canSend ? `<button class="btn primary" data-act="kaori">${I.list}${kaoriUrl() ? 'かおりに送る（コピーして開く）' : 'かおりに送る（結果をコピー）'}</button>` : ''}
        <button class="btn ${canSend ? '' : 'primary'}" data-act="again">${I.resume}同じ問題をもう一度</button>
        ${weakN ? `<a class="btn" href="#/weak">${I.target}苦手克服へ（${weakN}問）</a>` : ''}
        <a class="btn" href="#/">トップへ戻る</a>
      </div>
      ${typeof driveAutoSlot === 'function' ? driveAutoSlot('done') : ''}
      ${canSend ? `<p class="lead small">番号・選んだ答え・正誤・△・スキップ・かかった時間をまとめてコピーします。${kaoriUrl() ? 'そのあと開くかおりのチャットに貼ってください。' : 'かおりのチャットに貼ってください。'}</p><div id="kaori-out"></div>` : ''}
    </div>`;
  $('[data-act="kaori"]')?.addEventListener('click', () => copyKaori(l, $('#kaori-out')));
  $('[data-act="again"]').addEventListener('click', () => {
    const ids = l.queue.map(canonId).filter((id) => store.d.questions[id] && !isHiddenQ(store.d.questions[id]));
    startSession(l.mode, l.mode === 'random' ? shuffle(ids) : ids, 0, l.subject, l.kind || 'all');
  });
}

/* 「かおりに送る」（v1.32.0）
   解き終わった結果を、かおり（解説する役の Claude）のチャットに貼る文にまとめてコピーする。外へは何も送らない。
   中身：問題の番号と回・正誤（○・△・×）・かかった時間・選んだ答えと正解（元の過去問の選択肢番号）。
   出題リストに別名の番号で書かれていた問題は、その番号を先に出して代表の番号を添える。 */
function fmtSec(sec) {
  sec = Math.round(Number(sec) || 0);
  if (sec <= 0) return '';
  const h = Math.floor(sec / 3600); const m = Math.floor((sec % 3600) / 60); const r = sec % 60;
  if (h) return `${h}時間${m}分`;
  return m ? `${m}分${String(r).padStart(2, '0')}秒` : `${r}秒`;
}
function kaoriChoice(b, i, subject) {
  if (!Number.isInteger(i) || !b || !Array.isArray(b.choices)) return '—';
  const raw = b.choices[i];
  let t = isSvg(raw) ? '（図）' : String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
  if (t.length > 40) t = `${t.slice(0, 40)}…`;
  return `${origMark(subject, i)}${t ? ` ${t}` : ''}`;
}
function kaoriName(h, q) {
  const src = dupTable().src || {};
  const no = (q && q.no) || h.no || '';
  const label = q ? srcLabel(q) : (no ? `${no}${src[no] ? `（${src[no]}）` : ''}` : h.id);
  const named = !no && q && label !== q.id ? `${q.id}（${label}）` : label;
  if (h.via && h.via !== no && h.via !== h.id && (!q || sameNo(q, h.via))) return `${h.via}${src[h.via] ? `（${src[h.via]}）` : ''}　※${named} と同じ問題`;
  return named;
}
const kaoriMark = (h) => (h.skip ? 'スキップ' : h.ok ? (h.unsure ? '△' : '○') : '×');
// 演習の log を、解いた記録（history）とスキップの記録（skips）に引き当て、問題ごと（初めて出た順）にまとめる。
// 前へで解き直した分も同じ問題にまとめる。最後の記録がその問題の結果（v1.33.0 でスキップも入る）
function sessionTries(sess) {
  const groups = new Map();
  if (!sess || !Array.isArray(sess.log) || !sess.log.length) return groups;
  const hist = Array.isArray(store.d.history) ? store.d.history : [];
  const byKey = new Map(hist.map((h) => [`${h.id}|${h.at}`, h]));
  const skips = Array.isArray(store.d.skips) ? store.d.skips : [];
  const skKey = new Map(skips.map((h) => [`${h.id}|${h.at}`, h]));
  sess.log.forEach((l) => {
    let h;
    if (l.skip) {
      const r = skKey.get(`${l.id}|${l.at}`) || skKey.get(`${canonId(l.id)}|${l.at}`);
      h = Object.assign({ id: canonId(l.id), at: l.at }, r || {}, { skip: true });
    } else h = byKey.get(`${l.id}|${l.at}`) || byKey.get(`${canonId(l.id)}|${l.at}`);
    if (!h) return;
    if (!groups.has(h.id)) groups.set(h.id, []);
    groups.get(h.id).push(h);
  });
  return groups;
}
// sess：今の演習（store.d.session）か、終わった演習（store.d.lastSession）。解いた問題もスキップも無ければ ''
function kaoriText(sess, { partial = false } = {}) {
  const groups = sessionTries(sess);
  if (!groups.size) return '';
  const firstAt = Math.min(...[...groups.values()].map((g) => g[0].at));
  const added = new Set(Array.isArray(sess.added) ? sess.added : []);
  let ok = 0; let unsure = 0; let skipped = 0; let total = 0;
  const lines = [];
  [...groups.values()].forEach((g, k) => {
    const h = g[g.length - 1]; // 最後に解いたもの（スキップを含む）
    const q = store.d.questions[h.id];
    if (h.skip) skipped += 1;
    else if (h.ok) { ok += 1; if (h.unsure) unsure += 1; }
    if (!h.skip && Number.isFinite(h.sec)) total += h.sec;
    const t = h.skip ? '' : fmtSec(h.sec);
    const mark = h.skip ? 'スキップ（解説希望）' : kaoriMark(h);
    const retry = g.length > 1 ? `　（${g.map((x, i) => `${i + 1}回目 ${kaoriMark(x)}`).join(' → ')}）` : '';
    lines.push(`${k + 1}. ${kaoriName(h, q)}${q && q.revision ? '［改正あり］' : ''}${added.has(h.id) ? '［類題で追加］' : ''}　${mark}${t ? `　${t}` : ''}${retry}`);
    if (h.skip || !q || !Array.isArray(q.blanks)) return;
    const picks = Array.isArray(h.picks) ? h.picks : [];
    if (q.blanks.length === 1) {
      const b = q.blanks[0];
      if (!h.ok) lines.push(`   選んだ ${kaoriChoice(b, picks[0], q.subject)}`, `   正解　 ${kaoriChoice(b, b.answer, q.subject)}`);
      else if (h.unsure) lines.push(`   選んだ ${kaoriChoice(b, picks[0], q.subject)}`);
      return;
    }
    if (h.ok && !h.unsure) return;
    q.blanks.forEach((b, bi) => {
      const lab = b.label != null ? String(b.label) : String(bi + 1);
      const right = picks[bi] === b.answer;
      if (right) lines.push(`   (${lab}) ○ ${kaoriChoice(b, picks[bi], q.subject)}`);
      else lines.push(`   (${lab}) × 選んだ ${kaoriChoice(b, picks[bi], q.subject)} ／ 正解 ${kaoriChoice(b, b.answer, q.subject)}`);
    });
  });
  const n = groups.size - skipped; // 答えた問題の数（スキップは正答率に入れない）
  const solved = new Set(groups.keys());
  const left = (Array.isArray(sess.queue) ? sess.queue : []).map(canonId).filter((id, i, a) => !solved.has(id) && a.indexOf(id) === i && store.d.questions[id]);
  const nameOf = (id) => { const q = store.d.questions[id]; const v = sess.via && sess.via[id]; return v || (q && q.no) || id; };
  const d = new Date(Number(sess.startedAt) || firstAt);
  const when = `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  const wrong = n - ok;
  const score = n ? `${n}問中 ${ok}問正解${unsure ? `（うち△ ${unsure}）` : ''}${wrong ? `・× ${wrong}` : ''}` : '';
  const sk = skipped ? `スキップ ${skipped}問` : '';
  const want = [wrong ? '×' : '', unsure ? '△' : '', skipped ? 'スキップ' : ''].filter(Boolean);
  return [
    `【電験ドリルの結果】${sess.title || '演習'}　${when}${partial ? '（途中まで）' : ''}`,
    `${[score, sk].filter(Boolean).join('・')}${total ? `　合計 ${fmtSec(total)}` : ''}`,
    `○正解　△正解だけど自信なし　×不正解${skipped ? '　スキップ＝解かずに飛ばした' : ''}。選択肢の番号は元の過去問の番号（画面のア・イ…ではない）`,
    '',
    ...lines,
    ...(left.length ? ['', `まだ解いていない：${left.map(nameOf).join(' ')}`] : []),
    '',
    want.length ? `${want.join(' と ')} の問題の解説をお願い。` : '全部 ○ でした。解説や次の問題をお願い。',
    ...(skipped ? ['スキップした問題は解いていないので、解き方から教えてね。'] : []),
  ].join('\n');
}
/* コピーしたら、かおりのチャットも開く（v1.38.0）
   開き先（claude.ai のアドレス）は、この端末の localStorage に置く。バックアップ・書き出し・共有用ファイルには入れない（store.d に入れない）。
   v1.40.0 から、Drive の「端末の控え」（共有しない、自分だけのファイル）にだけ入れて、「Drive から全部戻す」で一緒に戻す。
   - コピーが終わってから開く。コピーできなかったときは開かない（中身がないまま画面だけ移らないように）
   - Drive に送っている途中なら、送り終わるまで少し待つ（最長 kaoriWait）。間に合わない分は、アプリに戻ったときに driveAuto が送り直す
   - 自動で開けなくてもいいように、開くボタンも出す。このアプリの画面は残る（別の画面で開く） */
const KAORI_URL_KEY = 'denken3-drill:kaori-url';
let kaoriWait = 3000; // 押してから約 5 秒たつとブラウザが開かせてくれないので、それより短く
let kaoriBusy = false;
// 貼られた文から claude.ai のアドレスを取り出す。それ以外のサイトは受けつけない
function cleanKaoriUrl(text) {
  const m = String(text || '').normalize('NFKC').match(/https:\/\/[^\s"'<>「」（）]+/i);
  if (!m) return '';
  let u; try { u = new URL(m[0]); } catch (e) { return ''; }
  if (u.protocol !== 'https:' || u.hostname !== 'claude.ai' || u.port || u.username || u.password) return '';
  if (u.pathname.length < 2 || /^\/(share|public|login|logout)(\/|$)/.test(u.pathname)) return ''; // 共有用の写しのページでは話せない
  return `https://claude.ai${u.pathname}${u.search}`.slice(0, 500);
}
function kaoriUrl() { try { return cleanKaoriUrl(localStorage.getItem(KAORI_URL_KEY)); } catch (e) { return ''; } }
function setKaoriUrl(url) {
  try { if (url) localStorage.setItem(KAORI_URL_KEY, url); else localStorage.removeItem(KAORI_URL_KEY); return true; } catch (e) { return false; }
}
function openKaori(url) {
  const a = document.createElement('a');
  a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
  document.body.appendChild(a); a.click(); a.remove();
}
const kaoriLinkHTML = (url, label = 'かおりのチャットを開く') => `<a class="btn block" data-act="kaori-open" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
// Drive に送っている途中なら、終わるまで待つ（最長 ms）
async function kaoriDriveSettle(ms) {
  if (typeof driveAuto !== 'function' || !driveAutoOn() || !driveSignedIn() || navigator.onLine === false) return;
  const left = () => drive.busy || driveUnsent() || driveKaoriLag();
  if (!left()) return;
  if (!drive.busy) driveAuto(); // 解いてすぐで、まだ送り始めていない分（ログイン画面は出さない）
  const end = Date.now() + ms;
  while (left() && !drive.autoErr && Date.now() < end) await new Promise((r) => { setTimeout(r, 100); });
}
// 文をコピーし、開き先を決めてあれば開く。outEl は結果を出す場所
async function copyAndOpen(text, outEl) {
  if (kaoriBusy) return;
  kaoriBusy = true;
  try {
    const url = kaoriUrl();
    try {
      if (!navigator.clipboard) throw new Error('no clipboard');
      await navigator.clipboard.writeText(text);
    } catch (e) {
      // コピーできない端末では、文を出して選んでおく（長押しでコピー）。画面は移らない
      if (outEl) {
        outEl.innerHTML = `<textarea class="ordertext kaori-text" rows="10" readonly aria-label="かおりに送る文">${esc(text)}</textarea>${url ? kaoriLinkHTML(url) : ''}`;
        const ta = outEl.querySelector('textarea'); ta.focus(); ta.select();
        toast('自動でコピーできませんでした。出てきた文を長押ししてコピーしてね', 5000);
      } else window.prompt('この文をコピーしてかおりに貼ってね', text);
      return;
    }
    if (!url) {
      toast('コピーしました。かおりのチャットに貼ってね');
      if (outEl) outEl.innerHTML = `<details class="more kaori-set"><summary>次から、押したらかおりのチャットも開くようにする</summary>${kaoriSetHTML()}</details>`;
      return;
    }
    if (outEl) outEl.innerHTML = '<p class="lead small" role="status">コピーしました。かおりのチャットを開きます…</p>';
    await kaoriDriveSettle(kaoriWait);
    if (outEl) outEl.innerHTML = `<p class="lead small" role="status">コピーしてあります。開いたら、入力欄を長押しして貼ってね。開かなかったときは下のボタンで。</p>${kaoriLinkHTML(url)}`;
    toast('コピーしました。かおりのチャットに貼ってね');
    if (document.visibilityState !== 'hidden') openKaori(url); // 待つあいだに自分で移っていたら、何もしない
  } finally { kaoriBusy = false; }
}
async function copyKaori(sess, outEl, opts) {
  const text = kaoriText(sess, opts);
  if (!text) { toast('まだ解いた問題がありません'); return; }
  await copyAndOpen(text, outEl);
}
// 開き先を決める欄（結果の下と、設定に出す）
function kaoriSetHTML() {
  const url = kaoriUrl();
  return `<div data-slot="kaori-set">
      <p>${url ? '「かおりに送る」と「Claude に聞く文をコピー」を押すと、コピーしたあとにこのチャットが開きます。' : 'かおりのチャットのアドレス（https://claude.ai/ で始まるもの）を貼って保存すると、「かおりに送る」と「Claude に聞く文をコピー」を押したときに、コピーしたあとそのチャットが開きます。'}</p>
      <input class="ordertext kaori-url" type="url" inputmode="url" data-act="kaori-url" value="${esc(url)}" placeholder="https://claude.ai/…" autocomplete="off" spellcheck="false" aria-label="かおりのチャットのアドレス">
      <div class="row">
        <button class="btn" data-act="kaori-save">保存</button>
        ${url ? `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener noreferrer">開いて確かめる</a><button class="btn" data-act="kaori-off">開かないようにする</button>` : ''}
      </div>
      <p class="fine left">アドレスは、この端末と、共有しない自分だけの控え（Drive）に置きます。入れるのは端末ごとに 1 回で、スマホを替えたときは「Drive から全部戻す」で一緒に戻ります。</p>
    </div>`;
}
document.addEventListener('click', (e) => {
  const el = e.target.closest && e.target.closest('[data-act="kaori-save"], [data-act="kaori-off"]');
  if (!el) return;
  const box = el.closest('[data-slot="kaori-set"]');
  if (el.dataset.act === 'kaori-save') {
    const url = cleanKaoriUrl(box.querySelector('[data-act="kaori-url"]').value);
    if (!url) { toast('https://claude.ai/ で始まる、チャットのアドレスを貼ってください（共有リンクは使えません）', 5000); return; }
    if (!setKaoriUrl(url)) { toast('この端末に保存できませんでした', 5000); return; }
    toast('保存しました。次から、コピーしたあとに開きます');
  } else { setKaoriUrl(''); toast('コピーだけにしました'); }
  if (typeof driveKeepSoon === 'function') driveKeepSoon();
  box.outerHTML = kaoriSetHTML();
});

/* =========================================================
   公式カード
   表：状況・条件 → 4択 → 裏：公式名・式・各文字の意味と単位・適用条件
   一覧から選んで順に解く／学習済み（1回でも解いた）カードをシャッフルで出し続ける。
   演習の記録とは別に、カードごとの正誤（回数・直近）だけを記録する。
   ========================================================= */
function allCards(subject = 'all') {
  return Object.values(store.d.cards)
    .filter((c) => subject === 'all' || c.subject === subject)
    .sort(compareQ);
}
const cprog = (id) => store.d.cprog[id] || null;
const isLearned = (id) => !!(cprog(id) && cprog(id).n > 0);
function cardCounts(subject = 'all') {
  const list = allCards(subject);
  return { total: list.length, learned: list.filter((c) => isLearned(c.id)).length };
}
function cardStatus(id) {
  const p = cprog(id);
  if (!p || !p.n) return ['new', '未学習'];
  return p.last === 'ok' ? ['ok', `○ ${p.ok}/${p.n}`] : ['ng', `× ${p.ok}/${p.n}`];
}
function currentCardSubject(list) {
  const s = store.d.ui.cardSubject || 'all';
  return s !== 'all' && !list.some((c) => c.subject === s) ? 'all' : s;
}
function learnedQueue(subject, avoidFirst) {
  const q = shuffle(allCards(subject).filter((c) => isLearned(c.id)).map((c) => c.id));
  if (q.length > 1 && q[0] === avoidFirst) [q[0], q[1]] = [q[1], q[0]];
  return q;
}

function startCards(mode, ids, pos = 0, subject = 'all') {
  if (!ids.length) { toast('出せるカードがありません'); return; }
  store.d.csession = { mode, subject, queue: ids, pos, count: 0, cur: null, stats: { n: 0, ok: 0 } };
  store.save();
  go('#/cplay');
}

function viewCards() {
  const all = allCards();
  const sub = currentCardSubject(all);
  const list = allCards(sub);
  const k = cardCounts(sub);
  const s = store.d.csession;
  const chips = (() => {
    const subs = subjectsPresent(all);
    const items = [['all', 'すべて', all.length]].concat(subs.map((x) => [x, x, all.filter((c) => c.subject === x).length]));
    return `<div class="chips" role="group" aria-label="科目で絞り込み">${items.map(([v, label, n]) =>
      `<button class="chip" data-act="csubject" data-v="${esc(v)}" aria-pressed="${v === sub}">${esc(label)}<small>${n}</small></button>`).join('')}</div>`;
  })();
  let rows = '';
  let g = null;
  for (const c of list) {
    const head = `${c.subject} ・ ${c.unit || 'その他'}`;
    if (head !== g) { if (g) rows += '</ul>'; rows += `<h2 class="group-h">${esc(head)}</h2><ul class="qlist">`; g = head; }
    const [cls, label] = cardStatus(c.id);
    rows += `<li><button class="qrow" data-act="copen" data-id="${esc(c.id)}">
      <span class="cst ${cls}">${esc(label)}</span>
      <span class="body"><span class="src">${esc(c.name || '')}${c.denken ? '<span class="dk">電験</span>' : ''}</span>
      <span class="snip">${esc(c.front)}</span></span></button></li>`;
  }
  if (g) rows += '</ul>';
  let resume = '';
  if (s && s.queue && s.queue.length && (s.mode === 'shuffle' || s.pos < s.queue.length)) {
    resume = `<button class="btn block" data-act="cresume">${I.resume}続きから（${s.mode === 'shuffle' ? 'シャッフル' : `${s.pos + 1}/${s.queue.length}`}）</button><div style="height:8px"></div>`;
  }
  app().innerHTML = `${topbar('公式カード', `学習済み ${k.learned} / ${k.total}枚`)}
    ${all.length ? `${chips}
      ${resume}
      <button class="btn primary block" data-act="cshuffle" ${k.learned ? '' : 'disabled'}>${I.shuffle}${k.learned ? `シャッフル（学習済み ${k.learned}枚）` : 'シャッフル（学習済みのカードがありません）'}</button>
      <div style="height:12px"></div>
      ${rows}` : `<div class="empty">${I.book}<p>公式カードがありません。<br>設定から公式カードのファイル（cards_*.json）を取り込んでください。</p></div>`}`;
  typeset(app());
  $('[data-act="cresume"]')?.addEventListener('click', () => go('#/cplay'));
  $('[data-act="cshuffle"]')?.addEventListener('click', () => startCards('shuffle', learnedQueue(sub), 0, sub));
  app().querySelectorAll('[data-act="copen"]').forEach((el) => el.addEventListener('click', () => {
    const ids = list.map((c) => c.id);
    startCards('list', ids, Math.max(0, ids.indexOf(el.dataset.id)), sub);
  }));
}

const mbox = (n) => `<span class="mno">${esc(n)}</span>`;
function cardBackHTML(c) {
  const vars = (c.vars || []).filter((v) => v && v[0]);
  const m = (s) => (/\$/.test(s) ? inlineRich(s) : esc(s));
  if (c.method || c.hint || c.ref) {
    const methods = (c.method || []).map((x) => `<div class="cmethod">${mbox(x.n)}${inlineRich(x.name)}</div>`).join('');
    const hint = c.hint ? inlineRich(c.hint).replace(/\[\[(\d)\]\]/g, (_, n) => mbox(n)) : '';
    return `<section class="cback" aria-label="カードの裏">
      <div class="cname">${c.num != null ? `No.${esc(c.num)}` : m(c.name || '')}${c.advanced ? '<span class="dk">やや高度</span>' : ''}</div>
      <div class="cformula ${(c.formula || '').length > 70 ? 'long' : ''}">${inlineRich(c.formula || '')}</div>
      ${methods ? `<div class="cmethods"><b>手法</b>${methods}</div>` : ''}
      ${hint ? `<div class="ccond"><b>ワンポイント</b>${hint}</div>` : ''}
      ${c.ref ? `<p class="cref"><b>${esc(c.ref)}</b>${c.refItem ? `<span>${inlineRich(c.refItem)}</span>` : ''}</p>` : ''}
    </section>`;
  }
  return `<section class="cback" aria-label="カードの裏">
    <div class="cname">${m(c.name || '')}${c.denken ? '<span class="dk">電験で使う</span>' : ''}</div>
    <div class="cformula">${inlineRich(c.formula || '')}</div>
    ${vars.length ? `<table class="cvars"><tbody>${vars.map(([sym, mean, unit]) =>
      `<tr><th>$${esc(sym)}$</th><td>${m(mean || '')}</td><td class="u">${unit ? `[${esc(unit)}]` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
    ${c.conditions ? `<div class="ccond"><b>適用条件</b>${inlineRich(c.conditions)}</div>` : ''}
    ${c.note ? `<p class="cnote">${inlineRich(c.note)}</p>` : ''}
  </section>`;
}

function viewCardPlay() {
  const s = store.d.csession;
  if (!s) { go('#/cards'); return; }
  const shuffleMode = s.mode === 'shuffle';
  let guard = 0;
  while (s.pos < s.queue.length && !store.d.cards[s.queue[s.pos]] && guard++ < 10000) s.pos++;
  if (s.pos >= s.queue.length) {
    if (shuffleMode) {
      s.queue = learnedQueue(s.subject, s.queue[s.queue.length - 1]); s.pos = 0;
      if (!s.queue.length) { finishCards(); return; }
    } else { finishCards(); return; }
  }
  const id = s.queue[s.pos];
  const c = store.d.cards[id];
  if (!s.cur || s.cur.id !== id) {
    s.cur = { id, order: shuffle(c.choices.map((_, i) => i)), pick: null };
    store.save();
  }
  const cur = s.cur;
  const done = cur.pick != null;
  const isLast = !shuffleMode && s.pos + 1 >= s.queue.length;
  const btns = cur.order.map((ci, pos) => {
    let cls = 'choice';
    let mk = '';
    if (done) {
      if (ci === c.answer) { cls += ' is-answer'; mk = '○'; }
      else if (ci === cur.pick) { cls += ' is-wrong'; mk = '×'; }
      else cls += ' dim';
    }
    return `<button class="${cls}" data-act="cpick" data-c="${ci}" ${done ? 'disabled' : ''}>
      <span class="k">${KANA[pos]}</span><span class="v ${c.choices[ci].length > 70 ? 'long' : ''}">${choiceHTML(c.choices[ci])}</span><span class="mk">${mk}</span></button>`;
  }).join('');
  const ok = done && cur.pick === c.answer;
  const counter = shuffleMode ? `${(s.count || 0) + 1}枚目 ・ 正解 ${s.stats.ok}` : `${s.pos + 1} / ${s.queue.length}`;
  const [stc, stl] = cardStatus(id);
  app().innerHTML = `${topbar(shuffleMode ? '公式カード（シャッフル）' : '公式カード', counter, '', '#/cards')}
    <div class="meta"><span class="tag">${esc(c.subject)}</span>${c.unit ? `<span>${esc(c.unit)}</span>` : ''}<span class="cst ${stc}">${esc(stl)}</span></div>
    <article class="qtext cfront">${rich(c.front)}</article>
    <section class="blank" aria-label="選択肢"><div class="choices">${btns}</div></section>
    ${done ? `<div class="result ${ok ? 'ok' : 'ng'}" id="result"><span class="big">${ok ? '○' : '×'}</span>
      <div><b>${ok ? '正解' : '不正解'}</b></div></div>
      ${cardBackHTML(c)}` : ''}
    <div class="actionbar"><div class="inner">${done
      ? `<button class="btn primary" data-act="cnext">${isLast ? '終わる' : '次へ'}${I.next}</button>`
      : '<span class="grow"></span>'}</div></div>`;
  typeset(app());
  app().querySelectorAll('[data-act="cpick"]').forEach((el) => el.addEventListener('click', () => {
    if (cur.pick != null) return;
    cur.pick = +el.dataset.c;
    const right = cur.pick === c.answer;
    s.stats.n += 1;
    if (right) s.stats.ok += 1;
    const p = store.d.cprog[id] || {};
    p.n = (p.n || 0) + 1;
    p.ok = (p.ok || 0) + (right ? 1 : 0);
    p.last = right ? 'ok' : 'ng';
    p.at = Date.now();
    store.d.cprog[id] = { n: p.n, ok: p.ok, last: p.last, at: p.at };
    store.save();
    const y = window.scrollY;
    viewCardPlay();
    window.scrollTo(0, y);
    const r = document.getElementById('result');
    if (r) { const rect = r.getBoundingClientRect(); if (rect.top > window.innerHeight * 0.5) window.scrollTo({ top: window.scrollY + rect.top - 90, behavior: 'smooth' }); }
  }));
  $('[data-act="cnext"]')?.addEventListener('click', () => {
    s.pos += 1; s.count = (s.count || 0) + 1; s.cur = null; store.save();
    if (!shuffleMode && s.pos >= s.queue.length) { finishCards(); return; }
    viewCardPlay(); window.scrollTo(0, 0);
  });
}

function finishCards() {
  const s = store.d.csession;
  if (s) { store.d.clast = { mode: s.mode, stats: s.stats, n: s.queue.length }; store.d.csession = null; store.save(); }
  go('#/cdone');
}
function viewCardDone() {
  const l = store.d.clast;
  if (!l) { go('#/cards'); return; }
  app().innerHTML = `${topbar('おつかれさまでした', '', '', '#/cards')}
    <div class="done">
      <p>公式カードが終わりました</p>
      <div class="ring">${l.stats.ok} / ${l.stats.n}</div>
      <p>正答率 ${pct(l.stats.ok, l.stats.n)}%</p>
      <div class="btns">
        <a class="btn primary" href="#/cards">${I.book}公式カードへ戻る</a>
        <a class="btn" href="#/">トップへ戻る</a>
      </div>
    </div>`;
}

function validateCard(c, i) {
  const where = `${i + 1}枚目${c && c.id ? `（${c.id}）` : ''}`;
  if (!c || typeof c !== 'object' || !c.id) return `${where}: id がありません`;
  if (!c.front) return `${where}: front（表）がありません`;
  if (!Array.isArray(c.choices) || c.choices.length < 2) return `${where}: 選択肢が足りません`;
  if (!Number.isInteger(c.answer) || c.answer < 0 || c.answer >= c.choices.length) return `${where}: 正解番号が正しくありません`;
  return null;
}
async function importCards(list, v) {
  const r = applyCards(list, v);
  store.touch('cards');
  if (!(await store.flush())) return;
  importReport([['公式カード', '枚', r]]);
  viewSettings();
}
function applyCards(list, v = 0) {
  const r = newCounts();
  list.forEach((c, i) => {
    const err = validateCard(c, i);
    if (err) { r.errors.push(err); return; }
    const clean = {
      id: String(c.id), subject: String(c.subject || 'その他'), unit: c.unit ? String(c.unit) : '',
      order: Number.isFinite(c.order) ? c.order : undefined, front: String(c.front),
      choices: c.choices.map(String), answer: c.answer, name: c.name ? String(c.name) : '',
      formula: c.formula ? String(c.formula) : String(c.choices[c.answer]),
      vars: Array.isArray(c.vars) ? c.vars.filter(Array.isArray).map((v) => v.slice(0, 3).map((x) => String(x ?? ''))) : [],
      conditions: c.conditions ? String(c.conditions) : '', note: c.note ? String(c.note) : '', denken: c.denken === true,
    };
    // 積分練習カードなど：手法・ワンポイント・本の参照
    if (Number.isFinite(c.num)) clean.num = c.num;
    if (Array.isArray(c.method)) clean.method = c.method.filter((m) => m && m.n != null).map((m) => ({ n: String(m.n), name: String(m.name || '') }));
    if (c.hint) clean.hint = String(c.hint);
    if (c.ref) clean.ref = String(c.ref);
    if (c.refItem) clean.refItem = String(c.refItem);
    if (c.advanced === true) clean.advanced = true;
    r[putItem(store.d.cards, clean, v)] += 1;
  });
  return r;
}
// 取り込み結果をまとめて知らせる。parts = [[名前, 単位, {added, updated, same, old, errors, bm}], …]
function importLine([name, u, r]) {
  return `${name}：新規 ${r.added}${u} ／ 更新 ${r.updated}${u}${r.same ? ` ／ 変わりなし ${r.same}${u}` : ''}${r.old ? ` ／ 古い版なので入れなかった ${r.old}${u}` : ''}${r.bm ? ` ／ ブックマーク ${r.bm}${u}` : ''}${r.errors.length ? ` ／ エラー ${r.errors.length}件` : ''}`;
}
function importReport(parts) {
  parts = parts.filter((p) => p[2]);
  const lines = parts.map(importLine);
  const errors = parts.flatMap((p) => p[2].errors);
  const old = parts.some((p) => p[2].old);
  if (old) lines.push('端末の問題のほうが新しいので、そのまま残しました');
  if (errors.length) alert(`取り込みました\n${lines.join('\n')}\n\n${errors.slice(0, 8).join('\n')}${errors.length > 8 ? '\n…' : ''}`);
  else toast(lines.join(' ／ '), old ? 8000 : undefined);
}

/* ---------- settings ---------- */
function viewSettings() {
  const qs = allQ();
  const kotanN = Object.values(store.d.questions).filter(isKotan).length;
  const bySub = subjectsPresent(qs).map((s) => `<dt>${esc(s)}</dt><dd>${qs.filter((q) => q.subject === s).length}問</dd>`).join('');
  const drv = typeof driveSettingsHTML === 'function';
  const share = canShareFiles();
  const nHist = Array.isArray(store.d.history) ? store.d.history.length : 0;
  const importHTML = `<section class="section" id="import">
      <h2>問題を取り込む</h2>
      <p>Claude が作った問題ファイル（.json）を選んでください。同じ問題は新しい版のときだけ入れかわり、古いファイルを選んでも新しい問題は消えません。学習記録はそのまま残ります。</p>
      <label class="btn primary block">${I.upload}ファイルを選ぶ<input type="file" accept=".json,application/json,text/plain" class="visually-hidden" data-act="import-file"></label>
      ${drv ? driveSettingsHTML() : ''}
      <details>
        <summary>テキストを貼り付けて取り込む</summary>
        <textarea data-act="import-text" placeholder='{"format":"denken3-drill/v1","questions":[...]} または公式カード（cards-v1）・計算問題（calc-v1）'></textarea>
        <div style="height:8px"></div>
        <button class="btn block" data-act="import-paste">貼り付けた内容を取り込む</button>
      </details>
    </section>`;
  // ふだん使う「解き終わったら」を上に。問題がまだないときだけ「取り込む」を先にする（v1.27.0）
  app().innerHTML = `${topbar('設定・問題の取り込み')}
    ${qs.length ? '' : importHTML}
    ${sinceSectionHTML()}

    ${typeof driveSyncHTML === 'function' ? driveSyncHTML() : ''}

    ${qs.length ? importHTML : ''}

    <section class="section" id="backup">
      <h2>バックアップ</h2>
      <p>問題・学習記録・ブックマークは、この端末のブラウザの中に保存されています。<span data-slot="usage">使用量を調べています…</span></p>
      <p class="keep" data-slot="persist">${persistHTML()}</p>
      <p>ブラウザのデータを消すとすべて失われるので、ときどきバックアップを保存しておいてください。${lastBackupText()}</p>
      ${drv ? `<button class="btn primary block" data-drive="backup">${I.upload}Drive にバックアップ</button>${driveStatusHTML('backup')}`
    : share ? `<button class="btn primary block" data-act="share">${I.upload}共有して保存（Google Drive など）</button>`
      : `<button class="btn primary block" data-act="export">${I.download}バックアップを書き出す</button>`}
      <details class="more" id="backup-more">
        <summary>ほかの保存のしかた・読み込む</summary>
        <div class="row">
          ${drv && share ? `<button class="btn" data-act="share">${I.upload}共有して保存</button>` : ''}
          ${drv || share ? `<button class="btn" data-act="export">${I.download}書き出す</button>` : ''}
          <label class="btn">${I.upload}読み込む<input type="file" accept=".json,application/json" class="visually-hidden" data-act="restore"></label>
        </div>
        <p class="fine left">読み込むと、今のデータをバックアップの中身で置き換えます。ファイル選択で「Google Drive」（iPhone は「ファイル」→ Google Drive）から選べます。Drive にあるバックアップは、上の「問題を取り込む」の「Drive を見る」からも戻せます。</p>
        <h3>回答履歴だけ（全期間、${nHist} 件）</h3>
        <p>問題文・選択肢文は含みません。問題データと照らし合わせて確かめる用です。</p>
        <div class="row">
          ${drv ? `<button class="btn" data-drive="history">${I.upload}Drive に保存</button>` : ''}
          ${share ? `<button class="btn" data-act="share-history">${I.upload}共有して保存</button>` : ''}
          <button class="btn" data-act="export-history">${I.download}書き出す</button>
        </div>
        ${drv ? `<p class="fine left">Drive では「denken3-history-latest.json」に毎回上書きします。${store.d.ui.lastHistoryDrive ? `最後に保存：${shortStamp(store.d.ui.lastHistoryDrive)}` : ''}</p>` : ''}
      </details>
    </section>

    <details class="section fold" id="kaori-link">
      <summary><h2>かおりのチャットを開く（${kaoriUrl() ? '登録済み' : 'まだ'}）</h2></summary>
      ${kaoriSetHTML()}
    </details>

    <section class="section">
      <h2>収録状況</h2>
      ${qs.length ? `<dl class="kv">${bySub}<dt>合計</dt><dd>${qs.length}問</dd></dl>` : '<p>まだ問題がありません。</p>'}
      ${kotanN ? `<label class="check"><input type="checkbox" data-act="show-kotan"${store.d.ui.showKotan ? ' checked' : ''}> 工担 2デジ（${kotanN}問）を表示する</label>
      <p class="hint">外しているあいだは、一覧・検索・ランダム・苦手克服・ホームの数に出ません。問題と学習記録は消えていません。</p>` : ''}
      <p>公式カード：収録 ${Object.keys(store.d.cards).length}枚（学習済み ${cardCounts().learned}枚）</p>
    </section>

    <section class="section">
      <h2>リセット</h2>
      <p>「学習記録だけ消す」は問題と公式カードを残したまま、正誤・苦手克服・続きから・カードの正誤・計算練習の記録を消します。</p>
      <div class="row">
        <button class="btn danger" data-act="reset-progress">学習記録だけ消す</button>
        <button class="btn danger" data-act="reset-all">すべて消す</button>
      </div>
    </section>
    <section class="section">
      <h2>アプリの更新</h2>
      <p>新しい版が出ても画面が変わらないときに押してください。アプリのファイルを取り直して読み込み直します。問題・学習記録は消えません。</p>
      <button class="btn block" data-act="force-update">アプリを最新にする</button>
    </section>
    <p class="fine">電験三種 短答ドリル v${APP_VERSION}</p>`;

  $('[data-act="force-update"]').addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    e.currentTarget.textContent = '更新しています…';
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if (window.caches) {
        const keys = await caches.keys();
        await Promise.all(keys.filter((k) => k.startsWith('denken3-drill-')).map((k) => caches.delete(k)));
      }
    } catch (err) { /* noop */ }
    location.replace(`${location.pathname}?v=${Date.now()}#/`);
  });
  $('[data-act="import-file"]').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (f) importText(await f.text());
  });
  $('[data-act="import-paste"]').addEventListener('click', () => importText($('[data-act="import-text"]').value));
  $('[data-act="show-kotan"]')?.addEventListener('change', (e) => {
    store.d.ui.showKotan = e.target.checked; store.save();
    toast(e.target.checked ? '工担 2デジを表示します' : '工担 2デジを隠しました（問題と記録は残っています）');
    viewSettings();
  });
  $('[data-act="export"]').addEventListener('click', () => exportBackup(false));
  $('[data-act="share"]')?.addEventListener('click', () => exportBackup(true));
  $('[data-act="export-today"]').addEventListener('click', () => exportToday(false));
  $('[data-act="share-today"]')?.addEventListener('click', () => exportToday(true));
  $('[data-act="drive-today"]')?.addEventListener('click', () => {
    if (typeof driveRun === 'function') driveRun('今日の解答を Drive に保存しています…', driveSaveToday, 'since');
  });
  bindSince();
  $('[data-act="export-history"]').addEventListener('click', () => exportHistory(false));
  $('[data-act="share-history"]')?.addEventListener('click', () => exportHistory(true));
  showUsage();
  if (typeof driveBindSettings === 'function') driveBindSettings();
  if (typeof driveBindSync === 'function') driveBindSync();
  if (typeof driveBindBackup === 'function') driveBindBackup();
  $('[data-act="restore"]').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (f) restoreBackup(await f.text());
  });
  $('[data-act="reset-progress"]').addEventListener('click', () => {
    if (!confirm('学習記録（正誤・苦手克服・続きから）を消します。ブックマークと問題は残ります。よろしいですか？')) return;
    store.d.progress = {}; store.d.history = []; store.d.session = null; store.d.lastSession = null;
    store.d.ui.historyClearedAt = Date.now(); // 同期で前の解答が戻ってこないように
    store.d.cprog = {}; store.d.csession = null; store.d.clast = null;
    if (store.d.calc) store.d.calc = { templates: store.d.calc.templates };
    store.save(); toast('学習記録を消しました'); viewSettings();
  });
  $('[data-act="reset-all"]').addEventListener('click', () => {
    if (!confirm('問題・学習記録・ブックマークをすべて消します。元に戻せません。よろしいですか？')) return;
    { const dev = store.d.ui.deviceId; store.d = normalize(null); store.d.ui.historyClearedAt = Date.now(); if (dev) store.d.ui.deviceId = dev; }
    store.readFailed = false; // 読めなくなった保存データも、ここで作り直せる
    setKaoriUrl('');
    store.touch('all'); store.flush(); toast('すべてのデータを消しました'); viewSettings();
  });
}

function validateQuestion(q, i) {
  const where = `${i + 1}件目${q && q.id ? `（${q.id}）` : ''}`;
  if (!q || typeof q !== 'object') return `${where}: 形式が正しくありません`;
  if (!q.id || typeof q.id !== 'string') return `${where}: id がありません`;
  if (!q.subject) return `${where}: subject（科目）がありません`;
  if (!q.text) return `${where}: text（問題文）がありません`;
  if (!Array.isArray(q.blanks) || !q.blanks.length) return `${where}: blanks（解答欄）がありません`;
  for (const [bi, b] of q.blanks.entries()) {
    if (!Array.isArray(b.choices) || b.choices.length < 2) return `${where}: 解答欄${bi + 1}の選択肢が足りません`;
    if (!Number.isInteger(b.answer) || b.answer < 0 || b.answer >= b.choices.length) return `${where}: 解答欄${bi + 1}の正解番号が正しくありません`;
  }
  return null;
}

/* ---------- 古い版で上書きしない（v1.36.0） ----------
   問題・計算練習・公式カードの 1 件ずつに、入れたファイルが作られた時刻（createdAt）を版の印 pv（ミリ秒）として残す。
   取り込むときは、端末にあるものと 1 件ずつ比べる：
   - まだ無い → 入れる（新規）。中身が同じ → そのまま（変わりなし）
   - ファイルの版が端末の版と同じか新しい → 入れかえる（更新）。端末の版より古い → 入れない
   v1.35.0 までに入れた問題には印が無い。その問題の番号の「いま配っている版」（PACK_FLOOR）より古いファイルでは上書きしない。
   作った時刻の無いファイルは、印や PACK_FLOOR のある問題を上書きしない。 */
const PACK_FLOOR = [
  [/^(h2[5-9]|h30|r[12])-/, '2026-12-25T02:10:00Z'], // 理論 T001〜T144
  [/^(r3|r[4-8][fs])-|^c-/, '2026-12-25T23:44:11Z'], // 理論 T145〜T324・計算練習オリジナル
  [/^denryoku-[hr]\d/, '2026-12-14T00:35:14Z'],
  [/^kikai-[hr]\d/, '2026-12-25T01:39:50Z'],
  [/^houki-[hr]\d/, '2026-12-25T02:41:57Z'],
  [/^(riron|denryoku|kikai|houki)-\d|^gal-|^card-/, '2026-11-21T00:00:00Z'], // ドリル・公式カード
  [/^kt-/, '2026-12-07T00:00:00Z'],
].map(([re, t]) => [re, Date.parse(t)]);
function floorOf(id) { const f = PACK_FLOOR.find(([re]) => re.test(id)); return f ? f[1] : 0; }
const verOf = (x) => (x ? Number(x.pv) || floorOf(String(x.id)) : 0);
// ファイルの版。時刻が無い・読めないなら 0。先の日付になっているファイルは今の時刻とみなす
function packVer(data) {
  const t = data && !Array.isArray(data) ? Date.parse(data.createdAt) : NaN;
  if (!Number.isFinite(t) || t <= 0) return 0;
  return t > Date.now() + 86400000 ? Date.now() : t;
}
// 中身が同じか（版の印と、項目の並び順は見ない）
function sameItem(a, b) {
  const norm = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.keys(v).filter((n) => n !== 'pv').sort().reduce((o, n) => { o[n] = v[n]; return o; }, {}) : v));
  return norm(a) === norm(b);
}
// 1 件を入れる。'added' | 'updated' | 'same' | 'old'（古いので入れなかった）
function putItem(map, clean, v) {
  delete clean.pv;
  const cur = Object.prototype.hasOwnProperty.call(map, clean.id) ? map[clean.id] : null;
  if (cur && sameItem(cur, clean)) { if (v > (Number(cur.pv) || 0)) cur.pv = v; return 'same'; }
  if (cur && v < verOf(cur)) return 'old';
  if (v) clean.pv = v;
  map[clean.id] = clean;
  return cur ? 'updated' : 'added';
}
const newCounts = () => ({ added: 0, updated: 0, same: 0, old: 0, errors: [] });
// バックアップを読み込むとき：端末にあるほうが新しい問題・バックアップに無い問題は残す
function keepNewer(map, now) {
  let kept = 0;
  Object.entries(now || {}).forEach(([id, cur]) => {
    const b = map[id];
    if (b && (Number(b.pv) || 0) >= (Number(cur.pv) || 0)) return;
    if (!b || !sameItem(b, cur)) kept += 1;
    map[id] = cur;
  });
  return kept;
}

async function importText(text) {
  let data;
  try { data = JSON.parse(String(text).trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); }
  catch (e) { toast('ファイルを読み取れませんでした（JSON形式ではありません）'); return; }
  if (data && data.format === 'denken3-drill/cards-v1') {
    if (!Array.isArray(data.cards) || !data.cards.length) { toast('カードが見つかりませんでした'); return; }
    await importCards(data.cards, packVer(data)); return;
  }
  if (data && data.format === 'denken3-drill/calc-v1' && typeof calcImport === 'function') {
    if (!Array.isArray(data.templates) || !data.templates.length) { toast('計算問題が見つかりませんでした'); return; }
    await calcImport(data.templates, packVer(data)); return;
  }
  if (data && data.format === 'denken3-drill/pack-v1') { await importPack(data); return; }
  if (data && data.format === 'denken3-drill/backup-v1') { toast('これはバックアップファイルです。「バックアップ → 読み込む」から読み込んでください'); return; }
  if (data && (data.format === 'denken3-drill/history-v1' || data.format === 'denken3-drill/sync-v1')) { toast('これは回答履歴ファイルです。アプリには取り込めません'); return; }
  const list = Array.isArray(data) ? data : data && data.questions;
  if (!Array.isArray(list) || !list.length) { toast('問題が見つかりませんでした'); return; }
  const r = applyQuestions(list, packVer(data));
  store.touch('questions');
  if (!(await store.flush())) return;
  importReport([['問題', '問', r]]);
  viewSettings();
}

// まとめパック：問題・計算練習・公式カードを 1 ファイルで取り込む
async function importPack(data, file) {
  const r = await putPack(data, file);
  if (!r) return false;
  importReport(r.parts);
  viewSettings();
  return true;
}
// 取り込みの中身だけ（知らせ・画面の描き直しはしない）。file は Drive のファイル（id・modifiedTime）。入らなければ null
async function putPack(data, file) {
  const v = packVer(data);
  const q = Array.isArray(data.questions) && data.questions.length ? applyQuestions(data.questions, v) : null;
  const t = Array.isArray(data.templates) && data.templates.length && typeof calcApply === 'function' ? calcApply(data.templates, v) : null;
  const c = Array.isArray(data.cards) && data.cards.length ? applyCards(data.cards, v) : null;
  if (!q && !t && !c) { toast('パックの中身が空でした'); return null; }
  if (q) store.touch('questions');
  if (t) store.touch('calcTemplates');
  if (c) store.touch('cards');
  if (!(await store.flush())) return null;
  const parts = [['問題', '問', q], ['計算練習', '問', t], ['公式カード', '枚', c]];
  const ui = store.d.ui;
  ui.lastPack = { title: data.title || '', createdAt: data.createdAt || '', at: Date.now(), old: parts.reduce((n, p) => n + (p[2] ? p[2].old : 0), 0) };
  if (file && file.id) {
    // Drive の一覧に「取り込み済み」を出すための控え。中の問題をいくつか覚えておき、端末から消えていたら「まだ」に戻す
    const pick = (kind, list, map) => {
      const ids = (Array.isArray(list) ? list : []).map((x) => x && String(x.id)).filter((id) => map[id]);
      return [...new Set([ids[0], ids[ids.length >> 1], ids[ids.length - 1]])].filter(Boolean).map((id) => [kind, id]);
    };
    const s = [...pick('q', data.questions, store.d.questions), ...pick('t', data.templates, typeof calcData === 'function' ? calcData().templates : {}), ...pick('c', data.cards, store.d.cards)];
    ui.packs = Object.assign({}, ui.packs, { [file.id]: { v, mod: file.modifiedTime || '', at: Date.now(), s } });
  }
  store.save();
  return { parts, v };
}

function applyQuestions(list, v = 0) {
  const r = newCounts(); r.bm = 0;
  list.forEach((q, i) => {
    const err = validateQuestion(q, i);
    if (err) { r.errors.push(err); return; }
    const clean = {
      id: q.id, subject: String(q.subject), unit: q.unit ? String(q.unit) : '', source: q.source ? String(q.source) : '',
      no: normNo(q.no),
      kind: q.kind === 'past' || q.kind === 'drill' ? q.kind : undefined,
      order: Number.isFinite(q.order) ? q.order : undefined, text: String(q.text),
      blanks: q.blanks.map((b) => ({
        label: b.label != null ? String(b.label) : undefined,
        prompt: b.prompt ? String(b.prompt) : undefined,
        choices: b.choices.map(String), answer: b.answer,
        truth: Array.isArray(b.truth) && b.truth.length === b.choices.length ? b.truth.map(Boolean) : undefined,
        fixes: Array.isArray(b.fixes) && b.fixes.length === b.choices.length ? b.fixes.map((f) => (f ? String(f) : null)) : undefined,
      })),
      explanation: q.explanation ? String(q.explanation) : '',
      figures: normFigures(q.figures || q.figure),
      explanationFigures: normFigures(q.explanationFigures),
      revision: q.revision ? String(q.revision) : '',
    };
    if (!clean.no) delete clean.no;
    if (!clean.revision) delete clean.revision;
    if (!clean.kind) delete clean.kind;
    if (!clean.figures.length) delete clean.figures;
    if (!clean.explanationFigures.length) delete clean.explanationFigures;
    const how = putItem(store.d.questions, clean, v);
    r[how] += 1;
    // 問題ファイルで bookmark: true の問題は、初めて取り込んだときだけブックマークする
    if (how === 'added' && q.bookmark === true && !store.d.bookmarks.includes(q.id)) { store.d.bookmarks.push(q.id); r.bm += 1; }
  });
  qVersion += 1;
  foldAliases(); // 代表があとから入ったときも、別名で解いた記録を代表にまとめる（v1.31.0）
  return r;
}

function canShareFiles() {
  try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['{}'], 'x.json', { type: 'application/json' })] })); }
  catch (e) { return false; }
}
function lastBackupText() {
  const t = store.d.ui.lastBackup;
  if (!t) return 'まだバックアップしていません。';
  const days = Math.floor((Date.now() - t) / 86400000);
  return `最後のバックアップ：${days <= 0 ? '今日' : `${days}日前`}。`;
}
function fmtBytes(n) { return n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`; }
async function showUsage() {
  const el = $('[data-slot="usage"]');
  if (!el) return;
  if (!store.db) { el.textContent = '（この端末では古い保存方法 localStorage を使っています。上限は約 5 MB です）'; return; }
  let txt = '';
  try {
    const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null;
    if (est && est.usage != null) txt = `使用量 ${fmtBytes(est.usage)}${est.quota ? `（使える量の目安 ${fmtBytes(est.quota)}）` : ''}。`;
  } catch (e) { /* noop */ }
  el.textContent = txt;
}

function dateStamp() {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

// JSON を共有シートかダウンロードで保存する。戻り値は 'shared' | 'downloaded' | 'aborted' | 'failed'
async function saveJSONFile(name, payload, share, shareTitle) {
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  if (share) {
    const file = new File([blob], name, { type: 'application/json' });
    try {
      await navigator.share({ files: [file], title: shareTitle });
      return 'shared';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'aborted'; // 共有シートを閉じただけ
      return 'failed';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  return 'downloaded';
}

async function exportBackup(share) {
  await store.flush();
  const payload = { format: 'denken3-drill/backup-v1', app: APP_VERSION, exportedAt: new Date().toISOString(), data: store.d };
  const done = () => { store.d.ui.lastBackup = Date.now(); store.save(); viewSettings(); };
  const r = await saveJSONFile(`denken3-backup-${dateStamp()}.json`, payload, share, '電験三種ドリルのバックアップ');
  if (r === 'shared') { toast('バックアップを共有しました'); done(); }
  else if (r === 'downloaded') { toast('バックアップを書き出しました'); done(); }
  else if (r === 'failed') toast('共有できませんでした。「書き出す」を使ってください');
}

// 回答履歴だけを書き出す。問題文・選択肢文は含めず、picks は元の選択肢番号のまま。
// 受け取る側が問題データ（同じ id）と照らし合わせて、選んだ選択肢を復元する想定。
// history-v1 の中身を作る（履歴が空なら null）。書き出しと Drive 保存で共通。
function historyPayload() {
  const history = Array.isArray(store.d.history) ? store.d.history : [];
  const calc = calcData().log;
  if (!history.length && !calc.length) return null;
  return {
    format: 'denken3-drill/history-v1',
    app: APP_VERSION,
    exportedAt: new Date().toISOString(),
    count: history.length,
    history,
    ...calcLogPart(calc),
  };
}

// 端末のローカル日付（YYYY-MM-DD）
function localDay(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function todayHistory(now = Date.now()) {
  const day = localDay(now);
  return (Array.isArray(store.d.history) ? store.d.history : []).filter((h) => h && h.at && localDay(h.at) === day);
}
// 今日の解答だけの history-v1（scope: 'day'）。問題文・選択肢文・解説は入れない。
// marks は選んだ選択肢の元の番号（電験は (1)〜(5)、工担は ①〜）。picks と同じく元の並びで、画面のア・イ・ウではない。
// no は問題の通し番号（例 E123）。パックに番号がある問題だけ付ける。
// この端末の印（スマホとタブレットの解答を 1 つのファイルにまとめるとき、どちらの端末か分かるように）
function deviceId() {
  let d = store.d.ui.deviceId;
  if (!d) {
    d = `d${Math.random().toString(16).slice(2, 8)}`;
    store.d.ui.deviceId = d; store.save();
  }
  return d;
}
/* 選択肢の表示順（v1.30.0）
   orders：空欄ごとに、画面のア・イ・ウ…の順に並んだ元の選択肢番号（0 始まり）。例 [[2,0,4,1,3]] は ア＝(3)、イ＝(1)…
   書き出しには読みやすい形も足す：shown（例 ["ア(3) イ(1) ウ(5) エ(2) オ(4)"]）と pickedAs（選んだ画面のラベル、例 ["ウ"]） */
const isOrders = (o) => Array.isArray(o) && o.length > 0 && o.every((x) => Array.isArray(x) && x.length > 0 && x.length <= 20 && x.every((i) => Number.isInteger(i) && i >= 0 && i < 20));
function validOrders(o, q) { return isOrders(o) && o.length === q.blanks.length && o.every((x, bi) => x.length === q.blanks[bi].choices.length); }
function shownFields(h) {
  if (!isOrders(h.orders)) return {};
  const picks = Array.isArray(h.picks) ? h.picks : [];
  return {
    orders: h.orders.map((o) => o.slice()),
    shown: h.orders.map((o) => o.map((ci, pos) => `${KANA[pos] || String(pos + 1)}${origMark(h.subject, ci)}`).join(' ')),
    pickedAs: h.orders.map((o, bi) => { const pos = Number.isInteger(picks[bi]) ? o.indexOf(picks[bi]) : -1; return pos >= 0 ? (KANA[pos] || String(pos + 1)) : null; }),
  };
}
function answersOnly(list) {
  const device = deviceId();
  return list.map((h) => ({
    id: h.id,
    // 解いたときに残した番号を優先。古い記録には無いので、今入っている問題の番号で補う
    ...(h.no ? { no: h.no } : store.d.questions[h.id] && store.d.questions[h.id].no ? { no: store.d.questions[h.id].no } : {}),
    ...(h.qh ? { qh: h.qh } : {}),
    at: h.at, ok: h.ok,
    picks: Array.isArray(h.picks) ? h.picks.slice() : [],
    marks: (Array.isArray(h.picks) ? h.picks : []).map((i) => (Number.isInteger(i) ? origMark(h.subject, i) : null)),
    results: Array.isArray(h.results) ? h.results.slice() : [],
    ...(h.unsure ? { unsure: true } : {}), // 正解したが自信なし（△、v1.29.0）。ふつうの解答には付けない
    ...(h.via ? { via: h.via } : {}), // 別名の番号で解いた解答は、代表の番号に直して元の番号を残す（v1.31.0）
    ...(Number.isFinite(h.sec) && h.sec > 0 ? { sec: h.sec } : {}), // かかった時間（秒、v1.32.0）
    ...shownFields(h), // 画面に出した選択肢の並び（v1.30.0）。v1.29.0 までの解答には無い
    mode: h.mode, subject: h.subject, device: h.device || device, // 別の端末から取り込んだ解答はその端末の印のまま
  }));
}
// Drive の同じファイルに別の端末が書いた解答と、この端末の解答を合わせる。
// 同じ問題・同じ時刻（id と at）は 1 つにして、この端末の分を優先する。keep で残す範囲（日・7日）を決める。
function mergeAnswers(remote, local, keep) {
  const key = (h) => `${h.id}|${h.at}`;
  const m = new Map();
  (Array.isArray(remote) ? remote : []).forEach((h) => { h = canonAnswer(h); if (h && h.id && Number.isFinite(h.at) && keep(h)) m.set(key(h), h); });
  local.forEach((h) => m.set(key(h), h));
  return [...m.values()].sort((a, b) => a.at - b.at);
}
// 同期：別の端末の解答のうち、この端末にまだ無いものを回答履歴に足し、その問題の正誤・苦手克服を数え直す。
// この端末の解答は消さない・書き換えない。「学習記録を消す」より前の解答は取り込まない。足した件数を返す。
// calcRemote は途中式の記録（v1.39.0）。正誤や苦手克服には数えない。
function applyImported(remote, calcRemote) {
  const calcN = calcImportLog(calcRemote);
  if (!Array.isArray(store.d.history)) store.d.history = [];
  const key = (h) => `${h.id}|${h.at}`;
  const have = new Set(store.d.history.map(key));
  const cleared = Number(store.d.ui.historyClearedAt) || 0;
  const add = [];
  const got = Date.now(); // 取り込んだ時刻。「前回の書き出し以降」で、あとから届いたもう 1 台の分も拾うため
  (Array.isArray(remote) ? remote : []).forEach((h) => {
    h = canonAnswer(h); // 別名で解いた解答は代表に直してから比べる（同じ解答を二重に数えない。v1.31.0）
    if (!h || typeof h.id !== 'string' || !Number.isFinite(h.at) || h.at <= cleared || have.has(key(h))) return;
    have.add(key(h));
    add.push({
      id: h.id, ...(typeof h.no === 'string' && h.no ? { no: h.no } : {}), ...(typeof h.qh === 'string' && h.qh ? { qh: h.qh } : {}),
      at: h.at, ok: !!h.ok,
      picks: Array.isArray(h.picks) ? h.picks.slice() : [],
      results: Array.isArray(h.results) ? h.results.slice() : [],
      ...(h.unsure && h.ok ? { unsure: true } : {}),
      ...(isOrders(h.orders) ? { orders: h.orders.map((o) => o.slice()) } : {}),
      ...(typeof h.via === 'string' && h.via ? { via: h.via } : {}),
      ...(Number.isFinite(h.sec) && h.sec > 0 ? { sec: Math.round(h.sec) } : {}),
      mode: h.mode, subject: h.subject, device: h.device || '', got,
    });
  });
  if (!add.length) return calcN;
  store.d.history.push(...add);
  store.d.history.sort((a, b) => a.at - b.at);
  const byQ = new Map();
  add.forEach((h) => { if (!byQ.has(h.id)) byQ.set(h.id, []); byQ.get(h.id).push(h); });
  byQ.forEach((news, id) => addProg(id, news));
  store.save();
  return add.length + calcN;
}
function todayPayload(now = Date.now()) {
  const list = todayHistory(now);
  const calc = calcData().log.filter((r) => localDay(r.at) === localDay(now));
  if (!list.length && !calc.length) return null;
  const history = answersOnly(list);
  return {
    format: 'denken3-drill/history-v1',
    scope: 'day',
    date: localDay(now),
    app: APP_VERSION,
    exportedAt: new Date(now).toISOString(),
    count: history.length,
    history,
    ...calcLogPart(calc),
  };
}
function weekStart(now = Date.now()) { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 6); return d.getTime(); }
// 直近 7 日（今日を含む）の解答だけの history-v1（scope: 'week'）。中身は今日の分と同じく、番号・符号・正誤・時刻だけ。
// かおり・Claude に渡す共有用ファイル（driveSaveKaori）に書く中身
function weekPayload(now = Date.now()) {
  const from = weekStart(now);
  const list = (Array.isArray(store.d.history) ? store.d.history : []).filter((h) => h && h.at && h.at >= from && h.at <= now);
  const calc = calcData().log.slice(-CALC_SHARE_MAX); // 途中式はたまにしか使わないので、7 日で切らずに新しい順の件数で切る（v1.39.0）
  if (!list.length && !calc.length) return null;
  const history = answersOnly(list);
  return {
    format: 'denken3-drill/history-v1',
    scope: 'week',
    from: localDay(from),
    to: localDay(now),
    app: APP_VERSION,
    exportedAt: new Date(now).toISOString(),
    count: history.length,
    history,
    ...calcLogPart(calc),
  };
}
function todayFileName(now = Date.now()) { return `denken3-today-${localDay(now).replace(/-/g, '')}.json`; }

async function exportToday(share) {
  await store.flush();
  const payload = todayPayload();
  if (!payload) { toast('今日はまだ解いた問題がありません'); return; }
  const r = await saveJSONFile(todayFileName(), payload, share, `電験三種ドリル ${payload.date} の解答`);
  if (r === 'shared') toast(`今日の解答（${payloadCount(payload)}）を共有しました`);
  else if (r === 'downloaded') toast(`今日の解答（${payloadCount(payload)}）を書き出しました`);
  else if (r === 'failed') toast('共有できませんでした。「書き出す」を使ってください');
}

/* ---------------- 前回の書き出し以降（v1.26.0） ----------------
   日付（0時）ではなく「前回書き出した時刻」で切る。夜中に日付をまたいで解いても、欠けも重なりもしない。
   前回の時刻（ui.cutAt）はこの端末に残す。書き出せたとき（共有・ダウンロード・Drive に保存）だけ進める。
   もう 1 台から「記録をそろえる」で取り込んだ解答は、解いた時刻が前回より前でも、取り込んだ時刻（got）で新しい分に入る。 */
const DAY_EDGE_HOUR = 4; // はじめて使うときの区切り：最後に解いた日の朝4時から
let sinceEdit = null; // 画面で時刻を手で直したとき（保存しない）
function studyDayStart(t) {
  const d = new Date(t);
  if (d.getHours() < DAY_EDGE_HOUR) d.setDate(d.getDate() - 1);
  d.setHours(DAY_EDGE_HOUR, 0, 0, 0);
  return d.getTime();
}
function seenAt(h) { return Math.max(Number(h && h.at) || 0, Number(h && h.got) || 0); }
function sinceDefault() {
  const cut = Number(store.d.ui.cutAt);
  if (Number.isFinite(cut) && cut > 0) return cut;
  const hist = Array.isArray(store.d.history) ? store.d.history : [];
  let last = 0;
  hist.forEach((h) => { const t = seenAt(h); if (t > last) last = t; });
  return studyDayStart(last || Date.now());
}
function sinceFrom() { return Number.isFinite(sinceEdit) ? sinceEdit : sinceDefault(); }
function sinceHistory(from, to = Date.now()) {
  return (Array.isArray(store.d.history) ? store.d.history : []).filter((h) => h && h.at && seenAt(h) >= from && seenAt(h) < to);
}
function sinceCalc(from, to = Date.now()) { return calcData().log.filter((r) => calcSeenAt(r) >= from && calcSeenAt(r) < to); }
// 件数の書き方：ふだんの解答の数に、途中式があれば足す（v1.39.0）
function countText(n, calcN) { return calcN ? `${n}件・途中式 ${calcN}件` : `${n}件`; }
const payloadCount = (p) => countText(p.count, (p.calcLog || []).length);
function hm(t) { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
function localStamp(t) { return `${localDay(t)} ${hm(t)}`; }
function shortStamp(t) { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${hm(t)}`; }
function compactStamp(t) { return `${localDay(t).replace(/-/g, '')}-${hm(t).replace(':', '')}`; }
function inputStamp(t) { return `${localDay(t)}T${hm(t)}`; } // datetime-local の値
// 前回の書き出し以降の history-v1（scope: 'since'）。中身は今日の分と同じく、番号・符号・正誤・時刻だけ。
function sincePayload(from, to = Date.now()) {
  const list = sinceHistory(from, to);
  const calc = sinceCalc(from, to);
  if (!list.length && !calc.length) return null;
  const history = answersOnly(list);
  return {
    format: 'denken3-drill/history-v1',
    scope: 'since',
    from: localStamp(from),
    to: localStamp(to),
    fromAt: from,
    toAt: to,
    app: APP_VERSION,
    exportedAt: new Date(to).toISOString(),
    count: history.length,
    history,
    ...calcLogPart(calc),
  };
}
// 例：denken3-new-20261216-2130_20261217-0110.json（どこからどこまでか名前で分かる）
function sinceFileName(from, to) { return `denken3-new-${compactStamp(from)}_${compactStamp(to)}.json`; }
function markCut(from, to) {
  store.d.ui.cutPrev = from; store.d.ui.cutAt = to; sinceEdit = null; store.save();
}
function sinceSectionHTML() {
  const ui = store.d.ui;
  const from = sinceFrom();
  const n = countText(sinceHistory(from).length, sinceCalc(from).length);
  const prev = Number(ui.cutPrev) || 0;
  const cut = Number(ui.cutAt) || 0;
  const note = cut
    ? `前回は ${shortStamp(prev || cut)}〜${shortStamp(cut)} の分を出しました。`
    : `はじめは、最後に解いた日の朝${DAY_EDGE_HOUR}時からにしています。`;
  const drv = typeof driveSaveSince === 'function';
  const share = canShareFiles();
  // ふだん押すのは 1 つだけ（v1.27.0）。Drive があれば「Drive に送る」（同期・新しい解答のファイル・共有用ファイルを一度に）。
  const main = drv
    ? `<button class="btn primary block" data-act="drive-since" data-area="since">${I.upload}新しい解答を Drive に送る</button>
      <p class="fine left">${typeof driveAutoOn === 'function' && driveAutoOn() ? 'ふだんは解き終わるたびに自動で送るので、押さなくて大丈夫です。押すと、' : 'これ 1 つで、'}もう 1 台の記録をそろえ、新しい分を「denken3-drill」フォルダに置き${ui.kaoriFileId ? '、かおりと Claude が読む共有用ファイルも直近7日に更新します' : 'ます'}。</p>`
    : share ? `<button class="btn primary block" data-act="share-since">${I.upload}新しい解答を共有</button>`
      : `<button class="btn primary block" data-act="export-since">${I.download}新しい解答を書き出す</button>`;
  const others = [
    drv && share ? `<button class="btn" data-act="share-since">${I.upload}共有メニューで送る</button>` : '',
    drv || share ? `<button class="btn" data-act="export-since">${I.download}ファイルに書き出す</button>` : '',
  ].filter(Boolean).join('');
  return `<section class="section" id="since">
      <h2>解き終わったら</h2>
      <p data-slot="since-n"><b>${n}</b>（${shortStamp(from)} から今まで）</p>
      ${main}
      ${drv ? driveStatusHTML('since') : ''}
      ${typeof driveAutoSetHTML === 'function' ? driveAutoSetHTML() : ''}
      <details class="more" id="since-more">
        <summary>ほかの出し方・始まりの時刻</summary>
        ${others ? `<div class="row">${others}</div>` : ''}
        <label class="since-from">ここから <input type="datetime-local" data-act="since-from" value="${inputStamp(from)}"></label>
        <p class="fine left">${note}送ると、次はその時刻からになります。前の分も入れたいときは「ここから」の時刻を戻してください。${prev ? ` <button class="linkbtn" data-act="since-prev">前回の始まり（${shortStamp(prev)}）に戻す</button>` : ''}</p>
        <p class="fine left">前回書き出したあとに解いた分だけを、日付ではなく時刻で切って出します（夜中に日付をまたいでも欠けません）。中身は問題番号・選んだ符号・正誤・時刻だけ（途中式で解いた分は、段ごとの ◯△✕ と時刻）。ファイル名は「denken3-new-始まり_終わり.json」です。</p>
        <details id="today">
          <summary>日付で出す（今日 ${localDay(Date.now())} の0時から、${todayHistory().length} 件）</summary>
          <p>今日の0時からの分を「denken3-today-日付.json」で出します（前回の時刻は変わりません）。</p>
          <div class="row">
            <button class="btn" data-act="export-today">${I.download}今日の分を書き出す</button>
            ${typeof driveSaveToday === 'function' ? `<button class="btn" data-act="drive-today" data-area="since">${I.upload}今日の分を Drive に保存</button>` : ''}
          </div>
        </details>
      </details>
    </section>`;
}
// Drive の作業中・失敗の知らせを、押したボタンの近くに出す（v1.27.0）。drive.js がないときは空。
function driveStatusHTML(area) {
  return `<div data-slot="drive-status" data-area="${area}">${typeof driveStatusInner === 'function' ? driveStatusInner(area) : ''}</div>`;
}
function bindSince() {
  const inp = $('[data-act="since-from"]');
  const slot = $('[data-slot="since-n"]');
  const refresh = () => {
    const from = sinceFrom();
    if (slot) slot.innerHTML = `<b>${countText(sinceHistory(from).length, sinceCalc(from).length)}</b>（${esc(shortStamp(from))} から今まで）`;
  };
  inp?.addEventListener('change', () => {
    const t = new Date(inp.value).getTime(); // "YYYY-MM-DDTHH:MM" は端末の時刻として読む
    sinceEdit = Number.isFinite(t) ? t : null;
    if (!Number.isFinite(t)) inp.value = inputStamp(sinceFrom());
    refresh();
  });
  $('[data-act="since-prev"]')?.addEventListener('click', () => {
    const prev = Number(store.d.ui.cutPrev);
    if (!prev) return;
    sinceEdit = prev;
    if (inp) inp.value = inputStamp(prev);
    refresh();
  });
  $('[data-act="export-since"]')?.addEventListener('click', () => exportSince(false));
  $('[data-act="share-since"]')?.addEventListener('click', () => exportSince(true));
  $('[data-act="drive-since"]')?.addEventListener('click', () => {
    if (typeof driveRun === 'function') driveRun('新しい解答を Drive に送っています…', driveSaveSince, 'since');
  });
}
async function exportSince(share) {
  await store.flush();
  const from = sinceFrom();
  const to = Date.now();
  const payload = sincePayload(from, to);
  if (!payload) { toast(`${shortStamp(from)} から後に解いた問題はまだありません`); return; }
  const r = await saveJSONFile(sinceFileName(from, to), payload, share, `電験三種ドリル ${shortStamp(from)}〜${shortStamp(to)} の解答`);
  const range = `${shortStamp(from)}〜${shortStamp(to)}`;
  if (r === 'shared' || r === 'downloaded') {
    markCut(from, to);
    toast(`${range} の解答（${payloadCount(payload)}）を${r === 'shared' ? '共有' : '書き出'}しました。次は ${shortStamp(to)} からです`, 6000);
    viewSettings();
  } else if (r === 'failed') toast('共有できませんでした。「書き出す」を使ってください');
}

async function exportHistory(share) {
  await store.flush();
  const payload = historyPayload();
  if (!payload) { toast('まだ回答履歴がありません'); return; }
  const r = await saveJSONFile(`denken3-history-${dateStamp()}.json`, payload, share, '電験三種ドリルの回答履歴');
  if (r === 'shared') toast(`回答履歴（${payloadCount(payload)}）を共有しました`);
  else if (r === 'downloaded') toast(`回答履歴（${payloadCount(payload)}）を書き出しました`);
  else if (r === 'failed') toast('共有できませんでした。「回答履歴だけ書き出す」を使ってください');
}

async function restoreBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { toast('ファイルを読み取れませんでした'); return; }
  if (data && (data.format === 'denken3-drill/history-v1' || data.format === 'denken3-drill/sync-v1')) {
    toast('これは回答履歴ファイルです。バックアップではありません');
    return;
  }
  if (!data || data.format !== 'denken3-drill/backup-v1' || !data.data) {
    toast('バックアップファイルではありません（問題ファイルは「問題を取り込む」から）');
    return;
  }
  const n = Object.keys(data.data.questions || {}).length;
  if (!confirm(`今の学習記録を、バックアップ（${n}問）のものに置き換えます。問題は、今の端末のほうが新しければそのまま残します。よろしいですか？`)) return;
  const dev = store.d.ui.deviceId;
  const now = store.d;
  store.d = normalize(data.data);
  if (dev) store.d.ui.deviceId = dev; // 別の端末のバックアップを読んでも、この端末の印はそのまま
  // 古いバックアップで、新しい問題を消さない・戻さない（v1.36.0）
  const kept = keepNewer(store.d.questions, now.questions) + keepNewer(store.d.cards, now.cards)
    + (now.calc && typeof calcData === 'function' ? keepNewer(calcData().templates, now.calc.templates) : 0);
  if (now.ui.packs) store.d.ui.packs = Object.assign({}, store.d.ui.packs, now.ui.packs);
  qVersion += 1;
  foldAliases();
  store.touch('all');
  if (!(await store.flush())) return;
  toast(`バックアップを読み込みました${kept ? `（新しい問題・カード ${kept}件は今の端末のものを残しました）` : ''}`);
  viewSettings();
}

/* ---------------- router ---------------- */
const routes = {
  '': viewHome,
  list: viewList,
  weak: () => viewCollection('weak'),
  bookmarks: () => viewCollection('bookmark'),
  random: viewRandom,
  order: viewOrder,
  play: viewPlay,
  resume: () => { if (store.d.session) go('#/play'); else go('#/'); },
  done: viewDone,
  settings: viewSettings,
  cards: viewCards,
  cplay: viewCardPlay,
  cdone: viewCardDone,
};
let shownRoute = '';
function render() {
  app().style.paddingBottom = '';
  const r = location.hash.replace(/^#\/?/, '').split('?')[0];
  // 途中で問題の画面を離れたときも、ログインが生きていれば送る（ログイン画面は出さない。v1.37.0）
  if ((shownRoute === 'play' || shownRoute === 'calcplay') && r !== shownRoute && r !== 'done' && typeof driveAuto === 'function') driveAuto();
  if (r && typeof drive !== 'undefined') drive.restore = null; // 復旧の結果は、トップを離れたら消す
  shownRoute = r;
  if (r !== 'play' && store.d) curPause(store.d.session && store.d.session.cur); // 問題の画面を離れたら時間を止める
  (routes[r] || viewHome)();
  if (r !== 'resume' && r !== 'calcplay') window.scrollTo(0, 0);
}

/* 全画面共通のイベント（ブックマーク・科目チップ・インストール） */
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  if (act === 'bm') { e.preventDefault(); toggleBookmark(el.dataset.id); }
  else if (act === 'zoom') { if (!el.closest('.choice')) openZoom(el); }
  else if (act === 'prev') { prevQuestion(); }
  else if (act === 'to-calc') { if (typeof calcStart === 'function') calcStart(el.dataset.id, false, el.dataset.q); }
  else if (act === 'reload') { location.reload(); }
  else if (act === 'ask-persist') { askPersist().then((k) => toast(k === 'yes' ? '保護されました' : 'まだ断られています。記録は Drive に送ってあれば戻せます', 4000)); }
  else if (act === 'similar') { queueSimilar(el.dataset.id); }
  else if (act === 'csubject') {
    store.d.ui.cardSubject = el.dataset.v; store.save(); render();
  } else if (act === 'mode') {
    if (store.d.ui.mode === el.dataset.v) return;
    store.d.ui.mode = el.dataset.v; store.save();
    viewPlay(); window.scrollTo(0, 0);
  } else if (act === 'wscope') {
    store.d.ui.weakScope = el.dataset.v === 'redo' ? 'redo' : 'all'; store.save();
    const y = window.scrollY; render(); window.scrollTo(0, Math.min(y, 0));
  } else if (act === 'kind') {
    store.d.ui.kind = el.dataset.v; store.save();
    const y = window.scrollY; render(); window.scrollTo(0, Math.min(y, 0));
  } else if (act === 'subject') {
    store.d.ui.subject = el.dataset.v; store.save();
    const y = window.scrollY; render(); window.scrollTo(0, Math.min(y, 0));
  } else if (act === 'install' && deferredInstall) {
    deferredInstall.prompt();
    deferredInstall.userChoice.finally(() => { deferredInstall = null; if (!location.hash || location.hash === '#/') viewHome(); });
  }
});
window.addEventListener('scroll', () => {
  const tb = document.querySelector('.listhead') || document.querySelector('.topbar');
  if (tb) tb.classList.toggle('scrolled', window.scrollY > 4);
}, { passive: true });
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e;
  if (!location.hash || location.hash === '#/') viewHome();
});
window.addEventListener('hashchange', render);
window.addEventListener('storage', (e) => { if (e.key === KEY && !store.db) { store.load().then(render); } });

async function boot() {
  await store.load();
  foldAliases(); // 別名の番号で解いた記録を代表にまとめる（v1.31.0）
  render();
  try { localStorage.removeItem('denken3-drill:secret'); } catch (e) { /* 前の版のギャル先生の API キーを消す */ }
  if (store.migrated) toast('保存のしかたを新しくしました（データはそのまま引き継いでいます）');
  // ブラウザが勝手にデータを消さないようにお願いする
  askPersist();
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      // アプリに戻ってきたときにも新しい版がないか確かめる
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {});
    // 新しい版に切り替わったら一度だけ読み込み直して、新しいファイルで動かす
    let reloaded = false;
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      location.reload();
    });
  }
}
// calc.js など、あとに読み込むスクリプトがルートを足し終わってから起動する
if (document.readyState === 'complete') boot(); else document.addEventListener('DOMContentLoaded', boot);
