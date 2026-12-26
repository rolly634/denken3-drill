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

const drive = { token: '', exp: 0, asking: null, files: null, note: [], busy: '', err: '', area: 'import', folderId: '', saveFolderId: '', mainDenied: false };

function driveLoadGis() {
  return new Promise((resolve, reject) => {
    if (window.google && google.accounts && google.accounts.oauth2) { resolve(); return; }
    let s = document.getElementById('gis-script');
    if (!s) {
      s = document.createElement('script');
      s.id = 'gis-script'; s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      document.head.appendChild(s);
    }
    s.addEventListener('load', () => resolve(), { once: true });
    s.addEventListener('error', () => reject(new Error('Google のログインを読み込めませんでした（通信を確認してね）')), { once: true });
  });
}

// ボタンを押した流れの中でログイン画面を出す（先に読み込んでおかないと、ポップアップが止められることがある）
// ログイン中（ポップアップを出している間）は同じ約束を返す。2 つ目のログイン画面を出さない。
// ログイン画面から 2 分戻ってこなければ、止まったままにせず理由を知らせる。
const DRIVE_LOGIN_WAIT = 120000;
function driveSignedIn() { return !!(drive.token && Date.now() < drive.exp - 60000); }
function driveToken() {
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
    tc.requestAccessToken();
  });
  const p = (window.google && google.accounts && google.accounts.oauth2) ? ask() : driveLoadGis().then(ask);
  drive.asking = p;
  const done = () => { if (drive.asking === p) drive.asking = null; };
  p.then(done, done);
  return p;
}

async function driveFetch(path, opt = {}) {
  const t = await driveToken();
  const res = await fetch(DRIVE_API + path, Object.assign({}, opt, { headers: Object.assign({ Authorization: `Bearer ${t}` }, opt.headers || {}) }));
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
function driveKind(name) { return /history|today|new-|回答/i.test(name) ? '回答履歴' : /backup/i.test(name) ? 'バックアップ' : /pack|パック/i.test(name) ? 'まとめパック' : '問題ファイル'; }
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
  if (!todo.length) { drive.note = ['新しく取り込むものはありません。全部いちばん新しい版です。']; toast(drive.note[0]); return; }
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
      bad.push(`${f.name}：${e.message}`);
    }
  }
  drive.note = [`${done}個のパックを取り込みました`, ...[...sum.values()].map(importLine), ...bad.map((t) => `入れられませんでした：${t}`)];
  toast(bad.length ? `${done}個を取り込みました。${bad.length}個は入れられませんでした` : drive.note[0], 5000);
  setTimeout(() => { if (document.getElementById('import')) viewSettings(); }, 0); // 問題数の表示を更新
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
  // ほかの欄の Drive のボタンも、作業中は押せないようにする
  document.querySelectorAll('[data-drive], [data-act="drive-since"], [data-act="drive-today"]').forEach((el) => {
    if (el.tagName === 'BUTTON' && el.dataset.drive !== 'save-key') el.disabled = !!drive.busy;
  });
}

async function driveRun(label, fn, area = 'import') {
  // ログインがまだなら、押した直後（ほかの処理を待つ前）にログイン画面を出す。
  // 先に端末への保存などを待つと、iPad の Safari ではログイン画面が止められることがある。
  let login = null;
  if (!driveSignedIn()) { login = driveToken(); login.catch(() => {}); }
  drive.busy = label; drive.err = ''; drive.area = area; driveRefresh();
  toast(login ? `Google のログイン画面でアカウントを選んでください。そのあと${label.replace(/…$/, '')}` : label);
  try { if (login) await login; await fn(); } catch (e) {
    drive.err = e.message || String(e);
    toast(`保存・読み込みできませんでした：${drive.err}`, 8000); // 失敗はボタンの近くでも見えるように
  }
  drive.busy = '';
  driveRefresh();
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
  return driveFetch(`upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media&fields=id`, {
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
    const q = encodeURIComponent(`name='${name}' and '${fid}' in parents and trashed=false`);
    const r = await (await driveFetch(`drive/v3/files?q=${q}&fields=files(id,modifiedTime)&orderBy=modifiedTime desc&pageSize=10`)).json();
    found.push(...(r.files || []));
  }
  return found.sort((a, b) => String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || ''))).map((f) => f.id);
}
// Drive にある解答ファイル（history-v1）の中身を読む。読めなければ空。
async function driveReadAnswers(id) {
  try {
    const j = await (await driveFetch(`drive/v3/files/${encodeURIComponent(id)}?alt=media`)).json();
    return Array.isArray(j && j.history) ? j.history : [];
  } catch (e) {
    if (/ログインが切れました/.test(e.message)) throw e;
    return [];
  }
}
// 先に Drive の中身を読んで、別の端末の解答と合わせてから書く。ほぼ同時に 2 台で保存すると片方が消えることはある。
function driveMergeInto(payload, remote, keep) {
  payload.history = mergeAnswers(remote, payload.history, keep);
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
   それでも 2 台がほぼ同時に書くと、片方の分がファイルから抜けることはある（その端末には残っていて、次にそろえたときに入る）。
   それぞれの端末で初めてそろえる前に、その端末のデータを丸ごと Drive にバックアップする。 */
async function driveSyncFiles() {
  const q = encodeURIComponent(`name='${DRIVE_SYNC_NAME}' and trashed=false`);
  const r = await (await driveFetch(`drive/v3/files?q=${q}&fields=files(id,name,createdTime,version)&orderBy=createdTime&pageSize=10`)).json();
  return (r.files || []).filter((f) => f.name === DRIVE_SYNC_NAME)
    .sort((a, b) => String(a.createdTime || '').localeCompare(String(b.createdTime || '')));
}
async function driveSyncRead(id) {
  const j = await (await driveFetch(`drive/v3/files/${encodeURIComponent(id)}?alt=media`)).json();
  if (!j || !Array.isArray(j.history)) throw new Error('同期ファイルの中身を読めませんでした（壊さないよう、書き込みはやめました）');
  // もう 1 台で選んだ共有用ファイルを、この端末でも使う（選び直さなくてよい）
  if (j.kaoriFileId && typeof j.kaoriFileId === 'string' && !store.d.ui.kaoriFileId) {
    store.d.ui.kaoriFileId = j.kaoriFileId;
    store.d.ui.kaoriFileName = typeof j.kaoriFileName === 'string' ? j.kaoriFileName.slice(0, 80) : DRIVE_KAORI_NAME;
  }
  if (j.pickerKey && typeof j.pickerKey === 'string' && !store.d.ui.pickerKey) store.d.ui.pickerKey = j.pickerKey.slice(0, 100);
  return j.history;
}
async function driveSyncVersion(id) {
  const j = await (await driveFetch(`drive/v3/files/${encodeURIComponent(id)}?fields=version`)).json();
  return String(j.version || '');
}
function syncPayload(remote) {
  const history = mergeAnswers(remote, answersOnly(Array.isArray(store.d.history) ? store.d.history : []), () => true);
  return {
    format: 'denken3-drill/sync-v1',
    app: APP_VERSION,
    exportedAt: new Date().toISOString(),
    devices: [...new Set(history.map((h) => h.device).filter(Boolean))],
    ...(store.d.ui.pickerKey ? { pickerKey: store.d.ui.pickerKey } : {}),
    ...(store.d.ui.kaoriFileId ? { kaoriFileId: store.d.ui.kaoriFileId, kaoriFileName: store.d.ui.kaoriFileName || DRIVE_KAORI_NAME } : {}),
    count: history.length,
    history,
  };
}
async function driveSync() {
  await store.flush();
  const ui = store.d.ui;
  const me = deviceId();
  try { await driveStopShare(); } catch (e) { if (/ログインが切れました/.test(e.message)) throw e; }
  // 初めてのときは、先にこの端末のデータを丸ごとバックアップ（Drive の一覧から「取り込む」で戻せる）
  if (!ui.syncBackup) {
    const d = new Date();
    const name = `denken3-backup-同期前-${me}-${driveStamp(d)}.json`;
    await driveWrite(name, driveBackupBody(d), false);
    ui.syncBackup = name; store.save();
  }
  let imported = 0;
  let payload = null;
  let target = '';
  for (let tryNo = 0; ; tryNo++) {
    const files = await driveSyncFiles();
    target = files.length ? files[0].id : '';
    const before = files.length ? String(files[0].version || '') : '';
    // 同じ名前のファイルが 2 つ以上できていたら（2 台がほぼ同時に初めて作ったとき）、全部読んで合わせ、いちばん古いものに書く
    let remote = [];
    for (const f of files) remote = remote.concat(await driveSyncRead(f.id));
    imported += applyImported(remote);
    payload = syncPayload(remote);
    if (!target) break;
    if (tryNo >= 2 || (await driveSyncVersion(target)) === before) break; // 間に別の端末が書いていたら読み直す
  }
  const body = JSON.stringify(payload);
  if (target) await drivePatch(target, body);
  else target = (await driveWrite(DRIVE_SYNC_NAME, body, true)).id;
  ui.syncFileId = target || ui.syncFileId || '';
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
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(v)) { toast('キーの形が違うようです（英数字の長い文字列を、そのまま貼ってね）'); return; }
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
        try { const w = await driveSaveKaori(); if (w) k = `。共有用ファイルも直近7日（${w.count}件）に更新`; } catch (e) {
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
  toast(`「${ui.kaoriFileName}」に直近7日（${week ? week.count : 0}件）を書きました${other}`, 7000);
  setTimeout(() => { if (document.getElementById('sync')) viewSettings(); }, 0);
}
// 選んだファイルに、直近7日の解答（番号・選んだ符号・正誤・時刻）を、読んで合わせてから上書きする。
async function driveSaveKaori() {
  const ui = store.d.ui;
  if (!ui.kaoriFileId) return null;
  const payload = weekPayload();
  if (!payload) return null;
  const from = weekStart();
  driveMergeInto(payload, await driveReadAnswers(ui.kaoriFileId), (h) => h.at >= from);
  try {
    await drivePatch(ui.kaoriFileId, JSON.stringify(payload));
  } catch (e) {
    if (driveDenied(e)) {
      throw new Error(`「${ui.kaoriFileName || DRIVE_KAORI_NAME}」に書けませんでした。この端末で「共有ファイルを選ぶ」を押して、もう一度選んでください`);
    }
    throw e;
  }
  ui.lastKaori = Date.now(); store.save();
  return payload;
}

// 回答履歴（history-v1）を Drive の決まった名前のファイルに保存する。
async function driveSaveHistory() {
  await store.flush();
  const payload = historyPayload();
  if (!payload) { toast('まだ回答履歴がありません'); return; }
  const { where } = await driveWrite(DRIVE_HISTORY_NAME, JSON.stringify(payload), true);
  store.d.ui.lastHistoryDrive = Date.now(); store.save();
  toast(`回答履歴（${payload.count}件）を Drive の「${where}」に保存しました：${DRIVE_HISTORY_NAME}`, 5000);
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
      return w ? `。共有用ファイルも直近7日（${w.count}件）に更新しました` : '';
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
  toast(`${shortStamp(from)}〜${shortStamp(to)} の解答（${payload.count}件）を「${where}」に保存しました：${name}${syncNote}${kaoriNote}`, 9000);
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
      if (w) kaoriNote = `。共有用ファイルも直近7日（${w.count}件）に更新しました`;
    } catch (e) {
      if (/ログインが切れました/.test(e.message)) throw e;
      kaoriNote = `。共有用ファイルはつまずきました（${e.message}）`;
    }
  }
  toast(`今日の解答（${payload.count}件）を「${where}」に保存しました${syncNote}${kaoriNote}`, 8000);
  if (drive.files) drive.files = await driveList();
  setTimeout(() => { if (document.getElementById('since')) viewSettings(); }, 0);
}
