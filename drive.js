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

const drive = { token: '', exp: 0, asking: null, files: null, busy: '', err: '', folderId: '', saveFolderId: '', mainDenied: false };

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
function driveKind(name) { return /history|today|回答/i.test(name) ? '回答履歴' : /backup/i.test(name) ? 'バックアップ' : /pack|パック/i.test(name) ? 'まとめパック' : '問題ファイル'; }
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
  // ログインがまだなら、押した直後（ほかの処理を待つ前）にログイン画面を出す。
  // 先に端末への保存などを待つと、iPad の Safari ではログイン画面が止められることがある。
  let login = null;
  if (!driveSignedIn()) { login = driveToken(); login.catch(() => {}); }
  drive.busy = label; drive.err = ''; driveRefresh();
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
  const b = document.querySelector('[data-drive="sync"]');
  if (!b) return;
  b.addEventListener('click', () => {
    if (drive.busy) return;
    driveRun('もう 1 台の記録とそろえています…', async () => {
      const r = await driveSync();
      toast(`そろえました：取り込み ${r.imported}件（Drive の記録 ${r.count}件、${r.devices}台分）`, 6000);
      setTimeout(() => { if (document.getElementById('sync')) viewSettings(); }, 0);
    });
  });
}
function driveSyncHTML() {
  const ls = store.d.ui.lastSync;
  const mine = (Array.isArray(store.d.history) ? store.d.history : []).length;
  return `<section class="section" id="sync">
      <h2>スマホとタブの記録をそろえる</h2>
      <p>Google Drive を通して、もう 1 台の端末で解いた記録（正誤・苦手克服・回答履歴）をこの端末に取り込み、この端末の分も渡します。両方の端末で、解き終わったら押してください。「今日の解答を共有」の「Drive に保存」でも一緒にそろえます。</p>
      <button class="btn primary block" data-drive="sync" ${drive.busy ? 'disabled' : ''}>${I.upload}記録をそろえる</button>
      <p class="fine">足すだけで消さないので、何度押しても、どちらの端末から先に押しても大丈夫です。2 台でほぼ同時に押すと、片方の分が次に押すまで届かないことがあります。Drive の「${DRIVE_SYNC_NAME}」は共有しません。初めて押すときは、この端末のデータを先に Drive にバックアップします。</p>
      <p class="fine">この端末の印：${esc(deviceId())} ・ 回答履歴 ${mine}件${ls ? ` ・ 最後にそろえた：${driveDate(new Date(ls.at).toISOString())}（取り込み ${ls.imported}件、${ls.devices}台分）` : ''}</p>
    </section>`;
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
  toast(`今日の解答（${payload.count}件）を「${where}」に保存しました${syncNote}`, 7000);
  if (drive.files) drive.files = await driveList();
  setTimeout(() => { if (document.getElementById('today')) viewSettings(); }, 0);
}
