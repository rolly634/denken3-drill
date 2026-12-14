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
// 直近7日の解答を入れる共有ファイル。これだけ「リンクを知っている人は見られる」にする（中身は回答だけ）。
const DRIVE_SHARE_NAME = 'denken3-回答_最新.json';

const drive = { token: '', exp: 0, files: null, busy: '', err: '', folderId: '', saveFolderId: '', mainDenied: false };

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
function driveToken() {
  if (drive.token && Date.now() < drive.exp - 60000) return Promise.resolve(drive.token);
  const ask = () => new Promise((resolve, reject) => {
    const tc = google.accounts.oauth2.initTokenClient({
      client_id: DRIVE_CLIENT_ID,
      scope: DRIVE_SCOPE,
      callback: (r) => {
        if (r.error) { reject(new Error(r.error_description || r.error)); return; }
        drive.token = r.access_token;
        drive.exp = Date.now() + (Number(r.expires_in) || 3600) * 1000;
        resolve(drive.token);
      },
      error_callback: (e) => reject(new Error(e && e.type === 'popup_closed' ? 'ログインを閉じました' : 'ログインできませんでした（ポップアップを許可してね）')),
    });
    tc.requestAccessToken();
  });
  if (window.google && google.accounts && google.accounts.oauth2) return ask();
  return driveLoadGis().then(ask);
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
  const r = await (await driveFetch(`drive/v3/files?q=${q}&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime desc&pageSize=50`)).json();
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
function driveKind(name) { return /history|today/i.test(name) ? '回答履歴' : /backup/i.test(name) ? 'バックアップ' : /pack|パック/i.test(name) ? 'まとめパック' : '問題ファイル'; }
function driveDate(iso) { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }

function driveBoxHTML() {
  const lp = store.d.ui.lastPack;
  let list = '';
  if (drive.files) {
    list = drive.files.length
      ? `<ul class="drive-list">${drive.files.map((f) => {
        const isNew = driveKind(f.name) === 'まとめパック' && (!lp || new Date(f.modifiedTime).getTime() > lp.at);
        return `<li><div class="drive-f"><b>${esc(f.name)}</b><span>${esc(driveKind(f.name))} ・ ${driveDate(f.modifiedTime)}${f.size ? ` ・ ${fmtBytes(Number(f.size))}` : ''}${isNew ? ' ・ <em>新しい版</em>' : ''}</span></div>
          ${driveKind(f.name) === '回答履歴' ? '' : `<button class="btn" data-drive="get" data-id="${esc(f.id)}" data-name="${esc(f.name)}" ${drive.busy ? 'disabled' : ''}>取り込む</button>`}</li>`;
      }).join('')}</ul>`
      : `<p class="fine">Drive の「${DRIVE_FOLDER}」「${DRIVE_SAVE_FOLDER}」フォルダに .json ファイルが見つかりません。</p>`;
  }
  return `${drive.busy ? `<p class="drive-busy">${esc(drive.busy)}</p>` : ''}${drive.err ? `<p class="drive-err">${esc(drive.err)}</p>` : ''}${list}`;
}

function driveSettingsHTML() {
  const lp = store.d.ui.lastPack;
  const hs = store.d.ui.lastHistoryDrive;
  return `<section class="section" id="drive">
      <h2>Google Drive</h2>
      <p>Google でログインして、Drive の「${DRIVE_FOLDER}」フォルダにある問題のまとめパックを取り込めます。「Drive に保存」で、バックアップを同じフォルダに保存できます（そのフォルダに入れられないときは「${DRIVE_SAVE_FOLDER}」フォルダに置きます）。${lp ? `<br>最後に取り込んだパック：${esc(lp.title || '（名前なし）')}（${driveDate(new Date(lp.at).toISOString())}）` : ''}</p>
      <div class="row">
        <button class="btn primary" data-drive="list" ${drive.busy ? 'disabled' : ''}>${I.download}Drive を見る</button>
        <button class="btn" data-drive="backup" ${drive.busy ? 'disabled' : ''}>${I.upload}Drive に保存</button>
      </div>
      <button class="btn block" data-drive="history" ${drive.busy ? 'disabled' : ''}>${I.upload}回答履歴を Drive に保存</button>
      <p class="fine">回答履歴は同じフォルダの「${DRIVE_HISTORY_NAME}」に毎回上書きで保存します（問題文・選択肢文は含みません）。${hs ? `最後に保存：${driveDate(new Date(hs).toISOString())}` : ''}</p>
      <div data-slot="drive">${driveBoxHTML()}</div>
    </section>`;
}

function driveRefresh() {
  const sec = document.getElementById('drive');
  if (!sec) return;
  sec.outerHTML = driveSettingsHTML();
  driveBindSettings();
}

async function driveRun(label, fn) {
  drive.busy = label; drive.err = ''; driveRefresh();
  toast(label); // ボタンが Drive の欄から離れていても、動いていることが分かるように
  try { await fn(); } catch (e) {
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
  sec.querySelector('[data-drive="list"]').addEventListener('click', () => driveRun('Drive を見ています…', async () => { drive.files = await driveList(); }));
  sec.querySelector('[data-drive="backup"]').addEventListener('click', () => driveRun('Drive にバックアップしています…', driveBackup));
  sec.querySelector('[data-drive="history"]').addEventListener('click', () => driveRun('回答履歴を Drive に保存しています…', driveSaveHistory));
  sec.querySelectorAll('[data-drive="get"]').forEach((b) => b.addEventListener('click', () => {
    const { id, name } = b.dataset;
    let text = '';
    driveRun(`「${name}」を読み込んでいます…`, async () => {
      text = await (await driveFetch(`drive/v3/files/${encodeURIComponent(id)}?alt=media`)).text();
    }).then(() => {
      if (!text) return;
      let fmt = '';
      try { fmt = JSON.parse(text).format; } catch (e) { /* importText が知らせる */ }
      if (fmt === 'denken3-drill/backup-v1') restoreBackup(text); else importText(text);
    });
  }));
}

async function driveBackup() {
  await store.flush();
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  const name = `denken3-backup-${stamp}.json`;
  const body = JSON.stringify({ format: 'denken3-drill/backup-v1', app: APP_VERSION, exportedAt: d.toISOString(), data: store.d });
  const { where } = await driveWrite(name, body, false);
  store.d.ui.lastBackup = Date.now(); store.save();
  toast(`Drive の「${where}」に保存しました：${name}`, 5000);
  if (drive.files) drive.files = await driveList();
  setTimeout(() => { if (document.getElementById('drive')) viewSettings(); }, 0); // 「最後のバックアップ」の表示を更新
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

// 直近7日の解答を共有ファイル 1 つに上書きする。ファイルの id はずっと同じにして、リンクが変わらないようにする。
// 初めて作ったときだけ「リンクを知っている人は見られる（検索には出ない）」にする。権限は drive.file のまま
// （アプリが作ったファイルの共有設定は変えられる）。共有するのはこのファイルだけ。
async function driveSaveShare() {
  const payload = weekPayload();
  if (!payload) return null;
  const ui = store.d.ui;
  let id = ui.shareFileId || (await driveFindIds(DRIVE_SHARE_NAME))[0] || '';
  const from = weekStart();
  if (id) driveMergeInto(payload, await driveReadAnswers(id), (h) => h.at >= from);
  const body = JSON.stringify(payload);
  if (id) {
    try { await drivePatch(id, body); } catch (e) {
      if (!driveDenied(e)) throw e;
      id = ''; // 消された・見えなくなった → 作り直す（リンクは変わる）
    }
  }
  if (!id) {
    id = (await driveWrite(DRIVE_SHARE_NAME, body, true)).id;
    if (!id) throw new Error('共有ファイルの id を受け取れませんでした');
  }
  // 別の端末が先に作ったファイルを見つけたときも、その id を覚える（リンクは同じ）
  if (id !== ui.shareFileId) { ui.shareFileId = id; ui.shareReady = false; }
  if (!ui.shareReady) {
    await driveFetch(`drive/v3/files/${encodeURIComponent(id)}/permissions?fields=id`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'anyone', role: 'reader', allowFileDiscovery: false }),
    });
    ui.shareReady = true;
  }
  ui.lastShareDrive = Date.now();
  store.save();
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
}

// 今日の解答だけ（history-v1、scope: 'day'）を「denken3-today-日付.json」に保存する。同じ日は上書き。
async function driveSaveToday() {
  await store.flush();
  const payload = todayPayload();
  if (!payload) { toast('今日はまだ解いた問題がありません'); return; }
  const name = todayFileName();
  const old = (await driveFindIds(name))[0];
  if (old) driveMergeInto(payload, await driveReadAnswers(old), (h) => localDay(h.at) === payload.date);
  const { where } = await driveWrite(name, JSON.stringify(payload), true);
  let week = null;
  try { week = await driveSaveShare(); } catch (e) {
    throw new Error(`今日の分は「${where}」に保存できたけど、共有リンクのファイルでつまずきました：${e.message}`);
  }
  toast(`今日の解答（${payload.count}件）を「${where}」に保存し、共有リンクのファイルも直近7日（${week ? week.count : 0}件）に更新しました`, 6000);
  if (drive.files) drive.files = await driveList();
  setTimeout(() => { if (document.getElementById('today')) viewSettings(); }, 0); // 共有リンクを出す
}
