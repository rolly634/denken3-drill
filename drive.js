'use strict';

/* =========================================================
   Google Drive 連携（設定画面）
   - Google でログインして、Drive の「denken3-drill」フォルダのファイルを一覧・取り込みする
   - バックアップを同じフォルダに保存する
   ログインはブラウザの中だけ（Google Identity Services のトークン）。トークンは保存しない。
   app.js のあとに読み込み、app.js のヘルパー（store・toast・importText など）を使う。
   ========================================================= */

const DRIVE_CLIENT_ID = '326647858563-jk85r82deota66t7sft91rfb370ncc2r.apps.googleusercontent.com';
// 見る：フォルダの中のファイルを読む／書く：このアプリが作るバックアップだけ
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file';
const DRIVE_FOLDER = 'denken3-drill';
const DRIVE_API = 'https://www.googleapis.com/';
// 回答履歴の保存先（いつも同じ名前。アプリが作ったファイルなら上書きする）
const DRIVE_HISTORY_NAME = 'denken3-history-latest.json';
// 書き込みの予備の置き場。drive.file の権限では、自分で作ったフォルダ（Drive の画面で作ったもの）の中に
// アプリがファイルを作れないことがある。そのときはアプリが自分で作るこのフォルダ（マイドライブ直下）に置く。
const DRIVE_SAVE_FOLDER = 'denken3-drill-保存';
// v1.23.4 で作った直近7日のファイル。リンク共有はやめた（driveStopShare で外す）。
const DRIVE_SHARE_NAME = 'denken3-回答_最新.json';
// スマホとタブレットの回答履歴をそろえるためのファイル。共有はしない（自分だけ）。全期間の解答が入る。
const DRIVE_SYNC_NAME = 'denken3-回答履歴_同期.json';
// かおりや Claude（Drive コネクタ）が読めるファイル。コネクタ側で作ったファイルなので、アプリは Google のファイル選択画面（Picker）で
// 一度選んでもらって書けるようになる（drive.file の範囲。権限は広げない）。
// Picker には API キーが要る。キーはこのサイト（とPickerの画面の docs.google.com）からだけ、Picker API だけに使えるよう Google Cloud で絞る。
// キーはコードには入れず、ゆうすけが設定画面に貼る（端末の中と、共有しない同期ファイルにだけ残る）。
// キーが無いあいだは「ファイルを選ぶ」を出さない。
const DRIVE_PICKER_KEY = '';
const drivePickerKey = () => DRIVE_PICKER_KEY || String(store.d.ui.pickerKey || '');
const DRIVE_APP_ID = '326647858563'; // Google Cloud のプロジェクト番号（クライアント ID の頭の数字。秘密ではない）
const DRIVE_KAORI_NAME = 'denken3-回答_最新_共有用.json';
// 回答履歴に入らない記録（ブックマーク・スキップ・公式カード・計算練習の正誤）の控え（v1.37.0）。端末ごとに 1 つなので、2 台で書き合っても混ざらない。
// 共有しない。復旧のときだけ読む。
const DRIVE_KEEP_PREFIX = 'denken3-端末の控え_';
// 今日解く番号（plan-v1、v1.40.0）。デュエが毎晩、Drive コネクタで同じ名前のファイルを作り直す（id は変わる）。アプリは読むだけ
const DRIVE_PLAN_NAME = 'denken3-今日の番号.json';
const PICKER_KEY_RE = /^[A-Za-z0-9_-]{20,100}$/;

const drive = { token: '', exp: 0, asking: null, files: null, note: [], busy: '', err: '', area: 'import', folderId: '', saveFolderId: '', mainDenied: false,
  autoErr: '', autoNote: '', autoHold: false, keepLast: '', restore: null, confirmWait: 2000,
  soon: null, soonWait: 1500, retry: null, retryWait: 5000, planAt: 0, planWait: 300000 };

function driveLoadGis() {
  return new Promise((resolve, reject) => {
    if (window.google && google.accounts && google.accounts.oauth2) { resolve(); return; }
    let s = document.getElementById('gis-script');
    if (!s) {
      s = document.createElement('script');
      s.id = 'gis-script'; s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      document.head.appendChild(s);
    }
    // 失敗したら外しておく（残すと、次に押したときに読み込み直せず、待ったままになる。v1.37.0）
    const fail = () => { s.remove(); reject(new Error('Google のログインを読み込めませんでした（通信を確認してね）')); };
    const timer = setTimeout(fail, 20000);
    s.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
    s.addEventListener('error', () => { clearTimeout(timer); fail(); }, { once: true });
  });
}

// ボタンを押した流れの中でログイン画面を出す（先に読み込んでおかないと、ポップアップが止められることがある）
// ログイン中（ポップアップを出している間）は同じ約束を返す。2 つ目のログイン画面を出さない。
// ログイン画面から 2 分戻ってこなければ、止まったままにせず理由を知らせる。
const DRIVE_LOGIN_WAIT = 120000;
function driveSignedIn() { return !!(drive.token && Date.now() < drive.exp - 60000); }
// quiet：前に許可したアカウントなら、選び直さずに閉じるログイン画面にする（自動で送るとき。v1.37.0）
function driveToken(quiet = false) {
  if (driveSignedIn()) return Promise.resolve(drive.token);
  if (drive.asking) return drive.asking;
  const ask = () => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(
      `Google のログイン画面から戻ってきませんでした。${navigator.standalone ? 'ホーム画面から開いたアプリでは、ログイン画面が出ない・閉じないことがあります。' : ''}もう一度押して、出てきた Google の画面でアカウントを選んでください`)), drive.loginWait || DRIVE_LOGIN_WAIT);
    const tc = google.accounts.oauth2.initTokenClient({
      client_id: DRIVE_CLIENT_ID,
      scope: DRIVE_SCOPE,
      callback: (r) => {
        clearTimeout(timer);
        if (r.error) { reject(new Error(`Google にログインできませんでした（${r.error_description || r.error}）`)); return; }
        drive.token = r.access_token;
        drive.exp = Date.now() + (Number(r.expires_in) || 3600) * 1000;
        resolve(drive.token);
      },
      error_callback: (e) => {
        clearTimeout(timer);
        reject(new Error(e && e.type === 'popup_closed' ? 'Google のログイン画面を閉じました。もう一度押してアカウントを選んでください'
          : 'Google のログイン画面を開けませんでした（ポップアップを止める設定を外して、もう一度押してください）'));
      },
    });
    if (quiet) tc.requestAccessToken({ prompt: '' }); else tc.requestAccessToken();
  });
  const p = (window.google && google.accounts && google.accounts.oauth2) ? ask() : driveLoadGis().then(ask);
  drive.asking = p;
  const done = () => { if (drive.asking === p) drive.asking = null; };
  p.then(done, done);
  return p;
}

async function driveFetch(path, opt = {}) {
  const t = await driveToken();
  // 電波が弱くて返事が来ないとき、止まったままにしない（v1.37.0）
  const wait = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(120000) } : {};
  const res = await fetch(DRIVE_API + path, Object.assign(wait, opt, { headers: Object.assign({ Authorization: `Bearer ${t}` }, opt.headers || {}) }));
  if (res.status === 401) { drive.token = ''; throw new Error('ログインが切れました。もう一度押してね'); }
  if (!res.ok) {
    let m = '';
    try { m = (await res.json()).error.message; } catch (e) { /* noop */ }
    const err = new Error(`Drive エラー（${res.status}）${m ? `：${m}` : ''}`);
    err.status = res.status;
    throw err;
  }
  return res;
}

// 失敗の理由を、そのまま読める言葉にする（v1.37.0）
function driveErrText(e) {
  const m = (e && e.message) || String(e);
  if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) return '返事が来ませんでした。電波のよいところで、もう一度押してください';
  if (/Failed to fetch|Load failed|NetworkError|network connection/i.test(m)) return '通信できませんでした。電波を確かめて、もう一度押してください';
  return m;
}

async function driveFolder(create) {
  if (drive.folderId) return drive.folderId;
  const q = encodeURIComponent(`name='${DRIVE_FOLDER}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const r = await (await driveFetch(`drive/v3/files?q=${q}&fields=files(id,name)&orderBy=modifiedTime desc&pageSize=10`)).json();
  if (r.files && r.files.length) { drive.folderId = r.files[0].id; return drive.folderId; }
  if (!create) return '';
  const made = await (await driveFetch('drive/v3/files?fields=id', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: DRIVE_FOLDER, mimeType: 'application/vnd.google-apps.folder' }),
  })).json();
  drive.folderId = made.id;
  return drive.folderId;
}

// 予備の置き場（DRIVE_SAVE_FOLDER）を探す。create のときは無ければ作る。
async function driveSaveFolders() {
  const q = encodeURIComponent(`name='${DRIVE_SAVE_FOLDER}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const r = await (await driveFetch(`drive/v3/files?q=${q}&fields=files(id,name)&orderBy=modifiedTime desc&pageSize=10`)).json();
  return (r.files || []).filter((f) => f.name === DRIVE_SAVE_FOLDER).map((f) => f.id);
}
async function driveMakeSaveFolder() {
  const made = await (await driveFetch('drive/v3/files?fields=id', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: DRIVE_SAVE_FOLDER, mimeType: 'application/vnd.google-apps.folder' }),
  })).json();
  drive.saveFolderId = made.id;
  return made.id;
}

async function driveListIn(fid) {
  const q = encodeURIComponent(`'${fid}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`);
  const r = await (await driveFetch(`drive/v3/files?q=${q}&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime desc&pageSize=1000`)).json();
  return (r.files || []).filter((f) => /\.json$/i.test(f.name));
}
// 「denken3-drill」と予備の置き場の両方の .json を、新しい順に並べる。
async function driveList() {
  const ids = [await driveFolder(false), ...(await driveSaveFolders())].filter(Boolean);
  const all = [];
  for (const id of [...new Set(ids)]) all.push(...(await driveListIn(id)));
  return all.sort((a, b) => String(b.modifiedTime).localeCompare(String(a.modifiedTime)));
}

/* ---------- 画面 ---------- */
function driveKind(name) { return /history|today|new-|回答|控え/i.test(name) ? '回答履歴' : /backup/i.test(name) ? 'バックアップ' : /pack|パック/i.test(name) ? 'まとめパック' : '問題ファイル'; }
function driveDate(iso) { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }

// 一覧のまとめパックが、この端末に入っているか（v1.36.0）。取り込んだときの控え（ui.packs）と、端末にある問題の版で決める。
// 'done' 入っている／'old' もっと新しい版が入っている／'new' 取り込んだあとにファイルが新しくなった／'todo' まだ
function drivePackState(f) {
  const rec = (store.d.ui.packs || {})[f.id];
  if (!rec || !Array.isArray(rec.s)) return 'todo';
  const maps = { q: store.d.questions, t: calcData().templates, c: store.d.cards };
  const items = rec.s.map(([k, id]) => (maps[k] || {})[id]);
  if (!items.length || items.some((x) => !x)) return 'todo'; // 端末から消えている
  if (rec.mod && f.modifiedTime && rec.mod !== f.modifiedTime) return 'new';
  if (rec.v && items.every((x) => verOf(x) > rec.v)) return 'old';
  if (rec.v && items.some((x) => verOf(x) < rec.v)) return 'todo'; // 古い問題に戻っている
  return 'done';
}
const DRIVE_STATE = {
  todo: '<em class="todo">まだ取り込んでいません</em>', new: '<em class="todo">新しくなりました</em>',
  done: '<em>取り込み済み</em>', old: '<span class="st-old">古い版（取り込まなくて大丈夫）</span>',
};
const driveIsPack = (f) => driveKind(f.name) === 'まとめパック';
// 工担は、表示を切っているあいだは「まとめて取り込む」に入れない
const driveIsOff = (f) => /工担|2デジ/.test(f.name) && !store.d.ui.showKotan;
function driveTodo() { return (drive.files || []).filter((f) => driveIsPack(f) && !driveIsOff(f) && ['todo', 'new'].includes(drivePackState(f))); }

function driveBoxHTML() {
  let list = '';
  const row = (f) => {
    const kind = driveKind(f.name);
    const st = driveIsPack(f) ? drivePackState(f) : '';
    return `<li${st ? ` data-state="${st}"` : ''}><div class="drive-f"><b>${esc(f.name)}</b><span>${esc(kind)} ・ ${driveDate(f.modifiedTime)}${f.size ? ` ・ ${fmtBytes(Number(f.size))}` : ''}</span>${st ? `<span>${DRIVE_STATE[st]}${driveIsOff(f) ? '（工担は表示を切っています）' : ''}</span>` : ''}</div>
          ${kind === '回答履歴' ? '' : `<button class="btn" data-drive="get" data-id="${esc(f.id)}" data-name="${esc(f.name)}" ${drive.busy ? 'disabled' : ''}>${st === 'done' || st === 'old' ? 'もう一度' : '取り込む'}</button>`}</li>`;
  };
  if (drive.files) {
    const packs = drive.files.filter(driveIsPack);
    const others = drive.files.filter((f) => !driveIsPack(f) && driveKind(f.name) !== '回答履歴');
    const logs = drive.files.filter((f) => driveKind(f.name) === '回答履歴');
    const n = driveTodo().length;
    list = drive.files.length
      ? `${packs.length ? `<p class="fine left drive-sum">${n ? `まだのパックが ${n}個あります。上の「まとめて取り込む」で全部入ります。` : 'まとめパックは全部、いちばん新しい版が入っています。'}</p>` : ''}
        <ul class="drive-list">${[...packs, ...others].map(row).join('')}</ul>
        ${logs.length ? `<details class="more"><summary>回答履歴のファイル（${logs.length}個・取り込みません）</summary><ul class="drive-list">${logs.map(row).join('')}</ul></details>` : ''}`
      : `<p class="fine left">Drive の「${DRIVE_FOLDER}」「${DRIVE_SAVE_FOLDER}」フォルダに .json ファイルが見つかりません。</p>`;
  }
  const note = drive.note.length ? `<div class="drive-note">${drive.note.map((t) => `<p>${esc(t)}</p>`).join('')}</div>` : '';
  return `${driveStatusInner('import')}${note}${list}`;
}
// Drive のまとめパックのうち、まだ入っていないものを全部取り込む（v1.36.0）。古い順に入れるが、
// 1 件ずつ版を比べるので、どの順でも結果は同じ。1 つ失敗しても残りは続ける。
async function driveGetAll() {
  drive.files = await driveList();
  const todo = driveTodo().sort((a, b) => String(a.modifiedTime).localeCompare(String(b.modifiedTime)));
  drive.note = [];
  if (!todo.length) { drive.note = ['新しく取り込むものはありません。全部いちばん新しい版です。']; toast(drive.note[0]); return { done: 0, bad: [], packs: drive.files.filter(driveIsPack).length }; }
  const sum = new Map(); const bad = []; let done = 0;
  for (const [i, f] of todo.entries()) {
    drive.busy = `取り込んでいます（${i + 1}/${todo.length}）：${f.name}`; driveRefresh();
    try {
      const data = await (await driveFetch(`drive/v3/files/${encodeURIComponent(f.id)}?alt=media`)).json();
      const r = data && data.format === 'denken3-drill/pack-v1' ? await putPack(data, f) : null;
      if (!r) throw new Error('まとめパックとして読めませんでした');
      done += 1;
      r.parts.forEach(([name, u, c]) => {
        if (!c) return;
        const t = sum.get(name) || [name, u, Object.assign(newCounts(), { bm: 0 })];
        ['added', 'updated', 'same', 'old', 'bm'].forEach((k) => { t[2][k] += c[k] || 0; });
        t[2].errors.push(...c.errors);
        sum.set(name, t);
      });
    } catch (e) {
      if (/ログインが切れました/.test(e.message)) throw e;
      bad.push(`${f.name}：${driveErrText(e)}`);
    }
  }
  drive.note = [`${done}個のパックを取り込みました`, ...[...sum.values()].map(importLine), ...bad.map((t) => `入れられませんでした：${t}`)];
  toast(bad.length ? `${done}個を取り込みました。${bad.length}個は入れられませんでした` : drive.note[0], 5000);
  setTimeout(() => { if (document.getElementById('import')) viewSettings(); }, 0); // 問題数の表示を更新
  return { done, bad, packs: drive.files.filter(driveIsPack).length };
}
// 作業中・失敗の知らせ。押したボタンのある欄（area）にだけ出す（v1.27.0）。
function driveStatusInner(area) {
  if ((drive.area || 'import') !== area) return '';
  return `${drive.busy ? `<p class="drive-busy">${esc(drive.busy)}</p>` : ''}${drive.err ? `<p class="drive-err">${esc(drive.err)}</p>` : ''}`;
}

// 「問題を取り込む」の中に置く、Drive から取り込む部分（v1.27.0 で Drive に保存・回答履歴は「バックアップ」へ移した）。
function driveSettingsHTML() {
  const lp = store.d.ui.lastPack;
  return `<div class="drive-import" id="drive">
      <button class="btn block" data-drive="all" ${drive.busy ? 'disabled' : ''}>${I.download}Drive の新しい問題をまとめて取り込む</button>
      <p class="fine left">まだ入っていないまとめパックを全部入れます。古い版で新しい問題を上書きすることはないので、どれを選ぶか、どの順かは気にしなくて大丈夫です。</p>
      <button class="btn block" data-drive="list" ${drive.busy ? 'disabled' : ''}>Drive を見る（まとめパック・バックアップ）</button>
      <p class="fine left">Google でログインして、Drive の「${DRIVE_FOLDER}」フォルダ（入れられないときに使う「${DRIVE_SAVE_FOLDER}」も）にあるファイルを取り込みます。${lp ? `最後に取り込んだパック：${esc(lp.title || '（名前なし）')}（${driveDate(new Date(lp.at).toISOString())}${lp.old ? `、古い版だった ${lp.old}件は入れていません` : ''}）` : ''}</p>
      <div data-slot="drive">${driveBoxHTML()}</div>
    </div>`;
}

function driveRefresh() {
  const sec = document.getElementById('drive');
  if (sec) {
    sec.outerHTML = driveSettingsHTML();
    driveBindSettings();
  }
  document.querySelectorAll('[data-slot="drive-status"]').forEach((el) => { el.innerHTML = driveStatusInner(el.dataset.area); });
  if (typeof planPaint === 'function') planPaint(); // 今日の番号（v1.40.0）
  // ほかの欄の Drive のボタンも、作業中は押せないようにする
  document.querySelectorAll('[data-drive], [data-act="drive-since"], [data-act="drive-today"]').forEach((el) => {
    if (el.tagName === 'BUTTON' && el.dataset.drive !== 'save-key') el.disabled = !!drive.busy;
  });
  driveAutoPaint();
}

async function driveRun(label, fn, area = 'import') {
  // ログインがまだなら、押した直後（ほかの処理を待つ前）にログイン画面を出す。
  // 先に端末への保存などを待つと、iPad の Safari ではログイン画面が止められることがある。
  let login = null;
  if (!driveSignedIn()) { login = driveToken(); login.catch(() => {}); }
  drive.busy = label; drive.err = ''; drive.area = area; driveRefresh();
  toast(login ? `Google のログイン画面でアカウントを選んでください。そのあと${label.replace(/…$/, '')}` : label);
  try { if (login) await login; await fn(); } catch (e) {
    drive.err = driveErrText(e);
    toast(`保存・読み込みできませんでした：${drive.err}`, 8000); // 失敗はボタンの近くでも見えるように
  }
  drive.busy = '';
  driveRefresh();
  if (drive.err) return;
  drivePlanSoon();
  if (area === 'since' || area === 'sync') driveKeepSoon(); // 手で送ったときも、設定などを控える（v1.40.0）
}

function driveBindSettings() {
  driveLoadGis().catch(() => {}); // 押したときにすぐログイン画面を出せるよう、先に読み込んでおく
  const sec = document.getElementById('drive');
  if (!sec) return;
  sec.querySelector('[data-drive="all"]').addEventListener('click', () => { if (!drive.busy) driveRun('Drive の新しい問題を取り込んでいます…', driveGetAll, 'import'); });
  sec.querySelector('[data-drive="list"]').addEventListener('click', () => { if (!drive.busy) driveRun('Drive を見ています…', async () => { drive.note = []; drive.files = await driveList(); }, 'import'); });

  sec.querySelectorAll('[data-drive="get"]').forEach((b) => b.addEventListener('click', () => {
    const { id, name } = b.dataset;
    let text = '';
    driveRun(`「${name}」を読み込んでいます…`, async () => {
      text = await (await driveFetch(`drive/v3/files/${encodeURIComponent(id)}?alt=media`)).text();
    }, 'import').then(() => {
      if (!text) return;
      let data = null;
      try { data = JSON.parse(text); } catch (e) { /* importText が知らせる */ }
      const fmt = data ? data.format : '';
      drive.note = [];
      if (fmt === 'denken3-drill/backup-v1') restoreBackup(text);
      else if (fmt === 'denken3-drill/pack-v1') importPack(data, (drive.files || []).find((f) => f.id === id) || { id });
      else importText(text);
    });
  }));
}
// 「バックアップ」の欄の Drive のボタン。設定画面を描いたときに 1 回だけ呼ぶ（v1.27.0）。
function driveBindBackup() {
  document.querySelector('[data-drive="backup"]')?.addEventListener('click', () => { if (!drive.busy) driveRun('Drive にバックアップしています…', driveBackup, 'backup'); });
  document.querySelector('[data-drive="history"]')?.addEventListener('click', () => { if (!drive.busy) driveRun('回答履歴を Drive に保存しています…', driveSaveHistory, 'backup'); });
}

function driveStamp(d) {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
}
function driveBackupBody(d) {
  return JSON.stringify({ format: 'denken3-drill/backup-v1', app: APP_VERSION, exportedAt: d.toISOString(), data: store.d });
}
async function driveBackup() {
  await store.flush();
  const d = new Date();
  const name = `denken3-backup-${driveStamp(d)}.json`;
  const { where } = await driveWrite(name, driveBackupBody(d), false);
  store.d.ui.lastBackup = Date.now(); store.save();
  toast(`Drive の「${where}」に保存しました：${name}`, 5000);
  if (drive.files) drive.files = await driveList();
  setTimeout(() => { if (document.getElementById('backup')) viewSettings(); }, 0); // 「最後のバックアップ」の表示を更新
}

async function driveCreateIn(fid, name, body) {
  const boundary = `b${Date.now()}`;
  const meta = JSON.stringify(fid ? { name, parents: [fid], mimeType: 'application/json' } : { name, mimeType: 'application/json' });
  const blob = new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n`, body, `\r\n--${boundary}--`]);
  const res = await driveFetch('upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: blob });
  try { return (await res.json()).id || ''; } catch (e) { return ''; }
}
function drivePatch(id, body) {
  return driveFetch(`upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media&fields=id,version`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body,
  });
}
// 同じ名前のファイルがフォルダにあれば上書きする（アプリが作ったものだけ上書きできる）。できたらその id。
async function driveOverwriteIn(fid, name, body) {
  const q = encodeURIComponent(`name='${name}' and '${fid}' in parents and trashed=false`);
  const r = await (await driveFetch(`drive/v3/files?q=${q}&fields=files(id)&orderBy=modifiedTime desc&pageSize=10`)).json();
  for (const f of r.files || []) {
    try {
      await drivePatch(f.id, body);
      return f.id;
    } catch (e) {
      if (/ログインが切れました/.test(e.message)) throw e; // それ以外（アプリが作ったものではない等）は次へ
    }
  }
  return '';
}
const driveDenied = (e) => e && (e.status === 403 || e.status === 404);

// 同じ名前のファイルを「denken3-drill」と予備の置き場から探す（新しい順の id）。
async function driveFindIds(name) {
  const folders = [...new Set([await driveFolder(false), ...(await driveSaveFolders())].filter(Boolean))];
  const found = [];
  for (const fid of folders) {
    const q = encodeURIComponent(`name='${name}' and '${fid}' in parents and 'me' in owners and trashed=false`);
    const r = await (await driveFetch(`drive/v3/files?q=${q}&fields=files(id,modifiedTime)&orderBy=modifiedTime desc&pageSize=10`)).json();
    found.push(...(r.files || []));
  }
  return found.sort((a, b) => String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || ''))).map((f) => f.id);
}
// Drive にある解答ファイル（history-v1）の中身を読む。まだ何も書いていない・消えた（404）なら空。
// 通信の失敗は「空」とみなさない（そのまま書くと、読めなかった分を消してしまうため。v1.37.0）
async function driveReadAnswers(id) {
  let text = '';
  try {
    text = await (await driveFetch(`drive/v3/files/${encodeURIComponent(id)}?alt=media`)).text();
  } catch (e) {
    if (e && e.status === 404) return driveRecs();
    throw e;
  }
  try { return driveRecs(JSON.parse(text)); } catch (e) { return driveRecs(); }
}
// ファイルの中の記録：ふだんの解答（history）と途中式（calcLog、v1.39.0）。前の版のファイルには calcLog が無い
function driveRecs(j) {
  return { history: Array.isArray(j && j.history) ? j.history : [], calcLog: Array.isArray(j && j.calcLog) ? j.calcLog : [] };
}
function driveJoin(a, b) { return { history: a.history.concat(b.history), calcLog: a.calcLog.concat(b.calcLog) }; }
// 先に Drive の中身を読んで、別の端末の解答と合わせてから書く。ほぼ同時に 2 台で保存すると片方が消えることはある。
// keepCalc は途中式の範囲（v1.39.0）。
function driveMergeInto(payload, remote, keep, keepCalc = keep) {
  payload.history = mergeAnswers(remote.history, payload.history, keep);
  const calc = calcMerge(calcClean(remote.calcLog).filter(keepCalc), calcClean(payload.calcLog));
  Object.assign(payload, calcLogPart(payload.scope === 'week' ? calc.slice(-CALC_SHARE_MAX) : calc));
  payload.count = payload.history.length;
  payload.devices = [...new Set(payload.history.map((h) => h.device).filter(Boolean))];
  return payload;
}
// ファイルを書く。まず「denken3-drill」に、入れられなければ予備の置き場に。{ where: フォルダ名, id } を返す。
async function driveWrite(name, body, overwrite) {
  if (!drive.mainDenied) {
    const fid = await driveFolder(true);
    try {
      const old = overwrite ? await driveOverwriteIn(fid, name, body) : '';
      if (old) return { where: DRIVE_FOLDER, id: old };
      return { where: DRIVE_FOLDER, id: await driveCreateIn(fid, name, body) };
    } catch (e) {
      if (!driveDenied(e)) throw e;
      drive.mainDenied = true; // このあとは最初から予備の置き場へ
    }
  }
  const ids = drive.saveFolderId ? [drive.saveFolderId] : await driveSaveFolders();
  for (const sid of ids) {
    try {
      const old = overwrite ? await driveOverwriteIn(sid, name, body) : '';
      const id = old || await driveCreateIn(sid, name, body);
      drive.saveFolderId = sid;
      return { where: DRIVE_SAVE_FOLDER, id };
    } catch (e) {
      if (!driveDenied(e)) throw e; // 同じ名前でも自分で作ったフォルダには入れられない → 次へ
    }
  }
  return { where: DRIVE_SAVE_FOLDER, id: await driveCreateIn(await driveMakeSaveFolder(), name, body) };
}

// v1.23.4 で「リンクを知っている人は見られる」にした「denken3-回答_最新.json」の共有を外す。
// 外からは結局読めなかったので、リンク共有はやめる（ファイルはそのまま残し、もう書かない）。
// アプリが作ったファイルの共有設定はアプリからしか変えられないので、Drive に保存・同期するたびに、外れるまで試す。
async function driveStopShare() {
  const ui = store.d.ui;
  if (ui.shareStopped) return;
  const ids = [...new Set([ui.shareFileId, ...(await driveFindIds(DRIVE_SHARE_NAME))].filter(Boolean))];
  for (const id of ids) {
    try {
      await driveFetch(`drive/v3/files/${encodeURIComponent(id)}/permissions/anyoneWithLink`, { method: 'DELETE' });
    } catch (e) {
      if (!driveDenied(e)) throw e; // もう外れている（404）・アプリのものではない → 次へ
    }
  }
  ui.shareStopped = true; ui.shareReady = false;
  store.save();
}

/* ---------- スマホとタブレットの回答履歴をそろえる（同期） ----------
   Drive の「denken3-回答履歴_同期.json」（共有しない）を読み、
   1. 別の端末の解答のうち、この端末に無いものを回答履歴に足す（この端末の解答は消さない）
   2. この端末の解答を足して、同じファイルに書き戻す（ファイルの解答も消さない）
   どちらも「足すだけ」なので、何度やっても、どちらの端末から先にやっても壊れない。
   書く直前にファイルの版（version）を見直し、別の端末が間に書いていたら読み直してから書く。
   書いたあとも少し待って版を見直し、ほぼ同時に書いた別の端末に上書きされていたら、読んで合わせて書き直す（v1.37.0）。
   ファイルが見つからないときは新しく作るだけで、同じ名前のファイルを上書きしない。2 つできたら、次から両方読んで合わせる（v1.37.0）。
   空の端末でも、読んで合わせてから書くので、Drive の記録が減ることはない。
   それぞれの端末で初めてそろえる前に、その端末のデータを丸ごと Drive にバックアップする。 */
async function driveSyncFiles() {
  // 'me' in owners：だれかが同じ名前のファイルを共有してきても、読まない・書かない（キーを渡さないため。v1.37.0）
  const q = encodeURIComponent(`name='${DRIVE_SYNC_NAME}' and 'me' in owners and trashed=false`);
  const r = await (await driveFetch(`drive/v3/files?q=${q}&fields=files(id,name,createdTime,version,shared)&orderBy=createdTime&pageSize=10`)).json();
  const found = (r.files || []).filter((f) => f.name === DRIVE_SYNC_NAME)
    .sort((a, b) => String(a.createdTime || '').localeCompare(String(b.createdTime || '')));
  // 前に書いたファイルがあるはずなのに検索に出てこないときは、id で確かめる（二重に作らないため。v1.37.0）
  if (!found.length && store.d.ui.syncFileId) {
    try {
      const f = await (await driveFetch(`drive/v3/files/${encodeURIComponent(store.d.ui.syncFileId)}?fields=id,name,version,shared,trashed`)).json();
      if (f && f.id && f.name === DRIVE_SYNC_NAME && !f.trashed) found.push(f);
    } catch (e) { if (!driveDenied(e)) throw e; }
  }
  return found;
}
async function driveSyncRead(id) {
  const j = await (await driveFetch(`drive/v3/files/${encodeURIComponent(id)}?alt=media`)).json();
  if (!j || !Array.isArray(j.history)) throw new Error('同期ファイルの中身を読めませんでした（壊さないよう、書き込みはやめました）');
  // もう 1 台で選んだ共有用ファイルを、この端末でも使う（選び直さなくてよい）
  if (j.kaoriFileId && typeof j.kaoriFileId === 'string' && !store.d.ui.kaoriFileId) {
    store.d.ui.kaoriFileId = j.kaoriFileId;
    store.d.ui.kaoriFileName = typeof j.kaoriFileName === 'string' ? j.kaoriFileName.slice(0, 80) : DRIVE_KAORI_NAME;
  }
  if (typeof j.pickerKey === 'string' && PICKER_KEY_RE.test(j.pickerKey) && !store.d.ui.pickerKey) store.d.ui.pickerKey = j.pickerKey;
  return driveRecs(j);
}
async function driveSyncVersion(id) {
  const j = await (await driveFetch(`drive/v3/files/${encodeURIComponent(id)}?fields=version`)).json();
  return String(j.version || '');
}
// 自分の解答のうち、まだ Drive の同期ファイルに入れていない分（v1.37.0）。別の端末から取り込んだ分（got）は数えない
function driveSentTo() { const ui = store.d.ui; return Number(ui.sentUpTo) || Number(ui.lastSync && ui.lastSync.at) || 0; }
function driveUnsent() {
  const to = driveSentTo();
  return (Array.isArray(store.d.history) ? store.d.history : []).filter((h) => h && h.at > to && !h.got).length + driveCalcAfter(to);
}
const driveCalcAfter = (to) => calcData().log.filter((r) => !r.got && calcSeenAt(r) > to).length; // 途中式の分（v1.39.0）
// いま端末にある自分の記録が、どこまでファイルに入ったか（時計がずれて先の時刻になっている分も含む）
function driveUpTo() {
  const t = store.d.history.reduce((x, h) => (h.got ? x : Math.max(x, h.at)), Date.now());
  return calcData().log.reduce((x, r) => (r.got ? x : Math.max(x, r.at)), t);
}
// 送ったあとに中身が変わった解答（△ を付けた）を、もう一度送る分に戻す
function driveUnsendFrom(at) {
  if (driveSentTo() >= at) store.d.ui.sentUpTo = at - 1;
  if (driveKaoriTo() >= at) store.d.ui.kaoriUpTo = at - 1;
}
// 共有用ファイル（かおりが読む直近7日）に、まだ書けていない自分の解答の数（v1.37.1）。
// 同期ファイルまで届いて共有用ファイルの前で止まることがあるので、別に数える。端末に残すので、開き直しても忘れない
function driveKaoriTo() { const ui = store.d.ui; return Number(ui.kaoriUpTo) || Number(ui.lastKaori) || 0; }
function driveKaoriLag() {
  if (!store.d.ui.kaoriFileId) return 0;
  const to = Math.max(driveKaoriTo(), weekStart() - 1);
  return (Array.isArray(store.d.history) ? store.d.history : []).filter((h) => h && h.at > to && !h.got).length + driveCalcAfter(driveKaoriTo());
}
// withKey が false のときは、キーを入れない（同期ファイルが共有されているとき。v1.37.0）
function syncPayload(remote, withKey = true) {
  const history = mergeAnswers(remote.history, answersOnly(Array.isArray(store.d.history) ? store.d.history : []), () => true);
  return {
    format: 'denken3-drill/sync-v1',
    app: APP_VERSION,
    exportedAt: new Date().toISOString(),
    devices: [...new Set(history.map((h) => h.device).filter(Boolean))],
    ...(withKey && store.d.ui.pickerKey ? { pickerKey: store.d.ui.pickerKey } : {}),
    ...(store.d.ui.kaoriFileId ? { kaoriFileId: store.d.ui.kaoriFileId, kaoriFileName: store.d.ui.kaoriFileName || DRIVE_KAORI_NAME } : {}),
    count: history.length,
    history,
    ...calcLogPart(calcMerge(calcClean(remote.calcLog), calcData().log)),
  };
}
const calcKey = (r) => `calc|${r.id}|${r.start || ''}|${r.at}`;
// 書いたあとの見直し（v1.37.0）。ver は書いたときの版。別の端末がすぐあとに書いて、この端末の解答 keys が抜けていたら false
async function driveConfirm(target, ver, keys) {
  if (!ver) return true;
  await new Promise((ok) => setTimeout(ok, drive.confirmWait));
  if ((await driveSyncVersion(target)) === ver) return true;
  const now = await driveSyncRead(target);
  const have = new Set(now.history.map((h) => { const c = canonAnswer(h); return `${c.id}|${c.at}`; }).concat(now.calcLog.map(calcKey)));
  return keys.every((k) => have.has(k));
}
// onWritten：同期ファイルに書けたら、見直しを待つ前に 1 回だけ呼ぶ（v1.37.1）
async function driveSync(onWritten) {
  if (store.readFailed) throw new Error('この端末の記録を読めていないので、送るのをやめました。アプリを閉じて開き直してください');
  await store.flush();
  const ui = store.d.ui;
  const me = deviceId();
  try { await driveStopShare(); } catch (e) { if (/ログインが切れました/.test(e.message)) throw e; }
  // 初めてのときは、先にこの端末のデータを丸ごとバックアップ（Drive の一覧から「取り込む」で戻せる）
  // 空の端末からは作らない（空のバックアップを、あとで取り違えないように。v1.37.0）
  if (!ui.syncBackup && (Object.keys(store.d.questions).length || (store.d.history || []).length)) {
    const d = new Date();
    const name = `denken3-backup-同期前-${me}-${driveStamp(d)}.json`;
    await driveWrite(name, driveBackupBody(d), false);
    ui.syncBackup = name; store.save();
  }
  let imported = 0;
  let payload = null;
  let target = '';
  let sentTo = 0;
  for (let round = 0; ; round++) {
    let shared = false;
    for (let tryNo = 0; ; tryNo++) {
      const files = await driveSyncFiles();
      target = files.length ? files[0].id : '';
      shared = files.some((f) => f.shared === true);
      const before = files.length ? String(files[0].version || '') : '';
      // 同じ名前のファイルが 2 つ以上できていたら（2 台がほぼ同時に初めて作ったとき）、全部読んで合わせ、いちばん古いものに書く
      let remote = driveRecs();
      for (const f of files) remote = driveJoin(remote, await driveSyncRead(f.id));
      imported += applyImported(remote.history, remote.calcLog);
      payload = syncPayload(remote, !shared);
      sentTo = driveUpTo(); // この時点までの自分の解答が payload に入っている
      if (!target) break;
      if (tryNo >= 2 || (await driveSyncVersion(target)) === before) break; // 間に別の端末が書いていたら読み直す
    }
    ui.syncShared = shared;
    const mine = store.d.history.filter((h) => h.at <= sentTo).map((h) => `${h.id}|${h.at}`).concat((payload.calcLog || []).map(calcKey));
    const body = JSON.stringify(payload);
    if (!target) { target = (await driveWrite(DRIVE_SYNC_NAME, body, false)).id; if (onWritten) await onWritten(); break; }
    let ver = '';
    const res = await drivePatch(target, body);
    try { ver = String((await res.json()).version || ''); } catch (e) { /* 版が読めなければ見直しはしない */ }
    if (onWritten && round === 0) await onWritten();
    if (await driveConfirm(target, ver, mine)) break;
    if (round >= 2) throw new Error('もう 1 台と同時に送っていたようです。少し待って、もう一度押してください');
  }
  ui.syncFileId = target || ui.syncFileId || '';
  ui.sentUpTo = sentTo;
  ui.lastSync = { at: Date.now(), imported, count: payload.count, devices: payload.devices.length };
  store.save();
  await store.flush();
  return { imported, count: payload.count, devices: payload.devices.length };
}
// 設定画面を描いたときに 1 回だけ呼ぶ（Drive の欄を描き直しても二重にならないよう、別にしている）
function driveBindSync() {
  const sk = document.querySelector('[data-drive="save-key"]');
  if (sk) sk.addEventListener('click', () => {
    const v = String(document.querySelector('[data-drive="picker-key"]').value || '').trim();
    if (!PICKER_KEY_RE.test(v)) { toast('キーの形が違うようです（英数字の長い文字列を、そのまま貼ってね）'); return; }
    store.d.ui.pickerKey = v; store.save();
    toast('キーを保存しました。「共有ファイルを選ぶ」を押してね');
    viewSettings();
  });
  const pk = document.querySelector('[data-drive="pick-kaori"]');
  if (pk) pk.addEventListener('click', () => { if (!drive.busy) driveRun('共有ファイルを選んでいます…', driveChooseKaori, 'sync'); });
  const b = document.querySelector('[data-drive="sync"]');
  if (!b) return;
  b.addEventListener('click', () => {
    if (drive.busy) return;
    driveRun('もう 1 台の記録とそろえています…', async () => {
      const r = await driveSync();
      let k = '';
      if (store.d.ui.kaoriFileId) {
        try { const w = await driveSaveKaori(); if (w) k = `。共有用ファイルも直近7日（${payloadCount(w)}）に更新`; } catch (e) {
          if (/ログインが切れました/.test(e.message)) throw e;
          k = `。共有用ファイルはつまずきました（${e.message}）`;
        }
      }
      toast(`そろえました：取り込み ${r.imported}件（Drive の記録 ${r.count}件、${r.devices}台分）${k}`, 7000);
      setTimeout(() => { if (document.getElementById('sync')) viewSettings(); }, 0);
    }, 'sync');
  });
}
// v1.27.0 から「解き終わったら」の下の折りたたみ。ふだんは「Drive に送る」が一緒にそろえるので、
// 送らずにそろえたいとき（解く前にもう 1 台の分を取り込む）と、共有用ファイルの初めの設定だけに使う。
// 共有用ファイルがまだ決まっていない端末では開いておく。
function driveSyncHTML() {
  const ls = store.d.ui.lastSync;
  const mine = (Array.isArray(store.d.history) ? store.d.history : []).length;
  const setup = !store.d.ui.kaoriFileId;
  return `<details class="section fold" id="sync"${setup ? ' open' : ''}>
      <summary><b>記録をそろえるだけ・共有ファイルの設定</b>${ls ? `<small>最後にそろえた：${driveDate(new Date(ls.at).toISOString())}</small>` : ''}</summary>
      <p>送らずに、もう 1 台で解いた記録（正誤・苦手克服・回答履歴）だけを取り込み、この端末の分も渡します。解く前にもう 1 台の分を入れたいときに。「Drive に送る」を押せば、これも一緒にやります。</p>
      <button class="btn block" data-drive="sync" ${drive.busy ? 'disabled' : ''}>${I.upload}記録をそろえる</button>
      ${driveStatusHTML('sync')}
      <p class="fine left">足すだけで消さないので、何度押しても、どちらの端末から先に押しても大丈夫です。2 台でほぼ同時に押すと、片方の分が次に押すまで届かないことがあります。Drive の「${DRIVE_SYNC_NAME}」は共有しません。初めて押すときは、この端末のデータを先に Drive にバックアップします。</p>
      <h3>かおりと Claude に渡すファイル</h3>
      ${drivePickerReady() ? `<button class="btn block" data-drive="pick-kaori" ${drive.busy ? 'disabled' : ''}>${I.upload}共有ファイルを選ぶ（初回だけ）</button>` : ''}
      <p class="fine left">${store.d.ui.kaoriFileId
    ? `「${esc(store.d.ui.kaoriFileName || DRIVE_KAORI_NAME)}」を選んであります。「Drive に送る」「記録をそろえる」のたびに、直近7日の解答（番号・選んだ符号・正誤・時刻だけ）を書きます。${store.d.ui.lastKaori ? `最後に書いた：${driveDate(new Date(store.d.ui.lastKaori).toISOString())}` : ''}`
    : drivePickerReady() ? `ボタンを押して、Drive の「${DRIVE_KAORI_NAME}」を選んでください。もう 1 台で選んであれば、「記録をそろえる」で自動で入ります。` : 'Google Cloud で作った API キーを下に貼ると、ボタンが出ます。もう 1 台で貼ってあれば、「記録をそろえる」で自動で入ります。'}</p>
      <details class="pickerkey" ${drivePickerKey() ? '' : 'open'}>
        <summary>${drivePickerKey() ? 'API キーを貼り直す' : 'API キーを貼る'}</summary>
        <input type="text" data-drive="picker-key" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="AIza で始まるキー" aria-label="Picker の API キー">
        <button class="btn block" data-drive="save-key">キーを保存</button>
        ${store.d.ui.syncShared ? `<p class="drive-err">Drive の「${DRIVE_SYNC_NAME}」がだれかと共有されています。キーを守るため、このファイルにキーを入れるのを止めています。共有を外すと、次に送ったときに戻ります。</p>` : ''}
      </details>
      <p class="fine left">この端末の印：${esc(deviceId())} ・ 回答履歴 ${mine}件${ls ? ` ・ 最後にそろえた：${driveDate(new Date(ls.at).toISOString())}（取り込み ${ls.imported}件、${ls.devices}台分）` : ''}</p>
    </details>`;
}

/* ---------- かおり・Claude に渡すファイル（Picker で一度選ぶ） ---------- */
function drivePickerReady() { return !!drivePickerKey(); }
function driveLoadPicker() {
  return new Promise((resolve, reject) => {
    const done = () => window.gapi.load('picker', { callback: resolve, onerror: () => reject(new Error('ファイル選択画面を読み込めませんでした')) });
    if (window.google && google.picker) { resolve(); return; }
    if (window.gapi) { done(); return; }
    const sc = document.createElement('script');
    sc.src = 'https://apis.google.com/js/api.js'; sc.async = true;
    sc.onload = done;
    sc.onerror = () => reject(new Error('ファイル選択画面を読み込めませんでした（通信を確認してね）'));
    document.head.appendChild(sc);
  });
}
// 選んでもらうまで待つ。選んだら { id, name }、閉じたら null。
async function drivePickFile() {
  if (!drivePickerReady()) throw new Error('ファイル選択画面の準備（API キー）がまだです');
  const token = await driveToken();
  await driveLoadPicker();
  return new Promise((resolve) => {
    const view = new google.picker.DocsView(google.picker.ViewId.DOCS)
      .setMimeTypes('application/json').setQuery(DRIVE_KAORI_NAME).setMode(google.picker.DocsViewMode.LIST);
    const picker = new google.picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(token)
      .setDeveloperKey(drivePickerKey())
      .setAppId(DRIVE_APP_ID)
      .setTitle(`「${DRIVE_KAORI_NAME}」を選んでください`)
      .setCallback((data) => {
        const a = data[google.picker.Response.ACTION];
        if (a === google.picker.Action.PICKED) {
          const d = data[google.picker.Response.DOCUMENTS][0];
          resolve({ id: d[google.picker.Document.ID], name: d[google.picker.Document.NAME] || '' });
        } else if (a === google.picker.Action.CANCEL) resolve(null);
      })
      .build();
    picker.setVisible(true);
  });
}
async function driveChooseKaori() {
  const f = await drivePickFile();
  if (!f) { toast('ファイルは選ばれませんでした'); return; }
  const ui = store.d.ui;
  ui.kaoriFileId = f.id; ui.kaoriFileName = String(f.name || DRIVE_KAORI_NAME).slice(0, 80);
  store.save();
  const week = await driveSaveKaori();
  const other = f.name && f.name !== DRIVE_KAORI_NAME ? `（名前が「${DRIVE_KAORI_NAME}」と違います。合っているか確かめてね）` : '';
  toast(`「${ui.kaoriFileName}」に直近7日（${week ? payloadCount(week) : '0件'}）を書きました${other}`, 7000);
  setTimeout(() => { if (document.getElementById('sync')) viewSettings(); }, 0);
}
// 選んだファイルに、直近7日の解答（番号・選んだ符号・正誤・時刻）を、読んで合わせてから上書きする。
async function driveSaveKaori() {
  const ui = store.d.ui;
  if (!ui.kaoriFileId) return null;
  const payload = weekPayload();
  if (!payload) return null;
  const from = weekStart();
  const upTo = driveUpTo(); // ここまでの解答が payload に入っている
  driveMergeInto(payload, await driveReadAnswers(ui.kaoriFileId), (h) => h.at >= from, () => true);
  try {
    await drivePatch(ui.kaoriFileId, JSON.stringify(payload));
  } catch (e) {
    if (driveDenied(e)) {
      throw new Error(`「${ui.kaoriFileName || DRIVE_KAORI_NAME}」に書けませんでした。この端末で「共有ファイルを選ぶ」を押して、もう一度選んでください`);
    }
    throw e;
  }
  ui.lastKaori = Date.now(); ui.kaoriUpTo = upTo; store.save();
  return payload;
}

// 回答履歴（history-v1）を Drive の決まった名前のファイルに保存する。
async function driveSaveHistory() {
  await store.flush();
  const payload = historyPayload();
  if (!payload) { toast('まだ回答履歴がありません'); return; }
  const { where } = await driveWrite(DRIVE_HISTORY_NAME, JSON.stringify(payload), true);
  store.d.ui.lastHistoryDrive = Date.now(); store.save();
  toast(`回答履歴（${payloadCount(payload)}）を Drive の「${where}」に保存しました：${DRIVE_HISTORY_NAME}`, 5000);
  if (drive.files) drive.files = await driveList();
  setTimeout(() => { if (document.getElementById('backup') && !drive.busy) viewSettings(); }, 0); // 「最後に保存」の表示を更新
}

// 前回の書き出し以降の解答（history-v1、scope: 'since'）を「denken3-new-始まり_終わり.json」で保存する（v1.26.0）。
// 先にもう 1 台の記録をそろえるので、取り込んだ分も入る。書けたら次の始まりをこの時刻に進める。
async function driveSaveSince() {
  await store.flush();
  let syncNote = '';
  try {
    const r = await driveSync();
    if (r.imported) syncNote = `。もう 1 台の記録を ${r.imported}件取り込みました`;
  } catch (e) {
    if (/ログインが切れました/.test(e.message)) throw e;
    syncNote = `。記録をそろえるのはつまずきました（${e.message}）`;
  }
  const from = sinceFrom();
  const to = Date.now();
  const payload = sincePayload(from, to);
  // 共有用ファイル（直近7日）は、新しい分がなくても書く（もう 1 台から取り込んだ分を渡すため。v1.27.0）
  const saveKaori = async () => {
    if (!store.d.ui.kaoriFileId) return '';
    try {
      const w = await driveSaveKaori();
      return w ? `。共有用ファイルも直近7日（${payloadCount(w)}）に更新しました` : '';
    } catch (e) {
      if (/ログインが切れました/.test(e.message)) throw e;
      return `。共有用ファイルはつまずきました（${e.message}）`;
    }
  };
  if (!payload) { toast(`${shortStamp(from)} から後に解いた問題はまだありません${syncNote}${await saveKaori()}`, 6000); return; }
  const name = sinceFileName(from, to);
  const { where } = await driveWrite(name, JSON.stringify(payload), false);
  markCut(from, to);
  const kaoriNote = await saveKaori();
  toast(`${shortStamp(from)}〜${shortStamp(to)} の解答（${payloadCount(payload)}）を「${where}」に保存しました：${name}${syncNote}${kaoriNote}`, 9000);
  if (drive.files) drive.files = await driveList();
  setTimeout(() => { if (document.getElementById('since')) viewSettings(); }, 0);
}

// 今日の解答だけ（history-v1、scope: 'day'）を「denken3-today-日付.json」に保存する。同じ日は上書き。
async function driveSaveToday() {
  await store.flush();
  let syncNote = '';
  try {
    const r = await driveSync();
    if (r.imported) syncNote = `。もう 1 台の記録を ${r.imported}件取り込みました`;
  } catch (e) {
    if (/ログインが切れました/.test(e.message)) throw e;
    syncNote = `。記録をそろえるのはつまずきました（${e.message}）`;
  }
  const payload = todayPayload();
  if (!payload) { toast('今日はまだ解いた問題がありません'); return; }
  const name = todayFileName();
  const old = (await driveFindIds(name))[0];
  if (old) driveMergeInto(payload, await driveReadAnswers(old), (h) => localDay(h.at) === payload.date);
  const { where } = await driveWrite(name, JSON.stringify(payload), true);
  let kaoriNote = '';
  if (store.d.ui.kaoriFileId) {
    try {
      const w = await driveSaveKaori();
      if (w) kaoriNote = `。共有用ファイルも直近7日（${payloadCount(w)}）に更新しました`;
    } catch (e) {
      if (/ログインが切れました/.test(e.message)) throw e;
      kaoriNote = `。共有用ファイルはつまずきました（${e.message}）`;
    }
  }
  toast(`今日の解答（${payloadCount(payload)}）を「${where}」に保存しました${syncNote}${kaoriNote}`, 8000);
  if (drive.files) drive.files = await driveList();
  setTimeout(() => { if (document.getElementById('since')) viewSettings(); }, 0);
}

/* ---------- 解き終わるたびに自動で送る（v1.37.0） ----------
   やることは「記録をそろえる」と同じ（同期ファイル・共有用ファイル）＋端末の控え。
   Google のログインは約 1 時間で切れ、アプリを開き直すと無くなる（トークンは保存しない）。そのため：
   - 演習が終わったとき（押した流れの中）：ログインがなければ、閉じるだけのログイン画面を一度出してから送る
   - 1 問答えたとき：ログインが生きていれば送る（v1.37.1。終わってすぐほかのアプリに移ると、最後にまとめて送るのでは間に合わないため）
   - 途中で問題の画面を離れた・電波が戻った・アプリに戻ってきたとき：ログインが生きているときだけ送る
   - 送れなかったとき：黙らずに、終わった画面とトップに「まだ送っていない解答 N件」と理由、送るボタンを出す
   ログイン画面が閉じられた・止められたら、アプリを開き直すまで自動では出さない（drive.autoHold）。 */
const driveLinked = () => !!store.d.ui.lastSync; // 一度でも Drive とそろえた端末か
const driveAutoOn = () => store.d.ui.autoSend !== false && driveLinked();
let driveWarmed = false;
// ログイン画面をすぐ出せるように、先に読み込んでおく
function driveWarm() {
  if (driveWarmed || navigator.onLine === false) return;
  driveWarmed = true;
  driveLoadGis().catch(() => { driveWarmed = false; });
}
async function driveAuto({ ask = false, hand = false } = {}) {
  if (store.readFailed || drive.busy) return;
  if (!hand && (!driveAutoOn() || !(driveUnsent() || driveKaoriLag()))) return;
  clearTimeout(drive.retry);
  if (navigator.onLine === false) { drive.autoErr = 'いまは電波がありません。つながったら送ります'; driveAutoPaint(); return; }
  let login = null;
  if (!driveSignedIn()) {
    if (!hand && (!ask || drive.autoHold)) { driveAutoPaint(); return; }
    login = driveToken(true); login.catch(() => {});
  }
  drive.busy = 'Drive に送っています…'; drive.area = 'auto'; drive.err = ''; drive.autoErr = ''; drive.autoNote = ''; driveRefresh();
  try {
    if (login) await login;
    // 共有用ファイルは、同期ファイルの見直し（数秒待つ）より先に書く。つまずいても driveKaoriLag に残るので、あとでやり直す
    const kaori = async () => {
      try { await driveSaveKaori(); } catch (e) { if (/ログインが切れました/.test(e.message)) throw e; drive.autoNote = `共有用ファイルはつまずきました（${driveErrText(e)}）`; }
    };
    if (hand || driveUnsent()) await driveSync(kaori); else await kaori();
    drive.autoHold = false;
    try { await driveSaveKeep(); } catch (e) { if (/ログインが切れました/.test(e.message)) throw e; drive.autoNote = drive.autoNote || `ブックマークなどの控えはつまずきました（${driveErrText(e)}）`; }
  } catch (e) {
    drive.autoErr = driveErrText(e);
    if (login) drive.autoHold = true;
  }
  drive.busy = '';
  driveRefresh();
  if (!drive.autoErr) drivePlanSoon();
  if (!drive.autoErr && driveUnsent() && driveSignedIn()) { await driveAuto(); return; } // 送っているあいだに解いた分
  // 届かなかった分は、画面を開いているあいだに少し待って 1 回ずつやり直す。閉じていれば、戻ってきたときに送る（v1.37.1）
  if ((driveUnsent() || driveKaoriLag()) && driveSignedIn() && document.visibilityState !== 'hidden') {
    drive.retry = setTimeout(() => { if (document.visibilityState !== 'hidden') driveAuto(); }, drive.retryWait);
    drive.retryWait = Math.min(drive.retryWait * 2, 300000);
  } else if (!driveUnsent() && !driveKaoriLag()) drive.retryWait = 5000;
}
// 1 問答えたあと、少し待って送る（続けて押した分をまとめる。ログイン画面は出さない。v1.37.1）
function driveSoon() {
  clearTimeout(drive.soon);
  drive.soon = setTimeout(() => { driveAuto(); }, drive.soonWait);
}
function driveAutoSlot(place) { return `<div class="auto" data-slot="auto" data-place="${place}">${driveAutoHTML(place)}</div>`; }
function driveAutoPaint() { document.querySelectorAll('[data-slot="auto"]').forEach((el) => { el.innerHTML = driveAutoHTML(el.dataset.place); }); }
function driveAutoHTML(place) {
  if (!store.d || store.readFailed) return '';
  const ui = store.d.ui;
  const n = driveUnsent();
  if (drive.busy && drive.area === 'auto') return `<p class="drive-busy">${esc(drive.busy)}</p>`;
  if (!driveLinked()) {
    if (!n) return '';
    return `<p class="auto-ng">この端末の解答 ${n}件は、まだ Drive に送っていません。${drive.autoErr ? esc(drive.autoErr) : '一度送ると、次からは解き終わるたびに自動で送ります。'}</p>
      <button class="btn block" data-drive="auto" ${drive.busy ? 'disabled' : ''}>${I.upload}Drive に送る</button>`;
  }
  if (n) {
    if (ui.autoSend === false && place !== 'home') return '';
    return `<p class="auto-ng">まだ Drive に送っていない解答が ${n}件あります。${esc(drive.autoErr)}</p>
      <button class="btn block" data-drive="auto" ${drive.busy ? 'disabled' : ''}>${I.upload}いま送る</button>`;
  }
  const lag = driveKaoriLag();
  if (lag) {
    return `<p class="auto-ng">かおりが読む共有用ファイルに、まだ ${lag}件 入っていません。${esc(drive.autoNote || drive.autoErr)}</p>
      <button class="btn block" data-drive="auto" ${drive.busy ? 'disabled' : ''}>${I.upload}いま送る</button>`;
  }
  const guard = place === 'home' && typeof keepState !== 'undefined' && (keepState === 'no' || keepState === 'none') ? ' ・ <a href="#/settings">端末の保護：まだ</a>' : '';
  return `<p class="auto-ok">解答は全部 Drive に送ってあります（${driveDate(new Date(ui.lastSync.at).toISOString())}）${guard}</p>${drive.autoNote ? `<p class="auto-ng">${esc(drive.autoNote)}</p>` : ''}`;
}
// 設定の「解き終わったら」に置く切り替え
function driveAutoSetHTML() {
  return `<label class="check"><input type="checkbox" data-drive="auto-on"${store.d.ui.autoSend === false ? '' : ' checked'}> 解き終わるたびに自動で Drive に送る</label>
      <p class="hint">${driveLinked() ? 'アプリを開いて最初に解き終わったときと、1 時間ほどたったあとは、Google の画面が一瞬出ることがあります。送れなかったときは、トップに残りの件数と送るボタンが出ます。' : 'この端末で一度 Drive に送ると、次から自動になります。'}</p>`;
}
document.addEventListener('click', (e) => {
  const el = e.target.closest && e.target.closest('[data-drive]');
  if (!el || drive.busy) return;
  if (el.dataset.drive === 'auto') driveAuto({ hand: true });
  else if (el.dataset.drive === 'plan') driveRun('今日の番号を受け取っています…', drivePlanPull, 'plan');
  else if (el.dataset.drive === 'restore') driveRun('前の記録と問題を戻しています…', driveRestoreAll, 'restore');
});
document.addEventListener('change', (e) => {
  if (!e.target.matches || !e.target.matches('[data-drive="auto-on"]')) return;
  store.d.ui.autoSend = e.target.checked; store.save();
  driveKeepSoon();
  toast(e.target.checked ? '解き終わるたびに自動で送ります' : '自動で送るのをやめました');
});
window.addEventListener('online', () => { if (store.d) { if (!drive.busy) drive.autoErr = ''; driveAutoPaint(); driveAuto(); drivePlanSoon(); } });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && store.d) { driveAuto(); drivePlanSoon(); } });

/* ---------- 今日の番号を受け取る（v1.40.0。画面は plan.js） ----------
   同じ名前のファイルのうち、いちばん新しいものを読む。だれかが共有してきた同じ名前のファイルは読まない（'me' in owners）。
   読めない・見つからないときは、前に受け取ったものを残して、理由を投げる。 */
async function drivePlanPull() {
  const q = encodeURIComponent(`name='${DRIVE_PLAN_NAME}' and 'me' in owners and trashed=false`);
  const r = await (await driveFetch(`drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&pageSize=10`)).json();
  const files = (r.files || []).filter((f) => f.name === DRIVE_PLAN_NAME)
    .sort((a, b) => String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || '')));
  drive.planAt = Date.now();
  if (!files.length) throw new Error(`Drive に「${DRIVE_PLAN_NAME}」がまだありません`);
  const ui = store.d.ui;
  const sig = (f) => `${f.id}|${f.modifiedTime || ''}`;
  if (ui.plan && ui.planFile === sig(files[0])) return false; // もう受け取ってある
  for (const f of files) {
    let plan = null;
    try { plan = planClean(JSON.parse(await (await driveFetch(`drive/v3/files/${encodeURIComponent(f.id)}?alt=media`)).text())); } catch (e) {
      if (!(e instanceof SyntaxError) && !(e && e.status === 404)) throw e; // 作り直している途中で消えた・壊れている → 次に新しいもの
    }
    if (plan) { ui.plan = plan; ui.planFile = sig(f); store.save(); planPaint(); return true; }
  }
  throw new Error(`「${DRIVE_PLAN_NAME}」の中身を読めませんでした。前に受け取った番号をそのまま出しています`);
}
// 静かに受け取る。ログインが生きているときだけ・続けては読まない。だめでも何も出さない（前の番号が残る）
function drivePlanSoon() {
  if (typeof planClean !== 'function' || !store.d || store.readFailed || !driveLinked() || !driveSignedIn() || navigator.onLine === false) return;
  if (Date.now() - drive.planAt < drive.planWait) return;
  drive.planAt = Date.now();
  drivePlanPull().catch(() => {});
}

/* ---------- 端末の控え（回答履歴に入らない記録。v1.37.0） ----------
   v1.40.0 から、自分で決めた設定も入れる：かおりのチャットのアドレス、自動で送るか、アウトプット／インプット。
   科目などの絞り込みは入れない（戻したときに、問題が減ったように見えるため）。
   API キーはここには入れない（同期ファイルだけ）。アドレスも、控えのファイルがだれかと共有されていたら入れない。 */
function driveKeepBody(withUrl = true) {
  const d = store.d;
  const u = d.ui;
  const url = withUrl ? kaoriUrl() : '';
  return {
    bookmarks: d.bookmarks, skips: d.skips, cprog: d.cprog, calcStats: (d.calc && d.calc.stats) || {},
    ui: {
      showKotan: !!u.showKotan, orderText: String(u.orderText || ''),
      ...(url ? { kaoriUrl: url } : {}), ...(u.autoSend === false ? { autoSend: false } : {}), ...(u.mode === 'input' ? { mode: 'input' } : {}),
    },
  };
}
const driveKeepBare = (b) => !b.bookmarks.length && !b.skips.length && !Object.keys(b.cprog).length && !Object.keys(b.calcStats).length;
// 続けて呼ばれても 1 つずつ書く（同じ名前のファイルを 2 つ作らないように）
let driveKeepChain = Promise.resolve();
function driveSaveKeep() {
  const run = driveKeepChain.then(driveWriteKeep);
  driveKeepChain = run.catch(() => {});
  return run;
}
async function driveWriteKeep() {
  const first = driveKeepBody();
  if (driveKeepBare(first) && !first.ui.kaoriUrl && first.ui.autoSend !== false) return; // 空の控えは書かない
  if (JSON.stringify(first) === drive.keepLast) return; // 変わっていなければ書かない
  const me = deviceId();
  const name = `${DRIVE_KEEP_PREFIX}${me}.json`;
  const q = encodeURIComponent(`name='${name}' and 'me' in owners and trashed=false`);
  const old = ((await (await driveFetch(`drive/v3/files?q=${q}&fields=files(id,name,shared)&pageSize=10`)).json()).files || []).filter((f) => f.name === name);
  const body = driveKeepBody(!old.some((f) => f.shared === true));
  if (driveKeepBare(body) && old.length) {
    // 記録が空で設定だけあるとき：前の控えのブックマークなどを、空で上書きしない
    const j = await (await driveFetch(`drive/v3/files/${encodeURIComponent(old[0].id)}?alt=media`)).json();
    if (j && j.format === 'denken3-drill/keep-v1' && j.data) Object.assign(body, j.data, { ui: body.ui });
  }
  const text = () => JSON.stringify({ format: 'denken3-drill/keep-v1', app: APP_VERSION, device: me, exportedAt: new Date().toISOString(), data: body });
  const { id } = await driveWrite(name, text(), true);
  if (!old.length && id && body.ui.kaoriUrl) {
    // 初めて作った控えが、フォルダの共有を引きついでいたら、アドレスを抜いて書き直す
    const f = await (await driveFetch(`drive/v3/files/${encodeURIComponent(id)}?fields=shared`)).json();
    if (f.shared === true) { delete body.ui.kaoriUrl; await drivePatch(id, text()); }
  }
  drive.keepLast = JSON.stringify(first);
}
// 設定を変えたとき：ログインが生きていれば、すぐ控える。無ければ、次に送るときに一緒に入る
function driveKeepSoon() {
  if (!driveLinked() || !driveSignedIn() || drive.busy || navigator.onLine === false) return;
  driveSaveKeep().catch(() => {});
}
// 控えにある設定を、この端末でまだ決めていないものだけに入れる。戻した設定の名前を返す
function driveRestoreUi(list) {
  const ui = store.d.ui;
  const got = [];
  // アドレスは、入れてあるいちばん新しい控えから（もう 1 台の控えに無くても戻るように）。ほかは、いちばん新しい控えのもの
  const url = list.map((x) => cleanKaoriUrl(x.kaoriUrl)).find(Boolean);
  if (url && !kaoriUrl() && setKaoriUrl(url)) got.push('かおりのチャットのアドレス');
  const u = list[0] || {};
  if (u.autoSend === false && ui.autoSend === undefined) { ui.autoSend = false; got.push('「自動で送らない」'); }
  if (u.mode === 'input' && ui.mode === 'output') { ui.mode = 'input'; got.push('インプットの画面'); }
  if (u.showKotan && !ui.showKotan) { ui.showKotan = true; got.push('工担 2デジの表示'); }
  if (u.orderText && !ui.orderText) { ui.orderText = String(u.orderText).slice(0, 5000); got.push('出題リスト'); }
  return got;
}
// 全部の端末の控えを合わせて足す。この端末にあるものは消さない。{ n: 戻した件数, ui: 戻した設定の名前 } を返す
async function driveRestoreKeep() {
  const q = encodeURIComponent(`name contains '${DRIVE_KEEP_PREFIX}' and 'me' in owners and trashed=false`);
  const r = await (await driveFetch(`drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&pageSize=20`)).json();
  const files = (r.files || []).filter((f) => String(f.name).startsWith(DRIVE_KEEP_PREFIX))
    .sort((a, b) => String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || '')));
  const d = store.d;
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  const calc = calcData();
  let n = 0;
  const uis = [];
  for (const f of files) {
    const j = await (await driveFetch(`drive/v3/files/${encodeURIComponent(f.id)}?alt=media`)).json();
    if (!j || j.format !== 'denken3-drill/keep-v1') continue;
    const k = obj(j.data);
    (Array.isArray(k.bookmarks) ? k.bookmarks : []).forEach((id) => { if (typeof id === 'string' && !d.bookmarks.includes(id)) { d.bookmarks.push(id); n += 1; } });
    const have = new Set(d.skips.map((h) => `${h.id}|${h.at}`));
    (Array.isArray(k.skips) ? k.skips : []).forEach((h) => { if (h && typeof h.id === 'string' && Number.isFinite(h.at) && !have.has(`${h.id}|${h.at}`)) { have.add(`${h.id}|${h.at}`); d.skips.push(h); n += 1; } });
    // 正誤の数は、たくさん解いたほうの端末のものを使う（足すと二重になるため）
    [[d.cprog, k.cprog], [calc.stats, k.calcStats]].forEach(([to, from]) => Object.entries(obj(from)).forEach(([id, p]) => {
      if (p && Number(p.n) > 0 && !(to[id] && Number(to[id].n) >= Number(p.n))) { to[id] = p; n += 1; }
    }));
    uis.push(obj(k.ui)); // 新しい順
  }
  d.skips.sort((a, b) => a.at - b.at);
  return { n, ui: driveRestoreUi(uis) };
}

/* ---------- 空の端末を 1 回で戻す（v1.37.0） ----------
   記録（同期ファイル）→ 端末の控え → キー（同期ファイルに入っている）→ 問題（まとめパック全部）の順に、Drive から読むだけ。
   Drive のファイルには何も書かない。足すだけなので、途中で止まっても、もう一度押せば続きから入る。 */
function driveRestoreHTML() {
  const res = drive.restore;
  const rows = res ? `<ul class="restore-rows">${res.rows.map(([ok, name, text]) => `<li class="${ok ? 'ok' : 'ng'}"><b>${esc(name)}</b>${esc(text)}</li>`).join('')}</ul>` : '';
  if (!isBlank()) return res ? `<div class="callout" id="restore"><p><b>戻しました。</b></p>${rows}</div>` : '';
  driveWarm();
  const again = !!store.d.ui.restorePending;
  return `<div class="callout" id="restore">
      <p><b>${again ? '戻している途中です。' : 'この端末には、まだ記録がありません。'}</b>${again ? 'もう一度押すと、残りを続きから入れます。' : '前に使っていたなら、Drive に送ってある記録・設定・キー・問題を 1 回で戻せます。'}</p>
      ${rows}
      <button class="btn primary block" data-drive="restore" ${drive.busy ? 'disabled' : ''}>${I.download}${again ? '続きから戻す' : 'Drive から全部戻す'}</button>
      ${driveStatusHTML('restore')}
      <p class="fine left">Google の画面では、前と同じアカウントを選んでください。いつもと違うブラウザやアイコンで開いたときも、ここは空に見えます。</p>
    </div>`;
}
async function driveRestoreAll() {
  if (store.readFailed) throw new Error('この端末の記録を読めていません。アプリを閉じて開き直してください');
  const ui = store.d.ui;
  const rows = [];
  const lost = (e) => /ログインが切れました/.test(e.message);
  const step = (t) => { drive.busy = t; driveRefresh(); };
  drive.restore = null;
  // 1. 記録（読むだけ）。読めないファイルがあっても、ほかは続ける
  step('記録を戻しています…');
  const hadKey = !!ui.pickerKey;
  let remote = driveRecs(); let bad = '';
  const none = () => !remote.history.length && !remote.calcLog.length;
  const files = await driveSyncFiles();
  for (const f of files) {
    try { remote = driveJoin(remote, await driveSyncRead(f.id)); } catch (e) { if (lost(e)) throw e; bad = driveErrText(e); }
  }
  if (none()) for (const id of await driveFindIds(DRIVE_HISTORY_NAME)) remote = driveJoin(remote, await driveReadAnswers(id));
  drive.files = await driveList();
  if (!files.length && none() && !drive.files.some(driveIsPack)) {
    drive.token = ''; // 次に押したとき、アカウントを選び直せるように
    throw new Error('この Google アカウントの Drive には、前の記録も問題も見つかりませんでした。もう一度押して、前と同じアカウントを選んでください');
  }
  ui.restorePending = true; // ここから先で止まったら「続きから」を出す
  delete ui.historyClearedAt; // 「すべて消す」のあとでも、自分で戻すと決めたので取り込む
  const n = applyImported(remote.history, remote.calcLog);
  if (!Number(ui.sentUpTo)) ui.sentUpTo = 1; // 戻す前にこの端末で解いた分は「まだ送っていない」のまま
  if (!Number(ui.cutAt)) ui.cutAt = Date.now() + 1; // 戻した分を「新しい解答」に数えない
  const dev = new Set(remote.history.concat(remote.calcLog).map((h) => h && h.device).filter(Boolean)).size;
  ui.lastSync = { at: Date.now(), imported: n, count: remote.history.length, devices: dev };
  ui.syncBackup = ui.syncBackup || '復旧';
  store.save();
  if (!(await store.flush())) throw new Error('この端末に保存できませんでした。空き容量を確かめて、もう一度押してください');
  rows.push(bad ? [false, '記録', `読めないファイルがありました（${bad}）${n ? `。${n}件は戻しました` : ''}`]
    : !none() ? [true, '記録', n ? `解答 ${n}件（${dev || 1}台分）を戻しました` : '全部そろっています']
      : [false, '記録', 'Drive に送った解答は見つかりませんでした']);
  let left = !!bad;
  // 2. ブックマークなど
  try {
    const k = await driveRestoreKeep();
    if (k.n) rows.push([true, 'ブックマーク・カード・計算練習', `${k.n}件を戻しました`]);
    if (k.ui.length) rows.push([true, '設定', `${k.ui.join('・')}を戻しました`]);
  } catch (e) { if (lost(e)) throw e; left = true; rows.push([false, 'ブックマーク・カード・計算練習・設定', driveErrText(e)]); }
  // 3. キー。中身は画面に出さない
  rows.push(ui.pickerKey ? [true, 'キー', hadKey ? 'もう入っています' : '戻しました']
    : [false, 'キー', 'Drive に控えがありませんでした。設定の「API キーを貼る」に、もう一度貼ってください']);
  // 4. 問題
  step('問題を戻しています…');
  const p = await driveGetAll();
  if (p.bad.length) left = true;
  rows.push(p.bad.length ? [false, '問題', `${p.done}個のパックを入れました。入らなかったもの：${p.bad.join('、')}`]
    : p.packs ? [true, '問題', `${allQ().length}問がそろいました`] : [false, '問題', 'Drive にまとめパックが見つかりませんでした']);
  // 5. 今日の番号。無くても、戻せなかったとは数えない（v1.40.0）
  try { await drivePlanPull(); rows.push([true, '今日の番号', '受け取りました']); } catch (e) { if (lost(e)) throw e; }
  if (!left) delete ui.restorePending;
  store.save(); await store.flush();
  drive.restore = { rows };
  toast(left ? '戻せなかったものがあります。もう一度押すと続きから入れます' : '記録と問題を戻しました', 5000);
  setTimeout(() => { if (!location.hash.replace(/^#\/?/, '')) viewHome(); }, 0);
}
