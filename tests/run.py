"""アプリの自動テスト。ブラウザ（Playwright + Chromium）でアプリを開いて確かめる。

    pip install playwright && python3 -m playwright install chromium
    python3 tests/run.py            # 全部
    python3 tests/run.py store      # 名前に store を含むテストだけ

Chrome を使うときは環境変数 CHROME=/usr/bin/google-chrome。
問題データは tests/fixtures.py の作りものだけを使う（過去問は使わない）。
"""
import functools, http.server, json, os, socketserver, sys, threading, traceback, urllib.parse
from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(__file__))
import fixtures as F

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get("PORT", "8766"))
U = f"http://localhost:{PORT}/"
TESTS = []


def test(fn):
    TESTS.append(fn)
    return fn


def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    h = functools.partial(Quiet, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), h)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


class Page:
    """1 テスト 1 コンテキスト（保存領域もテストごとにまっさら）。"""

    def __init__(self, browser, **kw):
        self.browser = browser
        self.ctx = browser.new_context(viewport={"width": 390, "height": 844}, accept_downloads=True, **kw)
        self.ctx.route("https://accounts.google.com/**", lambda r: r.fulfill(body="", content_type="text/javascript"))
        self.pg = self.ctx.new_page()
        self.errors = []
        self.opened = False
        self.pg.on("pageerror", lambda e: self.errors.append(str(e)))
        self.pg.on("dialog", lambda d: d.accept())

    def open(self, hash="#/"):
        before = self.pg.evaluate("()=>location.href") if self.opened else None
        self.pg.goto(U + hash)
        self.pg.wait_for_function("()=>typeof store!=='undefined' && !!store.d")
        if before == U + hash:
            # 今と同じ画面への goto はページを読み直さない（hashchange も起きない）ので、描き直して今の記録を映す
            self.pg.evaluate("()=>render()")
        self.opened = True
        self.pg.wait_for_timeout(150)

    def js(self, expr, arg=None):
        return self.pg.evaluate(expr, arg)

    def paste(self, text):
        self.open("#/settings")
        self.js("()=>document.querySelector('[data-act=\"import-text\"]').closest('details').open=true")
        self.pg.fill('[data-act="import-text"]', text)
        self.pg.click('[data-act="import-paste"]')
        self.pg.wait_for_timeout(400)

    def click_in(self, sel, **kw):
        """折りたたみ（details）の中のボタンを、たたみを開いてから押す（v1.27.0 で設定の多くを折りたたんだ）。"""
        self.js("(s)=>{ let d=document.querySelector(s); while (d && (d=d.parentElement && d.parentElement.closest('details'))) d.open=true; }", sel)
        self.pg.click(sel, **kw)

    def toast(self):
        return self.pg.inner_text("#toast")

    def counts(self):
        return self.js("()=>[Object.keys(store.d.questions).length, Object.keys(store.d.cards).length, Object.keys(calcData().templates).length]")

    def reload(self):
        self.pg.reload()
        self.pg.wait_for_function("()=>typeof store!=='undefined' && !!store.d")
        self.pg.wait_for_timeout(200)

    def close(self):
        assert not self.errors, f"ページのエラー: {self.errors}"
        self.ctx.close()


# ---------------- 取り込み ----------------
@test
def import_each_format(P):
    P.paste(F.questions_file())
    P.paste(F.cards_file())
    P.paste(F.calc_file())
    assert P.counts() == [4, 1, 1], P.counts()
    # bookmark: true は初回だけ、SVG の script は除去
    assert P.js("()=>store.d.bookmarks") == ["t-q3"]
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q2"]'); P.pg.wait_for_timeout(300)
    assert P.pg.locator("#app svg").count() >= 1
    assert P.pg.locator("#app svg script").count() == 0  # 表示するときに除去


@test
def import_pack(P):
    P.paste(F.pack_file("パックA"))
    assert P.counts() == [4, 1, 1], P.counts()
    assert P.js("()=>store.d.ui.lastPack.title") == "パックA"
    P.paste(F.pack_file("パックB"))  # 同じ id は上書き（増えない）
    assert P.counts() == [4, 1, 1]


@test
def import_rejects_bad(P):
    P.paste("これはJSONではない")
    assert "JSON" in P.toast()
    P.paste(json.dumps({"format": "denken3-drill/backup-v1", "data": {}}))
    assert "バックアップ" in P.toast()
    bad = {"format": "denken3-drill/v1", "questions": [{"id": "x", "subject": "理論", "text": "t", "blanks": [{"choices": ["a", "b"], "answer": 5}]}]}
    P.paste(json.dumps(bad))
    assert P.counts()[0] == 0


# ---------------- 保存 ----------------
@test
def store_migrates_localstorage(P):
    P.open()
    P.js("""async()=>{ store.db.close(); await new Promise(r=>{const q=indexedDB.deleteDatabase('denken3-drill'); q.onsuccess=q.onerror=q.onblocked=()=>r();});
      localStorage.setItem('denken3-drill:v1', JSON.stringify({v:1, questions:{a:{id:'a',subject:'理論',text:'t',blanks:[{choices:['x','y'],answer:0}]}}, bookmarks:['a'], progress:{a:{weak:true}}})); }""")
    P.reload()
    assert P.js("()=>[store.migrated, Object.keys(store.d.questions), store.d.bookmarks, localStorage.getItem('denken3-drill:v1')]") == [True, ["a"], ["a"], None]


@test
def store_survives_quick_reload(P):
    P.paste(F.pack_file())
    P.js("()=>{ store.d.bookmarks.push('t-q1'); store.save(); }")  # 150ms 待たずに閉じる
    P.reload()
    assert "t-q1" in P.js("()=>store.d.bookmarks")
    assert P.counts() == [4, 1, 1]


@test
def backup_export_and_restore(P):
    P.paste(F.pack_file())
    P.js("()=>{ store.d.progress['t-q1']={n:1,ok:0,streak:0,weak:true}; store.save(); }")
    P.open("#/settings")
    with P.pg.expect_download() as dl:
        P.click_in('[data-act="export"]')  # v1.27.0 から「バックアップ」の折りたたみの中
    path = dl.value.path()
    bk = json.load(open(path))
    assert bk["format"] == "denken3-drill/backup-v1" and len(bk["data"]["questions"]) == 4
    P.pg.wait_for_timeout(300)
    assert P.js("()=>!!store.d.ui.lastBackup")
    P.pg.click('[data-act="reset-all"]'); P.pg.wait_for_timeout(400)
    assert P.counts() == [0, 0, 0]
    P.open("#/settings")
    P.pg.set_input_files('[data-act="restore"]', path); P.pg.wait_for_timeout(600)
    P.reload()
    assert P.counts() == [4, 1, 1]
    assert P.js("()=>store.d.progress['t-q1'].weak") is True


@test
def history_export_only(P):
    P.paste(F.pack_file())
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q1"]'); P.pg.wait_for_timeout(300)
    P.js("()=>{ const c=store.d.session.cur; c.picks=[1]; grade(store.d.questions['t-q1']); }")
    P.open("#/settings")
    with P.pg.expect_download() as dl:
        P.click_in('[data-act="export-history"]')
    raw = open(dl.value.path(), encoding="utf-8").read()
    h = json.loads(raw)
    assert h["format"] == "denken3-drill/history-v1" and h["count"] == 1 and h["app"] and h["exportedAt"]
    assert h["history"][0]["id"] == "t-q1" and h["history"][0]["picks"] == [1]
    assert h["history"][0]["ok"] is False and h["history"][0]["results"] == [False]
    # 問題文・選択肢文・解説は含まない（著作物なしで共有できる形）
    assert "抵抗" not in raw and "$V/R$" not in raw and "オームの法則" not in raw
    assert "questions" not in h and "data" not in h


@test
def reset_progress_keeps_data(P):
    P.paste(F.pack_file())
    P.js("()=>{ store.d.progress['t-q1']={n:1,ok:1}; store.d.cprog['t-card1']={n:1}; store.save(); }")
    P.open("#/settings")
    P.pg.click('[data-act="reset-progress"]'); P.pg.wait_for_timeout(300)
    assert P.js("()=>[Object.keys(store.d.progress).length, Object.keys(store.d.cprog).length]") == [0, 0]
    assert P.counts() == [4, 1, 1]


# ---------------- 演習 ----------------
@test
def play_grade_and_weak(P):
    P.paste(F.questions_file())
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q1"]'); P.pg.wait_for_timeout(300)
    assert P.js("()=>store.d.session.cur.id") == "t-q1"
    P.js("()=>{ const c=store.d.session.cur; c.picks=[1]; grade(store.d.questions['t-q1']); }")
    assert P.js("()=>store.d.progress['t-q1'].weak") is True
    for _ in range(2):  # 2 回連続正解で苦手から外れる
        P.js("()=>{ const c=store.d.session.cur; c.graded=false; c.picks=[0]; grade(store.d.questions['t-q1']); }")
    assert P.js("()=>store.d.progress['t-q1'].weak") is False
    hist = P.js("()=>store.d.history")
    assert len(hist) == 3 and hist[0]["id"] == "t-q1" and hist[0]["ok"] is False and hist[0]["picks"] == [1]
    assert hist[-1]["ok"] is True and hist[-1]["results"] == [True] and hist[-1]["at"] > 0


@test
def judge_list_input_and_output(P):
    P.paste(F.questions_file())
    P.js("()=>{ store.d.ui.mode='input'; store.save(); }")
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q4"]'); P.pg.wait_for_timeout(300)
    assert P.pg.locator("[data-judge]").is_hidden()  # 答えを出すまでは隠す
    P.pg.click('[data-act="reveal"] >> nth=0'); P.pg.wait_for_timeout(200)
    assert P.pg.locator("[data-judge] li.ng").count() == 1 and P.pg.locator("[data-judge] li.ok").count() == 2
    assert "アンペア" in P.pg.inner_text("[data-judge] .jf")
    P.js("()=>{ store.d.ui.mode='output'; store.save(); }")
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q1"]'); P.pg.wait_for_timeout(300)
    P.js("()=>{ const c=store.d.session.cur; c.picks=[0]; grade(store.d.questions['t-q1']); }"); P.pg.wait_for_timeout(200)
    assert P.pg.locator("[data-judge]").count() == 0  # 短い選択肢の問題には出さない


@test
def choice_labels_follow_shuffle(P):
    P.paste(F.questions_file())
    P.js("()=>{ store.d.ui.mode='output'; store.save(); }")
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q4"]'); P.pg.wait_for_timeout(300)
    # 画面の並び：ア＝元の 3 番目、イ＝元の 1 番目、ウ＝元の 2 番目（正解・誤りの文）
    P.js("()=>{ const c=store.d.session.cur; c.orders=[[2,0,1]]; c.picks=[1]; grade(store.d.questions['t-q4']); }")
    P.pg.wait_for_timeout(200)
    assert P.pg.inner_text(".choice.is-answer .k") == "ウ"
    assert "答え：ウ" in P.pg.inner_text("#result")
    assert P.pg.locator("[data-judge] .jn").all_inner_texts() == ["ア", "イ", "ウ"]
    rows = P.pg.locator("[data-judge] li").all_inner_texts()
    assert "抵抗の単位" in rows[0] and "電圧の単位" in rows[1] and "電流の単位はオーム" in rows[2], rows
    assert P.pg.locator("[data-judge] li").nth(2).locator(".jf").count() == 1  # 「正しくは」も一緒に動く
    assert P.pg.locator(".explain .cref").all_inner_texts() == ["ウ"]
    ex = P.pg.inner_text(".explain")
    assert "ウ が誤り" in ex and "(2)" not in ex.replace("f(2)", ""), ex
    # 記録は元の並びの番号のまま
    assert P.js("()=>store.d.history[store.d.history.length-1].picks") == [1]
    # インプットモードでも同じ並び
    P.js("()=>{ store.d.ui.mode='input'; store.save(); }")
    P.open("#/play"); P.pg.wait_for_timeout(200)
    P.js("()=>{ const c=store.d.session.cur; c.orders=[[1,2,0]]; c.shown=[true]; store.save(); viewPlay(); }"); P.pg.wait_for_timeout(200)
    assert P.pg.locator(".explain .cref").all_inner_texts() == ["ア"]
    assert "電流の単位はオーム" in P.pg.locator("[data-judge] li").nth(0).inner_text()
    # 選択肢そのものが記号（図の番号など）の問題は、解説の番号を置き換えない
    got = P.js("""()=>relabelRefs('答えは③。', {subject:'工担基礎', blanks:[{choices:['①','②','③','④'], answer:2}]}, [3,2,1,0])""")
    assert got == "答えは③。", got
    got = P.js("""()=>relabelRefs('①が誤り。②③は正しい。', {subject:'工担技術', blanks:[{choices:['x','y','z'], answer:0}]}, [2,0,1])""")
    assert got.replace("\ue000", "").replace("\ue001", "") == "イが誤り。ウ・アは正しい。", got
    got = P.js("""()=>relabelRefs('(1)〜(3) は逆', {subject:'理論', blanks:[{choices:['a','b','c','d','e'], answer:0}]}, [2,4,0,3,1])""")
    assert got.replace("\ue000", "").replace("\ue001", "") == "ア・ウ・オ は逆", got

    # 別の問題（ほかの回）を指す文の番号は置き換えない（v1.29.0）。同じ文の外は今までどおり
    q = "{subject:'理論', source:'T190（R4下 問10）', blanks:[{choices:['a','b','c','d','e'], answer:4}]}"
    got = P.js("(q)=>relabelRefs('よって (5)。\\n（R7 上期・R6 上期は $C=2$ F で波形 (3) が正解だった。比べてみてね）', eval('('+q+')'), [4,3,2,1,0])", q)
    assert got.replace("\ue000", "").replace("\ue001", "") == "よって ア。\n（R7 上期・R6 上期は $C=2$ F で波形 (3) が正解だった。比べてみてね）", got
    got = P.js("(q)=>relabelRefs('R4 下期のこの問題は (2) が正解。前問の (1) とは逆。抵抗 R2 なら (3)。', eval('('+q+')'), [4,3,2,1,0])", q)
    assert got.replace("\ue000", "").replace("\ue001", "") == "R4 下期のこの問題は エ が正解。前問の (1) とは逆。抵抗 R2 なら ウ。", got


@test
def unsure_mark_and_redo(P):
    # 正解のあとに「自信なし △」を付けられる。記録は ok のまま unsure。出し直しは過去問で最後が ✕・△ の問題だけ（v1.29.0）
    def q(i, **kw):
        base = {"id": f"u-q{i}", "subject": "理論", "unit": "出し直しテスト", "source": f"R5上 問{i}", "no": f"T00{i}", "order": i,
                "text": f"出し直しテスト {i} の答えは{{{{1}}}}。", "blanks": [{"label": "1", "choices": ["あ", "い", "う"], "answer": 0}], "explanation": ""}
        base.update(kw); return base
    qs = [q(1), q(2), q(3), q(4, no=None, source="理論 □4", unit="ドリル")]
    for x in qs:
        if x.get("no") is None: x.pop("no")
    P.paste(json.dumps({"format": "denken3-drill/pack-v1", "title": "出し直しテスト", "questions": qs}, ensure_ascii=False))
    P.js("()=>{ store.d.ui.mode='output'; store.save(); }")
    def answer(qid, pick):
        P.open("#/list"); P.pg.click(f'.qrow[data-id="{qid}"]'); P.pg.wait_for_timeout(250)
        P.js("(a)=>{ const c=store.d.session.cur; c.picks=[a[1]]; grade(store.d.questions[a[0]]); }", [qid, pick]); P.pg.wait_for_timeout(150)
    answer("u-q1", 1)                               # ✕
    assert P.pg.locator('[data-act="unsure"]').count() == 0   # 不正解には △ を出さない
    answer("u-q2", 0)                               # ○ → △ を付ける
    assert P.pg.locator('[data-act="unsure"]').count() == 1
    P.pg.click('[data-act="unsure"]'); P.pg.wait_for_timeout(150)
    p = P.js("()=>store.d.progress['u-q2']")
    assert p["last"] == "ok" and p["unsure"] is True and p["weak"] is True and p["streak"] == 0, p
    h = P.js("()=>store.d.history[store.d.history.length-1]")
    assert h["id"] == "u-q2" and h["ok"] is True and h["unsure"] is True, h
    assert "自信なし" in P.pg.inner_text("#result") and P.pg.locator('[data-act="unsure"].on').count() == 1
    P.pg.click('[data-act="unsure"]'); P.pg.wait_for_timeout(150)   # もう一度押すと取り消し
    p = P.js("()=>store.d.progress['u-q2']")
    assert p["unsure"] is False and p["weak"] is False and p["streak"] == 1, p
    assert "unsure" not in P.js("()=>store.d.history[store.d.history.length-1]")
    P.pg.click('[data-act="unsure"]'); P.pg.wait_for_timeout(150)   # 付け直す
    answer("u-q3", 0)                               # ○（△なし）
    answer("u-q4", 1)                               # ドリルの ✕ は出し直しに入らない
    # 書き出し・同期に unsure が乗る（付けていない解答には出さない）
    out = P.js("()=>answersOnly(store.d.history)")
    assert [x.get("unsure") for x in out] == [None, True, None, None], out
    # 一覧の印は △
    P.open("#/list")
    assert P.pg.inner_text('.qrow[data-id="u-q2"] .st') == "△"
    # 苦手克服 → 出し直し
    P.open("#/weak")
    assert P.pg.locator('[data-act="wscope"]').count() == 2
    P.pg.click('[data-act="wscope"][data-v="redo"]'); P.pg.wait_for_timeout(200)
    ids = P.js("()=>[...document.querySelectorAll('.qrow')].map((e)=>e.dataset.id)")
    assert ids == ["u-q1", "u-q2"], ids
    assert P.js("()=>store.d.ui.weakScope") == "redo"
    P.pg.click('[data-act="start"]'); P.pg.wait_for_timeout(200)
    assert P.js("()=>[store.d.session.mode, store.d.session.title, store.d.session.queue]") == ["redo", "出し直し", ["u-q1", "u-q2"]]
    P.js("()=>{ const c=store.d.session.cur; c.picks=[0]; grade(store.d.questions['u-q1']); }")   # ○ で答えると外れる
    P.open("#/weak"); P.pg.wait_for_timeout(150)
    ids = P.js("()=>[...document.querySelectorAll('.qrow')].map((e)=>e.dataset.id)")
    assert ids == ["u-q2"], ids
    P.pg.click('[data-act="wscope"][data-v="all"]'); P.pg.wait_for_timeout(150)
    assert set(P.js("()=>[...document.querySelectorAll('.qrow')].map((e)=>e.dataset.id)")) == {"u-q1", "u-q2", "u-q4"}
    # もう 1 台から △ の解答が届いたら、その問題も出し直しに入る
    n = P.js("()=>applyImported([{id:'u-q3', at: Date.now()+1000, ok:true, unsure:true, picks:[0], results:[true], mode:'list', subject:'理論', device:'dX'}])")
    assert n == 1
    p = P.js("()=>store.d.progress['u-q3']")
    assert p["unsure"] is True and p["weak"] is True and p["streak"] == 0, p
    assert P.js("()=>redoQ().map((q)=>q.id)") == ["u-q2", "u-q3"]


@test
def order_list_and_link(P):
    # 出題リスト（v1.30.0）：かおりの番号の並びを貼ると、その順に 1 問ずつ出す。リンクでも同じ並びで始まる
    def q(i, no, subject="理論", **kw):
        base = {"id": f"o-q{i}", "subject": subject, "unit": "リストテスト", "source": f"R5上 問{i}", "order": i,
                "text": f"リストテスト {i} の答えは{{{{1}}}}。", "blanks": [{"label": "1", "choices": ["あ", "い", "う"], "answer": 0}], "explanation": ""}
        if no: base["no"] = no
        base.update(kw); return base
    qs = [q(1, "T064"), q(2, "T082"), q(3, "T046"), q(4, "E262", subject="電力"), q(5, None, id="gal-ri-005", source="理論 □5", unit="ドリル")]
    P.paste(json.dumps({"format": "denken3-drill/pack-v1", "title": "リストテスト", "questions": qs}, ensure_ascii=False))
    P.js("()=>{ store.d.ui.mode='output'; store.save(); }")
    # 読み方：区切り・書き添え・頭の 0 なし・全角・ドリルの id・見つからない番号
    r = P.js("()=>parseOrder('1. T064（R5上 問3）\\n2) t82, Ｔ０４６ → E262、gal-ri-005・T999 M001')")
    assert r["ids"] == ["o-q1", "o-q2", "o-q3", "o-q4", "gal-ri-005"], r
    assert r["missing"] == ["T999", "M001"], r
    # 画面：ホーム → 出題リスト → 貼る → この順で解く
    P.open("#/")
    assert "出題リスト" in P.pg.inner_text("#app")
    P.open("#/order")
    P.pg.fill('[data-act="otext"]', "T046 T064 T999 E262")
    P.pg.wait_for_timeout(300)
    pv = P.pg.inner_text("#opreview")
    assert "3問" in pv and "T046 → T064 → E262" in pv and "T999" in pv, pv
    P.pg.click('[data-act="ostart"]'); P.pg.wait_for_timeout(300)
    s = P.js("()=>[store.d.session.mode, store.d.session.title, store.d.session.queue, store.d.session.missing]")
    assert s == ["order", "出題リスト", ["o-q3", "o-q1", "o-q4"], ["T999"]], s
    assert "T999" in P.toast()
    assert "T999" in P.pg.inner_text("#app")          # 最初の問題の上にも一言
    assert "1 / 3" in P.pg.inner_text(".topbar")
    P.js("()=>{ const c=store.d.session.cur; c.picks=[0]; grade(store.d.questions['o-q3']); }"); P.pg.wait_for_timeout(150)
    P.pg.click('[data-act="next"]'); P.pg.wait_for_timeout(200)
    assert P.js("()=>store.d.session.cur.id") == "o-q1"
    assert "T999" not in P.pg.inner_text("#app")      # 2 問目からは出さない
    assert P.js("()=>store.d.history[store.d.history.length-1].mode") == "order"
    # 前回の並びを覚えている
    assert P.js("()=>store.d.ui.orderText") == "T046 T064 T999 E262"
    # リンク：#/order?q=… で開くとすぐその順で始まり、アドレスから並びは外れる
    P.open("#/order?q=E262,T82,gal-ri-005"); P.pg.wait_for_timeout(300)
    s = P.js("()=>[store.d.session.mode, store.d.session.queue, location.hash]")
    assert s == ["order", ["o-q4", "o-q2", "gal-ri-005"], "#/play"], s
    # q= なしの書き方・空白区切り（%20）も読める
    P.open("#/order?T064%20T046"); P.pg.wait_for_timeout(300)
    assert P.js("()=>store.d.session.queue") == ["o-q1", "o-q3"]
    # リンクの組み立て：番号があれば番号、なければ id
    link = P.js("()=>orderLink(['o-q1','gal-ri-005'])")
    assert link.endswith("#/order?q=T064,gal-ri-005"), link
    # 出せる問題が無いリンクは始めずに画面を出す
    P.open("#/order?q=T999"); P.pg.wait_for_timeout(300)
    assert P.js("()=>location.hash") == "#/order"
    assert P.pg.input_value('[data-act="otext"]') == "T999"
    assert P.js("()=>document.querySelector('[data-act=\"ostart\"]').disabled") is True


@test
def kaori_copy(P):
    # かおりに送る（v1.32.0）：解き終わった結果を、番号・答え・正誤・△・時間のまとめ文にしてコピーする
    src = {"T901": "H25 問1", "T905": "R5上 問2"}
    P.open()
    P.js("(t)=>setDupTable(t)", {"made": "test", "same": {"T901": ["T905"]}, "similar": [], "src": src})
    def q(i, no, **kw):
        base = {"id": f"k-q{i}", "no": no, "subject": "理論", "unit": "送るテスト", "source": f"{no}（R4上 問{i}）", "order": i,
                "text": f"送るテスト {no} の答えは{{{{1}}}}。", "blanks": [{"label": "1", "choices": ["あ", "い", "う", "え", "お"], "answer": 3}], "explanation": ""}
        base.update(kw); return base
    multi = q(3, "T903", text="送るテスト {{ア}} と {{イ}}。", blanks=[
        {"label": "ア", "choices": ["大きく", "小さく"], "answer": 0}, {"label": "イ", "choices": ["上", "下"], "answer": 1}])
    qs = [q(1, "T901", source="T901（H25 問1）"), q(2, "T902"), multi, q(4, "T904"), q(5, "T905", source="T905（R5上 問2）")]
    P.paste(json.dumps({"format": "denken3-drill/pack-v1", "title": "送るテスト", "questions": qs}, ensure_ascii=False))
    P.js("()=>{ store.d.ui.mode='output'; store.save(); }")
    # 別名の T905 で並べる → 代表 T901 が出る。T904 は解かずに終える
    P.open("#/order")
    P.pg.fill('[data-act="otext"]', "T905 T902 T903 T904")
    P.pg.wait_for_timeout(300)
    P.pg.click('[data-act="ostart"]'); P.pg.wait_for_timeout(300)
    assert P.js("()=>store.d.session.via") == {"k-q1": "T905"}
    # 1 問目：正解して △。開いてから 65 秒たったことにする
    P.js("()=>{ const c=store.d.session.cur; c.since=Date.now()-65000; c.picks=[3]; grade(store.d.questions['k-q1']); toggleUnsure(store.d.questions['k-q1']); }")
    h = P.js("()=>store.d.history[store.d.history.length-1]")
    assert h["via"] == "T905" and h["no"] == "T901" and h["unsure"] is True and 64 <= h["sec"] <= 67, h
    P.js("()=>nextQuestion()"); P.pg.wait_for_timeout(150)
    # 2 問目：まちがえて、前へで解き直して正解
    P.js("()=>{ const c=store.d.session.cur; c.since=Date.now()-5000; c.picks=[1]; grade(store.d.questions['k-q2']); }")
    P.js("()=>prevQuestion()"); P.pg.wait_for_timeout(100)
    P.js("()=>nextQuestion()"); P.pg.wait_for_timeout(100)
    assert P.js("()=>store.d.session.cur.id") == "k-q2"
    P.js("()=>{ const c=store.d.session.cur; c.picks=[3]; grade(store.d.questions['k-q2']); nextQuestion(); }")
    # 3 問目（空欄 2 つ）：イをまちがえる
    P.js("()=>{ const c=store.d.session.cur; c.picks=[0,0]; grade(store.d.questions['k-q3']); }")
    # 途中で出題リストの画面へ：時間は止まり、「解いたところまで」を送れる
    P.open("#/order")
    assert "解いたところまでをかおりに送る" in P.pg.inner_text("#app")
    t = P.js("()=>kaoriText(store.d.session,{partial:true})")
    assert "（途中まで）" in t and "まだ解いていない：T904" in t, t
    # 終わらせる
    P.js("()=>{ store.d.session.pos=3; store.d.session.cur=null; nextQuestion(); }"); P.pg.wait_for_timeout(200)
    assert P.js("()=>location.hash") == "#/done"
    assert "かおりに送る" in P.pg.inner_text("#app")
    t = P.js("()=>kaoriText(store.d.lastSession)")
    lines = t.split("\n")
    assert lines[0].startswith("【電験ドリルの結果】出題リスト"), t
    assert "3問中 2問正解（うち△ 1）・× 1" in lines[1], t
    assert "1. T905（R5上 問2）　※T901（H25 問1） と同じ問題　△　1分0" in t, t
    assert "   選んだ (4) え" in t, t
    assert "2. T902（R4上 問2）　○" in t and "（1回目 × → 2回目 ○）" in t, t
    assert "3. T903（R4上 問3）　×" in t, t
    assert "   (ア) ○ (1) 大きく" in t and "   (イ) × 選んだ (1) 上 ／ 正解 (2) 下" in t, t
    assert "まだ解いていない：T904" in t, t
    assert t.rstrip().endswith("× と △ の問題の解説をお願い。"), t
    # ボタン：クリップボードに入る
    P.ctx.grant_permissions(["clipboard-read", "clipboard-write"])
    P.pg.click('[data-act="kaori"]'); P.pg.wait_for_timeout(200)
    assert P.js("()=>navigator.clipboard.readText()") == t
    assert "コピーしました" in P.toast()
    # 前回の結果として出題リストの画面からも送れる
    P.open("#/order")
    assert "前回の結果をかおりに送る" in P.pg.inner_text("#app")
    # 書き出しに sec が乗る
    out = P.js("()=>answersOnly(store.d.history.slice(-1))")[0]
    assert out.get("sec", 0) >= 0
    first = P.js("()=>answersOnly(store.d.history.filter(h=>h.via==='T905'))")[0]
    assert first["via"] == "T905" and 64 <= first["sec"] <= 67, first
    # 解いていない演習（インプットだけ）にはボタンを出さない
    P.js("()=>{ store.d.lastSession={mode:'list',title:'問題一覧',queue:['k-q4'],stats:{n:0,ok:0},log:[]}; store.save(); }")
    P.open("#/done")
    assert "かおりに送る" not in P.pg.inner_text("#app")


@test
def kaori_opens_after_copy(P):
    # かおりに送る（v1.38.0）：開き先を登録しておくと、コピーが終わってからかおりのチャットを開く
    URL = "https://claude.ai/code/project/chan_TEST123"
    SPY = """()=>{ window.__ev=[]; window.__opened=[]; window.__clip='';
      const put=(t)=>new Promise((ok,ng)=>setTimeout(()=>{ if (window.__clipFail) { ng(new Error('x')); return; } window.__clip=t; window.__ev.push('copy'); ok(); }, 60));
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:put,readText:async()=>window.__clip}});
      window.__state=null;
      document.addEventListener('click',(e)=>{ const a=e.target.closest&&e.target.closest('a[target="_blank"]'); if (!a) return; e.preventDefault();
        window.__ev.push('open'); window.__opened.push(window.__state ? window.__state() : a.href); }); }"""
    D = FakeDrive()
    D.put("denken3-回答履歴_同期.json", {"format": "denken3-drill/sync-v1", "history": []}, fid="S1")
    D.put("denken3-回答_最新_共有用.json", "", fid="K1")
    _use(P, D)
    P.paste(F.pack_file()); P.js(SPY)
    # 受けつけるのは claude.ai のチャットだけ。前後に文があってもアドレスを取り出す
    good = {"https://claude.ai/chat/abc-1": "https://claude.ai/chat/abc-1", f"かおり：\n{URL}\nだよ": URL, f"{URL}#x": URL}
    for k, v in good.items():
        assert P.js("(t)=>cleanKaoriUrl(t)", k) == v, k
    for bad in ["", "claude", "http://claude.ai/chat/a", "https://claude.ai", "https://claude.ai/share/a", "https://claude.ai.evil.com/chat/a",
                "https://evil.com/https://claude.ai/chat/a", "https://u@claude.ai/chat/a", "https://claude.ai:8443/chat/a", "javascript:alert(1)"]:
        assert P.js("(t)=>cleanKaoriUrl(t)", bad) == "", bad
    # 登録する前：今までどおりコピーだけ。その場で登録できる
    _solve(P); P.pg.wait_for_timeout(200)
    assert "結果をコピー" in P.pg.inner_text('[data-act="kaori"]')
    P.pg.click('[data-act="kaori"]'); P.pg.wait_for_timeout(250)
    text = P.js("()=>kaoriText(store.d.lastSession)")
    assert P.js("()=>[window.__clip, window.__opened.length]") == [text, 0]
    P.js("()=>{ document.querySelector('#kaori-out details').open=true; }")
    P.pg.fill('[data-act="kaori-url"]', "https://example.com/a"); P.pg.click('[data-act="kaori-save"]')
    assert "claude.ai" in P.toast() and P.js("()=>kaoriUrl()") == ""
    P.pg.fill('[data-act="kaori-url"]', URL); P.pg.click('[data-act="kaori-save"]')
    assert P.js("()=>kaoriUrl()") == URL
    # 登録したあと：コピーが終わってから 1 回だけ開く。続けて押しても 1 回。開けなかったとき用のボタンも残る
    P.js("()=>{ window.__ev=[]; window.__clip=''; const b=document.querySelector('[data-act=\"kaori\"]'); b.click(); b.click(); }")
    P.pg.wait_for_timeout(300)
    assert P.js("()=>window.__ev") == ["copy", "open"] and P.js("()=>window.__opened") == [URL], P.js("()=>window.__ev")
    assert P.js("()=>window.__clip") == text
    assert P.pg.get_attribute('[data-act="kaori-open"]', "href") == URL
    # コピーできなかったとき：開かない。文と、開くボタンを出す
    P.js("()=>{ window.__clipFail=true; window.__ev=[]; window.__opened=[]; }")
    P.pg.click('[data-act="kaori"]'); P.pg.wait_for_timeout(250)
    assert P.js("()=>window.__opened.length") == 0
    assert P.js("()=>document.querySelector('.kaori-text').value") == text and P.pg.query_selector('[data-act="kaori-open"]')
    P.js("()=>{ window.__clipFail=false; }")
    # 解き終わってすぐ押したとき：Drive に送り終わってから開く
    P.js(LIVE)
    P.js("()=>{ store.d.ui.lastSync={at:1,imported:0,count:0,devices:1}; store.d.ui.syncBackup='x'; store.d.ui.kaoriFileId='K1'; drive.confirmWait=300; }")
    P.js("()=>{ window.__opened=[]; window.__state=()=>[driveUnsent(), driveKaoriLag(), drive.busy]; }")
    _solve(P)
    P.pg.click('[data-act="kaori"]'); P.pg.wait_for_timeout(1500)
    assert P.js("()=>window.__opened") == [[0, 0, ""]], P.js("()=>window.__opened")
    # 送るのに長くかかるときは、待ちきらずに開く（開かせてもらえる時間を過ぎないように）
    P.js("()=>{ window.__opened=[]; kaoriWait=300; drive.confirmWait=60000; }")
    _solve(P); P.pg.click('[data-act="kaori"]'); P.pg.wait_for_timeout(1000)
    assert P.js("()=>window.__opened.length") == 1
    # アドレスを入れるのは、端末と、共有しない控えだけ（v1.40.0）。バックアップ・同期・共有用には入らない
    assert "chan_TEST123" not in P.js("()=>JSON.stringify(store.d)")
    assert all("chan_TEST123" not in str(f.get("body")) for f in D.f.values() if not f["name"].startswith("denken3-端末の控え_"))
    # 計算練習の「Claude に聞く文をコピー」でも同じように開く
    P.js("()=>{ window.__state=null; window.__opened=[]; calcStart(Object.keys(calcData().templates)[0]); }"); P.pg.wait_for_timeout(200)
    P.js("()=>{ const L=calcData().live; L.done=true; calcRender(); }")
    P.pg.click('[data-c="ask"]'); P.pg.wait_for_timeout(1000)
    assert P.js("()=>window.__opened") == [URL] and P.js("()=>window.__clip===calcAskText()")
    # 設定からコピーだけに戻せる
    P.open("#/settings")
    assert P.pg.locator('#kaori-link [data-act="kaori-url"]').count() == 1
    P.click_in('#kaori-link [data-act="kaori-off"]')
    assert P.js("()=>kaoriUrl()") == ""


@test
def revision_note(P):
    # 改正の注記（v1.35.0）：revision がある問題は、問題画面に「改正あり」の枠、一覧に印、かおりに送るに［改正あり］
    qs = [{"id": "rv-1", "no": "L901", "subject": "法規", "unit": "改正テスト", "source": "L901（H27 問1）", "order": 1,
           "text": "改正テスト {{1}}。", "blanks": [{"label": "1", "choices": ["あ", "い", "う", "え", "お"], "answer": 0}],
           "explanation": "", "revision": "今は「小規模発電設備」という語です。"},
          {"id": "rv-2", "no": "L902", "subject": "法規", "unit": "改正テスト", "source": "L902（H27 問2）", "order": 2,
           "text": "改正なし {{1}}。", "blanks": [{"label": "1", "choices": ["あ", "い", "う", "え", "お"], "answer": 0}], "explanation": ""}]
    P.paste(json.dumps({"format": "denken3-drill/pack-v1", "title": "改正テスト", "questions": qs}, ensure_ascii=False))
    assert P.js("()=>store.d.questions['rv-1'].revision").startswith("今は")
    assert P.js("()=>'revision' in store.d.questions['rv-2']") is False
    P.js("()=>startSession('list', ['rv-1','rv-2'], 0, '法規')"); P.pg.wait_for_timeout(200)
    box = P.pg.query_selector(".revnote")
    assert box and "改正あり" in box.inner_text() and "小規模発電設備" in box.inner_text()
    P.js("()=>{ const c=store.d.session.cur; c.picks=[0]; grade(store.d.questions['rv-1']); nextQuestion(); }"); P.pg.wait_for_timeout(150)
    assert not P.pg.query_selector(".revnote")
    assert "［改正あり］" in P.js("()=>kaoriText(store.d.session)")


@test
def skip_to_kaori(P):
    # スキップ（v1.33.0）：答えずに次へ。正誤・回答履歴・正解数には入れず、skips に残して「かおりに送る」に出す
    src = {"T901": "H25 問1", "T905": "R5上 問2"}
    P.open()
    P.js("(t)=>setDupTable(t)", {"made": "test", "same": {"T901": ["T905"]}, "similar": [], "src": src})
    def q(i, no, **kw):
        base = {"id": f"k-q{i}", "no": no, "subject": "理論", "unit": "送るテスト", "source": f"{no}（R4上 問{i}）", "order": i,
                "text": f"送るテスト {no} の答えは{{{{1}}}}。", "blanks": [{"label": "1", "choices": ["あ", "い", "う", "え", "お"], "answer": 3}], "explanation": ""}
        base.update(kw); return base
    multi = q(3, "T903", text="送るテスト {{ア}} と {{イ}}。", blanks=[
        {"label": "ア", "choices": ["大きく", "小さく"], "answer": 0}, {"label": "イ", "choices": ["上", "下"], "answer": 1}])
    qs = [q(1, "T901", source="T901（H25 問1）"), q(2, "T902"), multi, q(4, "T904"), q(5, "T905", source="T905（R5上 問2）")]
    P.paste(json.dumps({"format": "denken3-drill/pack-v1", "title": "送るテスト", "questions": qs}, ensure_ascii=False))
    P.js("()=>{ store.d.ui.mode='output'; store.save(); }")
    P.open("#/order")
    P.pg.fill('[data-act="otext"]', "T905 T902 T903 T904")
    P.pg.wait_for_timeout(300)
    P.pg.click('[data-act="ostart"]'); P.pg.wait_for_timeout(300)
    # 1 問目（別名 T905 → 代表 T901）：スキップのボタンで次へ
    assert P.pg.query_selector('[data-act="skip"].wide')
    P.pg.click('[data-act="skip"]'); P.pg.wait_for_timeout(200)
    assert P.js("()=>store.d.session.cur.id") == "k-q2"
    sk = P.js("()=>store.d.skips")
    assert len(sk) == 1 and sk[0]["id"] == "k-q1" and sk[0]["no"] == "T901" and sk[0]["via"] == "T905", sk
    assert P.js("()=>store.d.history.length") == 0 and not P.js("()=>store.d.progress['k-q1']")
    assert P.js("()=>store.d.session.stats") == {"n": 0, "ok": 0}
    assert "スキップしました" in P.toast()
    # 2 問目：まちがえる
    P.js("()=>{ const c=store.d.session.cur; c.picks=[1]; grade(store.d.questions['k-q2']); nextQuestion(); }"); P.pg.wait_for_timeout(150)
    # 3 問目（空欄 2 つ）：最初に開く選択肢パネルにもスキップ。閉じると「採点する」の横にスキップ。
    # 片方選んでからスキップしても記録は残らない
    assert P.pg.query_selector('.sheet [data-act="skip"]')
    P.js("()=>{ store.d.session.cur.picks=[0,null]; store.d.session.cur.active=null; viewPlay(); }")
    assert P.pg.query_selector('.actionbar [data-act="skip"]:not(.wide)') and P.pg.query_selector('[data-act="grade"]')
    P.pg.click('[data-act="skip"]'); P.pg.wait_for_timeout(150)
    # 4 問目：スキップして終わる
    P.pg.click('[data-act="skip"]'); P.pg.wait_for_timeout(250)
    assert P.js("()=>location.hash") == "#/done"
    body = P.pg.inner_text("#app")
    assert "0 / 1" in body and "スキップ 3問" in body and "かおりに送る" in body, body
    assert P.js("()=>store.d.history.length") == 1 and P.js("()=>store.d.lastSession.stats") == {"n": 1, "ok": 0}
    assert not P.js("()=>store.d.progress['k-q3'] || store.d.progress['k-q4']")
    t = P.js("()=>kaoriText(store.d.lastSession)")
    assert "1問中 0問正解・× 1・スキップ 3問" in t.split("\n")[1], t
    assert "スキップ＝解かずに飛ばした" in t, t
    assert "1. T905（R5上 問2）　※T901（H25 問1） と同じ問題　スキップ（解説希望）" in t, t
    assert "2. T902（R4上 問2）　×" in t, t
    assert "3. T903（R4上 問3）　スキップ（解説希望）" in t and "(ア)" not in t, t
    assert "4. T904（R4上 問4）　スキップ（解説希望）" in t and "まだ解いていない" not in t, t
    assert t.rstrip().endswith("× と スキップ の問題の解説をお願い。\nスキップした問題は解いていないので、解き方から教えてね。"), t
    # スキップしてから前へで戻って解くと、あとから解いたほうが結果になる
    P.open("#/order")
    P.pg.fill('[data-act="otext"]', "T902 T904")
    P.pg.wait_for_timeout(300)
    P.pg.click('[data-act="ostart"]'); P.pg.wait_for_timeout(300)
    P.pg.click('[data-act="skip"]'); P.pg.wait_for_timeout(150)
    P.js("()=>prevQuestion()"); P.pg.wait_for_timeout(100)
    P.js("()=>{ const c=store.d.session.cur; c.picks=[3]; grade(store.d.questions['k-q2']); nextQuestion(); }"); P.pg.wait_for_timeout(100)
    P.pg.click('[data-act="skip"]'); P.pg.wait_for_timeout(250)
    t = P.js("()=>kaoriText(store.d.lastSession)")
    assert "1問中 1問正解・スキップ 1問" in t and "1. T902（R4上 問2）　○　（1回目 スキップ → 2回目 ○）" in t, t
    assert t.rstrip().endswith("スキップ の問題の解説をお願い。\nスキップした問題は解いていないので、解き方から教えてね。"), t
    # 別名で残ったスキップの記録も代表にまとめる
    P.js("()=>{ store.d.skips.push({id:'k-q5', no:'T905', at:1}); foldAliases(); }")
    s0 = P.js("()=>store.d.skips.find(h=>h.at===1)")
    assert s0["id"] == "k-q1" and s0["via"] == "T905", s0
    # バックアップに入り、読み直しても残る
    P.reload()
    assert P.js("()=>store.d.skips.length") == 6
    # 全部スキップした演習：正答率の輪は出さず、スキップの数だけ出す
    P.open("#/order")
    P.pg.fill('[data-act="otext"]', "T904")
    P.pg.wait_for_timeout(300)
    P.pg.click('[data-act="ostart"]'); P.pg.wait_for_timeout(300)
    P.pg.click('[data-act="skip"]'); P.pg.wait_for_timeout(250)
    assert not P.pg.query_selector(".ring") and "スキップ 1問" in P.pg.inner_text("#app")
    assert P.js("()=>kaoriText(store.d.lastSession)").split("\n")[1] == "スキップ 1問"


@test
def duplicates_fold_and_show(P):
    # 過去問の重複（v1.31.0）：完全一致は一番古い番号が代表、ほかは別名。類題はつなぐだけ。番号は振り直さない
    src = {"T901": "H25 問1", "T905": "R5上 問2", "T907": "R6下 問3", "T920": "R7上 問4", "T910": "H26 問1", "T911": "R3 問5"}
    table = {"made": "test", "same": {"T901": ["T905", "T907"]},
             "similar": [["T901", "T920", "num"], ["T910", "T911", "part"]], "src": src}
    def q(i, no):
        return {"id": f"d-q{i}", "no": no, "subject": "理論", "unit": "重複テスト", "source": f"{no}（{src[no]}）", "order": i,
                "text": f"重複テスト {no} の答えは{{{{1}}}}。", "blanks": [{"label": "1", "choices": ["あ", "い", "う"], "answer": 0}], "explanation": ""}
    qs = [q(1, "T901"), q(5, "T905"), q(7, "T907"), q(20, "T920"), q(10, "T910")]
    P.paste(json.dumps({"format": "denken3-drill/pack-v1", "title": "重複テスト", "questions": qs}, ensure_ascii=False))
    P.js("()=>{ store.d.ui.mode='output'; store.save(); }")
    # 前の版で、別名の番号で解いた記録とブックマーク
    P.js("""()=>{ const t=Date.now();
      store.d.progress['d-q1']={n:1,ok:1,streak:1,weak:false,last:'ok',at:t-5000};
      store.d.progress['d-q5']={n:2,ok:1,streak:0,weak:true,last:'ng',at:t-1000};
      store.d.history.push({id:'d-q1',no:'T901',at:t-5000,ok:true,picks:[0],results:[true],mode:'list',subject:'理論'});
      store.d.history.push({id:'d-q5',no:'T905',at:t-1000,ok:false,picks:[1],results:[false],mode:'list',subject:'理論'});
      store.d.bookmarks.push('d-q7'); }""")
    P.js("(t)=>{ setDupTable(t); foldAliases(); }", table)
    assert P.js("()=>allQ().map(q=>q.id)") == ["d-q1", "d-q10", "d-q20"]
    h = P.js("()=>store.d.history.slice(-2)")
    assert [x["id"] for x in h] == ["d-q1", "d-q1"] and h[1]["no"] == "T901" and h[1]["via"] == "T905", h
    p = P.js("()=>[store.d.progress['d-q1'], store.d.progress['d-q5']]")
    assert p[1] is None and p[0]["n"] == 3 and p[0]["ok"] == 2 and p[0]["last"] == "ng" and p[0]["weak"] is True, p
    assert P.js("()=>store.d.bookmarks.includes('d-q1') && !store.d.bookmarks.includes('d-q7')")
    assert P.js("()=>foldAliases()") is False   # 何度やっても同じ
    assert P.js("()=>answersOnly(store.d.history).slice(-1)[0].via") == "T905"
    # 別名の番号で探しても代表が出る
    assert P.js("()=>searchQ('905').map(q=>q.id)") == ["d-q1"]
    assert P.js("()=>searchQ('T907').map(q=>q.id)") == ["d-q1"]
    P.js("()=>{ listQuery='905'; location.hash='#/list'; }"); P.pg.wait_for_timeout(300)
    t = P.pg.inner_text("#listbody")
    assert "T905 と同じ問題" in t and "3回出題" in t, t
    # 出題リスト：別名は代表を出す
    r = P.js("()=>{ const x=parseOrder('T905 T920 T999'); return [x.ids, x.items.map(i=>i.tok)]; }")
    assert r == [["d-q1", "d-q20"], ["T905→T901", "T920"]], r
    # 問題画面：出題回数・回・完全一致、類題のボタン（押すと次の問題に入る）
    P.js("()=>startOrder('T905')"); P.pg.wait_for_timeout(300)
    t = P.pg.inner_text(".dupinfo")
    assert "完全一致" in t and "3回出題" in t and "R5上 問2" in t and "R6下 問3" in t and "T920" in t and "数値違い" in t, t
    P.pg.click('[data-act="similar"]'); P.pg.wait_for_timeout(200)
    assert P.js("()=>store.d.session.queue") == ["d-q1", "d-q20"]
    # 相手を取り込んでいない類題は押せない印で出す
    P.js("()=>startSession('list',['d-q10'])"); P.pg.wait_for_timeout(300)
    t = P.pg.inner_text(".dupinfo")
    assert "T911" in t and "未取り込み" in t, t
    # 古い並びに別名が残っていても代表を出す
    P.js("()=>startSession('list',['d-q7'])"); P.pg.wait_for_timeout(300)
    assert P.js("()=>store.d.session.cur.id") == "d-q1"
    # もう 1 台が前の版で送った別名の解答も、代表に入れる（同じ解答は二重にしない）
    n = P.js("()=>store.d.history.length")
    added = P.js("()=>{ const h=store.d.history.find(x=>x.via==='T905'); return applyImported([{id:'d-q5',no:'T905',at:h.at,ok:false,picks:[1],results:[false]},{id:'d-q7',no:'T907',at:Date.now()+9e4,ok:true,picks:[0],results:[true]}]); }")
    assert added == 1 and P.js("()=>store.d.history.length") == n + 1 and P.js("()=>store.d.history.slice(-1)[0].id") == "d-q1"
    assert not P.errors, P.errors


@test
def choice_order_recorded(P):
    # 画面に出した選択肢の並びを記録と書き出しに残す（v1.30.0）。v1.29.0 までの記録もそのまま読める
    P.paste(F.questions_file())
    P.js("()=>{ store.d.ui.mode='output'; store.save(); }")
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q4"]'); P.pg.wait_for_timeout(300)
    P.js("()=>{ const c=store.d.session.cur; c.orders=[[2,0,1]]; c.picks=[1]; grade(store.d.questions['t-q4']); }")
    P.pg.wait_for_timeout(150)
    h = P.js("()=>store.d.history[store.d.history.length-1]")
    assert h["orders"] == [[2, 0, 1]] and h["picks"] == [1], h
    # 空欄 2 つの問題
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q2"]'); P.pg.wait_for_timeout(300)
    P.js("()=>{ const c=store.d.session.cur; c.orders=[[1,0],[3,2,1,0]]; c.picks=[1,0]; grade(store.d.questions['t-q2']); }")
    P.pg.wait_for_timeout(150)
    # 古い記録（orders なし）を混ぜる
    P.js("()=>{ store.d.history.unshift({id:'t-q1', at: 1000, ok:true, picks:[0], results:[true], mode:'list', subject:'理論', device:'d0'}); }")
    out = P.js("()=>answersOnly(store.d.history)")
    old, one, two = out[0], out[-2], out[-1]
    assert "orders" not in old and "shown" not in old and "pickedAs" not in old, old
    assert one["orders"] == [[2, 0, 1]] and one["shown"] == ["ア(3) イ(1) ウ(2)"] and one["pickedAs"] == ["ウ"], one
    assert one["marks"] == ["(2)"]                     # 元の番号の記録は今までどおり
    assert two["shown"] == ["ア(2) イ(1)", "ア(4) イ(3) ウ(2) エ(1)"] and two["pickedAs"] == ["ア", "エ"], two
    # 共有用・今日の分にも乗る
    day = P.js("()=>todayPayload()")
    assert day["history"][-1]["shown"] == two["shown"], day["history"][-1]
    # もう 1 台から届いた解答の並びも残す。おかしな値は捨てる
    n = P.js("()=>applyImported([{id:'t-q1', at: Date.now()+1000, ok:true, picks:[0], results:[true], orders:[[3,1,0,2]], mode:'order', subject:'理論', device:'dX'}, {id:'t-q3', at: Date.now()+2000, ok:false, picks:[1], results:[false], orders:[['x']], mode:'list', subject:'電力', device:'dX'}])")
    assert n == 2
    got = P.js("()=>store.d.history.slice(-2).map((h)=>h.orders||null)")
    assert got == [[[3, 1, 0, 2]], None], got
    # 空欄の数・選択肢の数が合わない並びは記録しない
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q1"]'); P.pg.wait_for_timeout(300)
    P.js("()=>{ const c=store.d.session.cur; c.orders=[[0,1]]; c.picks=[0]; grade(store.d.questions['t-q1']); }")
    assert "orders" not in P.js("()=>store.d.history[store.d.history.length-1]")


# ---------------- 計算練習 ----------------
@test
def calc_eval_cases(P):
    P.open()
    cases = [("40÷0.8", 50), ("√3×200", 346.410161514), ("2π×50", 314.159265), ("√(8²+6²)", 10), ("100√2", 141.421356),
             ("cos(60)", 0.5), ("10m", 0.01), ("4.7μ", 4.7e-6), ("2k×3", 6000), ("-3^2", -9), ("(1+2)(3+4)", 21),
             ("50%", 0.5), ("1.5×10^3", 1500), ("Ans+1", 2), ("２＋３", 5), ("5−2", 3), ("1e3", 1000)]
    for src, want in cases:
        got = P.js("([s])=>{try{return calcEval(s,{Ans:1},{si:true})}catch(e){return 'ERR '+e.message}}", [src])
        assert isinstance(got, (int, float)) and abs(got - want) <= 1e-6 * max(1, abs(want)), (src, got, want)
    for src in ["2+", "(3", "abc"]:
        assert str(P.js("([s])=>{try{return calcEval(s,{},{si:true})}catch(e){return 'ERR'}}", [src])).startswith("ERR"), src


@test
def calc_template_flow(P):
    P.paste(F.calc_file())
    P.open("#/calc"); P.pg.click('[data-c="open"][data-id="t-calc1"]'); P.pg.wait_for_timeout(300)
    sc = P.js("()=>calcScope()")
    assert sc["V"] / sc["R"] >= 2
    for name in ["I", "P"]:
        for ch in f"{sc[name]:.4f}":
            P.pg.click(f'.ck[data-ins="{ch}"]')
        P.pg.click('[data-c="submit"]'); P.pg.wait_for_timeout(250)
    P.pg.click('[data-c="choice"][data-k="0"]'); P.pg.wait_for_timeout(500)
    assert P.pg.locator(".c-done").count() == 1


# ---------------- Google Drive（API はダミー） ----------------
@test
def drive_list_get_backup(P):
    pack = F.pack_file("Driveのパック")
    uploads = []

    def api(route):
        u = route.request.url
        if "upload/drive" in u:
            uploads.append(route.request.post_data or "")
            return route.fulfill(body='{"id":"bk1"}', content_type="application/json")
        if "alt=media" in u:
            return route.fulfill(body=pack, content_type="application/json")
        if "denken3-drill" in u.replace("%27", "'").replace("+", " "):
            return route.fulfill(body='{"files":[{"id":"F1","name":"denken3-drill"}]}', content_type="application/json")
        return route.fulfill(body=json.dumps({"files": [
            {"id": "P1", "name": "denken3-pack.json", "modifiedTime": "2026-01-02T00:00:00Z", "size": "100"},
            {"id": "B1", "name": "denken3-backup-20260101.json", "modifiedTime": "2026-01-01T00:00:00Z", "size": "50"}]}),
            content_type="application/json")

    P.ctx.route("https://www.googleapis.com/**", api)
    P.open("#/settings")
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); }")
    P.pg.click('[data-drive="list"]'); P.pg.wait_for_timeout(500)
    listing = P.pg.inner_text('[data-slot="drive"]')
    assert "denken3-pack.json" in listing and "denken3-backup-20260101.json" in listing, listing
    P.pg.click('[data-drive="get"][data-id="P1"]'); P.pg.wait_for_timeout(800)
    assert P.counts() == [4, 1, 1]
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); }")
    P.pg.click('[data-drive="backup"]'); P.pg.wait_for_timeout(800)
    assert uploads and "backup-v1" in uploads[0]
    assert P.js("()=>!!store.d.ui.lastBackup")


@test
def drive_save_history(P):
    calls = []  # (method, url, body)
    state = {"files": [], "patch_status": 200}

    def api(route):
        req = route.request
        u = req.url
        calls.append((req.method, u, req.post_data or ""))
        if "upload/drive" in u and req.method == "PATCH":
            if state["patch_status"] != 200:
                return route.fulfill(status=state["patch_status"], body='{"error":{"message":"no"}}', content_type="application/json")
            return route.fulfill(body='{"id":"H1"}', content_type="application/json")
        if "upload/drive" in u:
            return route.fulfill(body='{"id":"H2"}', content_type="application/json")
        if "denken3-drill" in u.replace("%27", "'").replace("+", " "):
            return route.fulfill(body='{"files":[{"id":"F1","name":"denken3-drill"}]}', content_type="application/json")
        return route.fulfill(body=json.dumps({"files": state["files"]}), content_type="application/json")

    P.ctx.route("https://www.googleapis.com/**", api)
    P.paste(F.pack_file())
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q1"]'); P.pg.wait_for_timeout(300)
    P.js("()=>{ const c=store.d.session.cur; c.picks=[1]; grade(store.d.questions['t-q1']); }")
    P.open("#/settings")
    tok = "()=>{ window.driveToken=()=>Promise.resolve('tok'); }"

    # 1回目：まだファイルがない → 新しく作る
    P.js(tok); P.click_in('[data-drive="history"]'); P.pg.wait_for_timeout(800)
    posts = [c for c in calls if c[0] == "POST" and "upload/drive" in c[1]]
    assert len(posts) == 1, calls
    assert "denken3-history-latest.json" in posts[0][2] and "history-v1" in posts[0][2] and "F1" in posts[0][2]
    assert "抵抗" not in posts[0][2]  # 問題文は含まない
    assert P.js("()=>!!store.d.ui.lastHistoryDrive")

    # 2回目：アプリが作ったファイルがある → 上書き（PATCH）、新規作成しない
    calls.clear(); state["files"] = [{"id": "H1"}]
    P.js(tok); P.click_in('[data-drive="history"]'); P.pg.wait_for_timeout(800)
    patches = [c for c in calls if c[0] == "PATCH"]
    assert len(patches) == 1 and "/files/H1" in patches[0][1] and "history-v1" in patches[0][2], calls
    assert not [c for c in calls if c[0] == "POST"]

    # 上書きできない（アプリが作ったものではない）→ 新しく作る
    calls.clear(); state["patch_status"] = 403
    P.js(tok); P.click_in('[data-drive="history"]'); P.pg.wait_for_timeout(800)
    assert [c for c in calls if c[0] == "POST" and "upload/drive" in c[1]], calls
    assert not P.pg.query_selector(".drive-err")


@test
def today_export_and_drive(P):
    posts = []

    def api(route):
        req = route.request
        u = req.url
        if "upload/drive" in u:
            posts.append((req.method, req.post_data or ""))
            return route.fulfill(body='{"id":"T1"}', content_type="application/json")
        if "denken3-drill" in u.replace("%27", "'").replace("+", " "):
            return route.fulfill(body='{"files":[{"id":"F1","name":"denken3-drill"}]}', content_type="application/json")
        return route.fulfill(body='{"files":[]}', content_type="application/json")

    perms = []
    P.ctx.route("https://www.googleapis.com/**", api)
    # 後から足したルートが先に効く
    P.ctx.route("https://www.googleapis.com/drive/v3/files/*/permissions*", lambda r: (perms.append((r.request.method, r.request.url)), r.fulfill(body='{"id":"anyoneWithLink"}', content_type="application/json")))
    P.paste(F.pack_file())
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q1"]'); P.pg.wait_for_timeout(300)
    P.js("()=>{ const c=store.d.session.cur; c.picks=[1]; grade(store.d.questions['t-q1']); }")
    # 昨日の回答は入らない
    P.js("()=>{ store.d.history.unshift({id:'t-q3', at:Date.now()-86400000*2, ok:true, picks:[3], results:[true], mode:'list', subject:'電力'}); store.save(); }")
    P.open("#/settings")
    P.js("()=>{ document.getElementById('since-more').open=true; }")  # v1.27.0 から「ほかの出し方」の中
    assert "1 件" in P.pg.inner_text("#today")
    P.js("()=>{ document.getElementById('today').open=true; }")  # v1.26.0 から「新しい解答を共有」の中の折りたたみ
    with P.pg.expect_download() as dl:
        P.click_in('[data-act="export-today"]')
    name = dl.value.suggested_filename
    raw = open(dl.value.path(), encoding="utf-8").read()
    h = json.loads(raw)
    today = P.js("()=>localDay(Date.now())")
    assert name == f"denken3-today-{today.replace('-', '')}.json", name
    assert h["format"] == "denken3-drill/history-v1" and h["scope"] == "day" and h["date"] == today and h["count"] == 1
    e = h["history"][0]
    assert e["id"] == "t-q1" and e["picks"] == [1] and e["marks"] == ["(2)"] and e["ok"] is False and e["at"] > 0
    assert "抵抗" not in raw and "$V/R$" not in raw and "オームの法則" not in raw
    # 工担は ① の書き方
    assert P.js("()=>[origMark('工担法規', 0), origMark('理論', 4)]") == ["①", "(5)"]
    # Drive に保存
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); }")
    P.js("()=>{ document.getElementById('today').open=true; }")
    P.click_in('[data-act="drive-today"]'); P.pg.wait_for_timeout(800)
    days = [p for p in posts if "denken3-today-" in p[1]]
    assert days and days[0][0] == "POST", posts
    body = days[0][1]
    assert f"denken3-today-{today.replace('-', '')}.json" in body and '"scope":"day"' in body and "F1" in body
    assert "抵抗" not in body
    assert not P.pg.query_selector(".drive-err")
    # v1.23.4 の共有ファイルはもう書かない・リンク共有もしない
    assert not [p for p in posts if "denken3-回答_最新.json" in p[1]], posts
    assert not perms, perms


@test
def since_cut_across_midnight(P):
    """前回の書き出し以降で切る（v1.26.0）。日付をまたいでも欠けない・重ならない。取り込んだ分は取り込んだ時刻で入る。"""
    posts = []

    def api(route):
        req = route.request
        u = req.url
        if "upload/drive" in u:
            posts.append((req.method, req.post_data or ""))
            return route.fulfill(body='{"id":"N1"}', content_type="application/json")
        if "denken3-drill" in u.replace("%27", "'").replace("+", " "):
            return route.fulfill(body='{"files":[{"id":"F1","name":"denken3-drill"}]}', content_type="application/json")
        return route.fulfill(body='{"files":[]}', content_type="application/json")

    P.ctx.route("https://www.googleapis.com/**", api)
    P.paste(F.pack_file())
    T = "(y,m,d,h,mi)=>new Date(y,m-1,d,h,mi).getTime()"
    # 区切りの計算（端末の時刻で）
    assert P.js(f"()=>{{ const T={T}; return [studyDayStart(T(2026,12,17,1,10))===T(2026,12,16,4,0), studyDayStart(T(2026,12,17,4,0))===T(2026,12,17,4,0)]; }}") == [True, True]
    # はじめて：最後に解いた日の朝4時から。前の日の 3:00 は入らず、21:00 と翌 1:00 が入る
    r = P.js(f"""()=>{{ const T={T};
      store.d.history=[{{id:'t-q1',at:T(2026,12,16,3,0),ok:true,picks:[0],results:[true],mode:'list',subject:'理論'}},
                       {{id:'t-q2',at:T(2026,12,16,21,0),ok:false,picks:[1],results:[false],mode:'list',subject:'理論'}},
                       {{id:'t-q3',at:T(2026,12,17,1,0),ok:true,picks:[2],results:[true],mode:'list',subject:'電力'}}];
      delete store.d.ui.cutAt; store.save();
      const from=sinceFrom(), p=sincePayload(from, T(2026,12,17,1,10));
      return [from===T(2026,12,16,4,0), p.scope, p.count, p.history.map(h=>h.id), sinceFileName(from, T(2026,12,17,1,10))]; }}""")
    assert r == [True, "since", 2, ["t-q2", "t-q3"], "denken3-new-20261216-0400_20261217-0110.json"], r
    # 前回を 12/17 1:10 にしたあと、取り込んだ分（解いたのは前でも取り込んだのが後）と新しく解いた分が入る
    r = P.js(f"""()=>{{ const T={T};
      markCut(T(2026,12,16,4,0), T(2026,12,17,1,10));
      const none = sincePayload(sinceFrom(), T(2026,12,17,1,20)) === null;
      store.d.history.push({{id:'t-q1',at:T(2026,12,16,22,0),got:T(2026,12,17,1,15),ok:true,picks:[0],results:[true],mode:'list',subject:'理論'}});
      const p = sincePayload(sinceFrom(), T(2026,12,17,1,20));
      return [none, p.count, p.from, p.to]; }}""")
    assert r == [True, 1, "2026-12-17 01:10", "2026-12-17 01:20"], r
    # 取り込みで got が付く
    assert P.js("()=>{ applyImported([{id:'t-q2', at:Date.now()-3600000, ok:true, picks:[0], results:[true], mode:'list', subject:'理論', device:'dX'}]); const h=store.d.history.find(x=>x.device==='dX'); return !!h && h.got>=h.at; }")
    # 画面：書き出すと次の始まりが今になり、件数が 0 に戻る
    P.js("()=>{ store.d.history = store.d.history.filter(h=>h.device==='dX'); store.d.ui.cutAt = Date.now()-7200000; store.d.history.push({id:'t-q2', at:Date.now()-60000, ok:false, picks:[3], results:[false], mode:'list', subject:'理論'}); store.save(); }")
    P.open("#/settings")
    n = P.pg.inner_text('[data-slot="since-n"]')
    assert "2件" in n, n  # 取り込んだ 1 件（1 時間前）＋ 1 分前の 1 件
    with P.pg.expect_download() as dl:
        P.click_in('[data-act="export-since"]')
    name = dl.value.suggested_filename
    raw = open(dl.value.path(), encoding="utf-8").read()
    h = json.loads(raw)
    assert name.startswith("denken3-new-") and name.endswith(".json"), name
    assert h["scope"] == "since" and h["count"] == 2 and "got" not in raw and "抵抗" not in raw, raw[:300]
    P.pg.wait_for_timeout(300)
    assert "0件" in P.pg.inner_text('[data-slot="since-n"]')
    assert P.js("()=>store.d.ui.cutAt > Date.now()-60000 && store.d.ui.cutPrev > 0")
    # 時刻を手で戻すと、前の分がまた数えられる
    P.click_in('[data-act="since-prev"]'); P.pg.wait_for_timeout(100)
    assert "2件" in P.pg.inner_text('[data-slot="since-n"]')
    # Drive に保存：名前に範囲、scope since、前回の時刻が進む
    # 書き出した時刻より後に解いた 1 件（前は Date.now()-1000 で、書き出しから 1 秒たたないうちだと前回より前になっていた）
    P.js("()=>{ store.d.history.push({id:'t-q3', at:Math.max(Date.now(), store.d.ui.cutAt + 1), ok:true, picks:[2], results:[true], mode:'list', subject:'電力'}); store.save(); }")
    P.js("()=>store.flush()")
    P.reload()  # 手で戻した時刻（保存しない）を消す
    P.open("#/settings")
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); }")
    before = P.js("()=>store.d.ui.cutAt")
    P.pg.click('[data-act="drive-since"]'); P.pg.wait_for_timeout(900)
    news = [p for p in posts if "denken3-new-" in p[1]]
    assert news and news[0][0] == "POST" and '"scope":"since"' in news[0][1] and '"count":1' in news[0][1], posts
    assert P.js("()=>store.d.ui.cutAt") > before
    assert not P.pg.query_selector(".drive-err")


@test
def drive_fallback_folder(P):
    # 自分で作った「denken3-drill」にはアプリが書けない（403）→「denken3-drill-保存」を作ってそこに置く
    calls = []
    state = {"save_folders": [], "fail_all": False}

    def api(route):
        req = route.request
        u = req.url
        q = urllib.parse.unquote(u)
        body = req.post_data or ""
        calls.append((req.method, u, body))
        if state["fail_all"]:
            return route.fulfill(status=500, body='{"error":{"message":"boom"}}', content_type="application/json")
        if "upload/drive" in u and req.method == "POST":
            if '"F1"' in body:
                return route.fulfill(status=403, body='{"error":{"message":"insufficientParentPermissions"}}', content_type="application/json")
            return route.fulfill(body='{"id":"T1"}', content_type="application/json")
        if req.method == "POST":  # フォルダを作る
            state["save_folders"] = [{"id": "S1", "name": "denken3-drill-保存"}]
            return route.fulfill(body='{"id":"S1"}', content_type="application/json")
        if "name='denken3-drill-保存'" in q:
            return route.fulfill(body=json.dumps({"files": state["save_folders"]}), content_type="application/json")
        if "name='denken3-drill'" in q:
            return route.fulfill(body='{"files":[{"id":"F1","name":"denken3-drill"}]}', content_type="application/json")
        return route.fulfill(body='{"files":[]}', content_type="application/json")

    P.ctx.route("https://www.googleapis.com/**", api)
    P.paste(F.pack_file())
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q1"]'); P.pg.wait_for_timeout(300)
    P.js("()=>{ const c=store.d.session.cur; c.picks=[1]; grade(store.d.questions['t-q1']); }")
    P.open("#/settings")
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); }")
    P.click_in('[data-act="drive-today"]'); P.pg.wait_for_timeout(900)
    ups = [c for c in calls if c[0] == "POST" and "upload/drive" in c[1]]
    day = [c for c in ups if "denken3-today-" in c[2]]
    assert len(ups) >= 2 and '"F1"' in ups[0][2] and day and '"S1"' in day[0][2], [c[:2] for c in calls]
    assert "denken3-drill-保存" in P.toast(), P.toast()
    assert not P.pg.query_selector(".drive-err")
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); }")
    # 2回目は最初から予備の置き場へ（F1 には行かない）
    calls.clear()
    P.click_in('[data-act="drive-today"]'); P.pg.wait_for_timeout(900)
    ups = [c for c in calls if c[0] == "POST" and "upload/drive" in c[1]]
    assert ups and all('"F1"' not in c[2] for c in ups), [c[:2] for c in calls]
    # 失敗したら、ボタンの近くでも分かるように知らせる
    state["fail_all"] = True
    P.click_in('[data-act="drive-today"]'); P.pg.wait_for_timeout(900)
    assert "できませんでした" in P.toast() and "500" in P.toast(), P.toast()
    assert P.pg.query_selector(".drive-err")


@test
def drive_merge_devices(P):
    # スマホとタブレット：Drive のファイルを先に読み、別の端末の解答と合わせてから書く
    import time
    now = int(time.time() * 1000)
    week_remote = {"format": "denken3-drill/history-v1", "scope": "week", "history": [
        {"id": "x-q9", "at": now - 3 * 86400000, "ok": True, "marks": ["(1)"], "device": "dOTHER"},
        {"id": "x-q7", "at": now - 10 * 86400000, "ok": True, "marks": ["(1)"], "device": "dOTHER"}]}
    day_remote = {"format": "denken3-drill/history-v1", "scope": "day", "history": [
        {"id": "x-q8", "at": now - 60000, "ok": False, "marks": ["(2)"], "device": "dOTHER"},
        {"id": "x-q6", "at": now - 2 * 86400000, "ok": True, "marks": ["(3)"], "device": "dOTHER"}]}
    patches = {}
    perms = []

    def api(route):
        req = route.request
        u = urllib.parse.unquote(req.url)
        if "/permissions" in u:
            perms.append((req.method, u))
            return route.fulfill(status=204, body="")
        if req.method == "PATCH":
            fid = u.split("/files/")[1].split("?")[0]
            patches[fid] = req.post_data or ""
            return route.fulfill(body=json.dumps({"id": fid}), content_type="application/json")
        if req.method == "POST":
            return route.fulfill(status=500, body='{"error":{"message":"should not create"}}', content_type="application/json")
        if "/files/W1?alt=media" in u:
            return route.fulfill(body=json.dumps(week_remote), content_type="application/json")
        if "/files/D1?alt=media" in u:
            return route.fulfill(body=json.dumps(day_remote), content_type="application/json")
        if "name='denken3-drill'" in u:
            return route.fulfill(body='{"files":[{"id":"F1","name":"denken3-drill"}]}', content_type="application/json")
        if "name='denken3-回答_最新.json'" in u:
            return route.fulfill(body='{"files":[{"id":"W1"}]}', content_type="application/json")
        if "name='denken3-today-" in u:
            return route.fulfill(body='{"files":[{"id":"D1"}]}', content_type="application/json")
        return route.fulfill(body='{"files":[]}', content_type="application/json")

    P.ctx.route("https://www.googleapis.com/**", api)
    P.paste(F.pack_file())
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q1"]'); P.pg.wait_for_timeout(300)
    P.js("()=>{ const c=store.d.session.cur; c.picks=[1]; grade(store.d.questions['t-q1']); }")
    P.open("#/settings")
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); store.d.ui.shareFileId='W1'; store.d.ui.shareReady=true; }")
    P.click_in('[data-act="drive-today"]'); P.pg.wait_for_timeout(1000)
    assert not P.pg.query_selector(".drive-err"), P.pg.inner_text("#app")
    me = P.js("()=>store.d.ui.deviceId")
    day = json.loads(patches["D1"])
    assert sorted(h["id"] for h in day["history"]) == ["t-q1", "x-q8"] and day["count"] == 2, day
    assert sorted(day["devices"]) == sorted(["dOTHER", me])
    # v1.23.4 の共有ファイル：リンク共有を外す（1 回だけ）。中身はもう書かない
    assert "W1" not in patches
    assert perms == [("DELETE", "https://www.googleapis.com/drive/v3/files/W1/permissions/anyoneWithLink")], perms
    assert P.js("()=>[store.d.ui.shareStopped, store.d.ui.shareReady]") == [True, False]
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); }")
    P.click_in('[data-act="drive-today"]'); P.pg.wait_for_timeout(1000)
    assert len(perms) == 1


@test
def drive_sync_two_devices(P):
    # スマホとタブレット：同期ファイルを読んで足し、この端末の分も足して書き戻す。消さない・何度やっても同じ
    import time
    now = int(time.time() * 1000)
    other = [
        {"id": "t-q1", "at": now - 50000, "ok": False, "picks": [2], "results": [False], "mode": "output", "subject": "理論", "device": "dOTHER", "marks": ["(3)"]},
        {"id": "t-q1", "at": now - 40000, "ok": True, "picks": [1], "results": [True], "mode": "output", "subject": "理論", "device": "dOTHER"},
        {"id": "x-q9", "at": now - 30000, "ok": False, "picks": [0], "results": [False], "mode": "output", "subject": "電力", "device": "dOTHER"}]
    st = {"version": 5, "body": {"format": "denken3-drill/sync-v1", "history": other}, "bump": False}
    created, patches, reads = [], [], []

    def api(route):
        req = route.request
        u = urllib.parse.unquote(req.url)
        if req.method == "POST" and "upload/" in u:
            data = (req.post_data_buffer or b"").decode("utf-8", "replace")
            created.append(data)
            return route.fulfill(body=json.dumps({"id": f"B{len(created)}"}), content_type="application/json")
        if req.method == "PATCH" and "/files/S1" in u:
            st["body"] = json.loads(req.post_data or "{}"); st["version"] += 1; patches.append(st["body"])
            return route.fulfill(body='{"id":"S1"}', content_type="application/json")
        if "/files/S1?alt=media" in u:
            reads.append(1)
            return route.fulfill(body=json.dumps(st["body"]), content_type="application/json")
        if "/files/S1?fields=version" in u:
            if st["bump"]:  # 読んだあと、書く前に別の端末が書いた
                st["bump"] = False; st["version"] += 1
            return route.fulfill(body=json.dumps({"version": str(st["version"])}), content_type="application/json")
        if "name='denken3-回答履歴_同期.json'" in u:
            return route.fulfill(body=json.dumps({"files": [{"id": "S1", "name": "denken3-回答履歴_同期.json", "createdTime": "2026-12-01T00:00:00Z", "version": str(st["version"])}]}), content_type="application/json")
        if "name='denken3-drill'" in u:
            return route.fulfill(body='{"files":[{"id":"F1","name":"denken3-drill"}]}', content_type="application/json")
        return route.fulfill(body='{"files":[]}', content_type="application/json")

    P.ctx.route("https://www.googleapis.com/**", api)
    P.paste(F.pack_file())
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q1"]'); P.pg.wait_for_timeout(300)
    P.js("()=>{ const q=store.d.questions['t-q1']; const c=store.d.session.cur; c.picks=[q.blanks[0].answer]; grade(q); }")
    me = P.js("()=>store.d.ui.deviceId")
    assert P.js("()=>store.d.history[0].device") == me
    P.open("#/settings")
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); }")
    P.click_in('[data-drive="sync"]'); P.pg.wait_for_timeout(1000)
    assert not P.pg.query_selector(".drive-err"), P.pg.inner_text("#app")
    # 初めてなので、先にこの端末を丸ごとバックアップ（1 回だけ）
    assert len(created) == 1 and f"denken3-backup-同期前-{me}-" in created[0], created
    # Drive のファイル：3 件＋この端末の 1 件、2 台分
    body = patches[-1]
    assert body["format"] == "denken3-drill/sync-v1" and body["count"] == 4, body
    assert sorted(body["devices"]) == sorted(["dOTHER", me])
    # この端末：取り込んで、正誤と苦手克服を数え直す（誤→正→正 で苦手から外れる）
    assert P.js("()=>store.d.history.length") == 4
    assert P.js("()=>store.d.history.map((h)=>h.at).every((a,i,arr)=>!i||arr[i-1]<=a)")
    p = P.js("()=>store.d.progress['t-q1']")
    assert p["n"] == 3 and p["ok"] == 2 and p["streak"] == 2 and p["weak"] is False, p
    assert P.js("()=>store.d.progress['x-q9'].weak") is True
    assert "取り込み 3件" in P.pg.inner_text("#sync")
    # 取り込んだ解答は、共有ファイルに書くときも元の端末の印のまま
    assert P.js("()=>answersOnly(store.d.history).filter((h)=>h.device==='dOTHER').length") == 3
    # もう一度：何も増えない・バックアップもしない
    P.click_in('[data-drive="sync"]'); P.pg.wait_for_timeout(800)
    assert len(created) == 1 and P.js("()=>store.d.history.length") == 4 and patches[-1]["count"] == 4
    assert P.js("()=>store.d.progress['t-q1'].n") == 3
    # 書く前に別の端末が書いていたら、読み直してから書く
    st["body"]["history"].append({"id": "t-q2", "at": now - 20000, "ok": True, "picks": [0], "results": [True], "mode": "output", "subject": "理論", "device": "dOTHER"})
    st["bump"] = True
    n0 = len(reads)
    P.click_in('[data-drive="sync"]'); P.pg.wait_for_timeout(800)
    assert len(reads) - n0 == 2, len(reads) - n0
    assert patches[-1]["count"] == 5 and P.js("()=>store.d.history.length") == 5
    # 学習記録を消したあとは、前の解答を取り込み直さない（Drive からも消さない）
    P.pg.click('[data-act="reset-progress"]'); P.pg.wait_for_timeout(300)
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); }")
    P.click_in('[data-drive="sync"]'); P.pg.wait_for_timeout(800)
    assert P.js("()=>store.d.history.length") == 0 and patches[-1]["count"] == 5
    assert P.js("()=>store.d.ui.deviceId") == me


@test
def drive_sync_first_file(P):
    # まだ同期ファイルが無い端末：「今日の解答」の Drive 保存で同期ファイルも作る。読めないファイルには書かない
    created = []

    def api(route):
        req = route.request
        u = urllib.parse.unquote(req.url)
        if "/permissions" in u:
            return route.fulfill(body='{"id":"anyoneWithLink"}', content_type="application/json")
        if req.method == "POST" and "upload/" in u:
            data = (req.post_data_buffer or b"").decode("utf-8", "replace")
            created.append(data)
            return route.fulfill(body=json.dumps({"id": f"N{len(created)}"}), content_type="application/json")
        if "name='denken3-drill'" in u:
            return route.fulfill(body='{"files":[{"id":"F1","name":"denken3-drill"}]}', content_type="application/json")
        return route.fulfill(body='{"files":[]}', content_type="application/json")

    P.ctx.route("https://www.googleapis.com/**", api)
    P.paste(F.pack_file())
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q1"]'); P.pg.wait_for_timeout(300)
    P.js("()=>{ const c=store.d.session.cur; c.picks=[1]; grade(store.d.questions['t-q1']); }")
    P.open("#/settings")
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); }")
    P.click_in('[data-act="drive-today"]'); P.pg.wait_for_timeout(1200)
    names = ["同期前" if "同期前" in c else "同期" if "回答履歴_同期" in c else "today" if "denken3-today-" in c else "share" if "回答_最新" in c else "?" for c in created]
    assert names == ["同期前", "同期", "today"], names
    sync = json.loads(created[1].split("\r\n\r\n")[-1].split("\r\n--")[0])
    assert sync["format"] == "denken3-drill/sync-v1" and sync["count"] == 1, sync
    assert '"parents":["F1"]' in created[1] or '"parents": ["F1"]' in created[1]
    assert P.js("()=>store.d.ui.syncFileId") == "N2"
    # 同期ファイルが読めない（中身が違う）ときは、書き戻さない
    P.ctx.unroute("https://www.googleapis.com/**")
    patched = []

    def bad(route):
        req = route.request
        u = urllib.parse.unquote(req.url)
        if req.method == "PATCH":
            patched.append(u); return route.fulfill(body='{"id":"x"}', content_type="application/json")
        if "name='denken3-回答履歴_同期.json'" in u:
            return route.fulfill(body='{"files":[{"id":"S9","name":"denken3-回答履歴_同期.json","version":"1"}]}', content_type="application/json")
        if "/files/S9?alt=media" in u:
            return route.fulfill(body='{"hello":1}', content_type="application/json")
        return route.fulfill(body='{"files":[]}', content_type="application/json")

    P.ctx.route("https://www.googleapis.com/**", bad)
    n = P.js("()=>store.d.history.length")
    P.click_in('[data-drive="sync"]'); P.pg.wait_for_timeout(800)
    assert "読めませんでした" in P.pg.inner_text("#app") and not patched
    assert P.js("()=>store.d.history.length") == n


@test
def store_reopens_lost_db(P):
    # iPad の Safari：裏に回したあと IndexedDB の接続が切れる → 開き直して書き直す（失敗の知らせを出さない）
    P.paste(F.pack_file())
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q1"]'); P.pg.wait_for_timeout(300)
    P.js("()=>{ store.db.close(); }")
    P.js("()=>{ const c=store.d.session.cur; c.picks=[1]; grade(store.d.questions['t-q1']); }")
    assert P.js("async()=>await store.flush()") is True
    assert "失敗" not in (P.toast() or "")
    P.reload()
    assert P.js("()=>store.d.history.length") == 1 and P.js("()=>store.d.progress['t-q1'].n") == 1


@test
def drive_login_feedback(P):
    # ログイン画面が開けない・戻ってこないとき、止まったままにせず理由を知らせる
    P.paste(F.pack_file())
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q1"]'); P.pg.wait_for_timeout(300)
    P.js("()=>{ const c=store.d.session.cur; c.picks=[1]; grade(store.d.questions['t-q1']); }")
    P.open("#/settings")
    P.js("""()=>{ window.__asks=0; window.google={accounts:{oauth2:{initTokenClient:(o)=>({requestAccessToken:()=>{ window.__asks++; window.__o=o; }})}}}; drive.loginWait=500; }""")
    P.click_in('[data-act="drive-today"]'); P.pg.wait_for_timeout(100)
    assert "ログイン画面" in P.toast(), P.toast()
    assert P.js("()=>window.__asks") == 1  # 押してすぐ 1 回だけ出す
    P.pg.wait_for_timeout(900)
    assert "戻ってきませんでした" in P.toast(), P.toast()
    assert "戻ってきませんでした" in P.pg.inner_text("#app")
    # ポップアップが止められたとき
    P.js("""()=>{ window.google.accounts.oauth2.initTokenClient=(o)=>({requestAccessToken:()=>o.error_callback({type:'popup_failed_to_open'})}); }""")
    P.click_in('[data-act="drive-today"]'); P.pg.wait_for_timeout(300)
    assert "開けませんでした" in P.toast(), P.toast()


@test
def picker_kaori_file(P):
    # かおり・Claude に渡すファイル：Picker で一度選ぶ → 直近7日を書く。もう 1 台は同期ファイルから id を受け取る
    st = {"kpatch": [], "created": [], "deny": False, "sync": None}

    def api(route):
        req = route.request
        u = urllib.parse.unquote(req.url)
        if "/files/K1?alt=media" in u:
            return route.fulfill(body=json.dumps({"note": "ここを上書きします", "records": []}, ensure_ascii=False), content_type="application/json")
        if req.method == "PATCH" and "/files/K1" in u:
            if st["deny"]:
                return route.fulfill(status=404, body='{"error":{"message":"File not found"}}', content_type="application/json")
            st["kpatch"].append(req.post_data or "")
            return route.fulfill(body='{"id":"K1"}', content_type="application/json")
        if req.method == "PATCH" and "/files/S1" in u:
            st["sync"]["body"] = json.loads(req.post_data or "{}")
            return route.fulfill(body='{"id":"S1"}', content_type="application/json")
        if "/files/S1?alt=media" in u:
            return route.fulfill(body=json.dumps(st["sync"]["body"]), content_type="application/json")
        if "/files/S1?fields=version" in u:
            return route.fulfill(body='{"version":"1"}', content_type="application/json")
        if req.method == "POST" and "upload/" in u:
            st["created"].append((req.post_data_buffer or b"").decode("utf-8", "replace"))
            return route.fulfill(body=json.dumps({"id": f"N{len(st['created'])}"}), content_type="application/json")
        if "name='denken3-回答履歴_同期.json'" in u and st["sync"]:
            return route.fulfill(body='{"files":[{"id":"S1","name":"denken3-回答履歴_同期.json","version":"1"}]}', content_type="application/json")
        if "name='denken3-drill'" in u:
            return route.fulfill(body='{"files":[{"id":"F1","name":"denken3-drill"}]}', content_type="application/json")
        return route.fulfill(body='{"files":[]}', content_type="application/json")

    P.ctx.route("https://www.googleapis.com/**", api)
    P.paste(F.pack_file())
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q1"]'); P.pg.wait_for_timeout(300)
    P.js("()=>{ const c=store.d.session.cur; c.picks=[1]; grade(store.d.questions['t-q1']); }")
    # キーがまだ無いあいだは、ボタンを出さない
    P.open("#/settings")
    assert not P.pg.query_selector('[data-drive="pick-kaori"]') and "API キーを下に貼る" in P.pg.inner_text("#sync")
    # 形の違うキーは保存しない。正しい形なら保存してボタンが出る（キーは端末の中だけ）
    P.pg.fill('[data-drive="picker-key"]', 'abc'); P.pg.click('[data-drive="save-key"]'); P.pg.wait_for_timeout(200)
    assert not P.js("()=>store.d.ui.pickerKey") and "形が違う" in P.toast()
    P.pg.fill('[data-drive="picker-key"]', ' AIzaTEST_key-0123456789abcdef '); P.pg.click('[data-drive="save-key"]'); P.pg.wait_for_timeout(300)
    assert P.js("()=>store.d.ui.pickerKey") == "AIzaTEST_key-0123456789abcdef"
    assert P.pg.query_selector('[data-drive="pick-kaori"]')
    # キーが入った（ここでは画面だけ差し替え）
    P.js("()=>{ window.drivePickerReady=()=>true; window.drivePickFile=async()=>({id:'K1', name:'denken3-回答_最新_共有用.json'}); window.driveToken=()=>Promise.resolve('tok'); viewSettings(); }")
    P.click_in('[data-drive="pick-kaori"]'); P.pg.wait_for_timeout(800)
    assert not P.pg.query_selector(".drive-err"), P.pg.inner_text("#app")
    assert len(st["kpatch"]) == 1
    w = json.loads(st["kpatch"][0])
    assert w["format"] == "denken3-drill/history-v1" and w["scope"] == "week" and w["count"] == 1, w
    assert w["history"][0]["id"] == "t-q1" and "抵抗" not in st["kpatch"][0]
    assert P.js("()=>store.d.ui.kaoriFileId") == "K1"
    assert "選んであります" in P.js("()=>document.getElementById('sync').textContent")  # 選んだあとは折りたたまれる（v1.27.0）
    assert P.js("()=>document.getElementById('sync').open") is False
    # 「記録をそろえる」で、共有用ファイルの id も同期ファイルに入る・共有用ファイルも更新
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); }")
    P.click_in('[data-drive="sync"]'); P.pg.wait_for_timeout(900)
    syncs = [c for c in st["created"] if "回答履歴_同期" in c]
    assert syncs and '"kaoriFileId":"K1"' in syncs[0] and '"pickerKey":"AIzaTEST_key-0123456789abcdef"' in syncs[0], st["created"]
    assert len(st["kpatch"]) == 2
    # もう 1 台（選んでいない端末）：同期ファイルから受け取って書く
    body = json.loads(syncs[0].split("\r\n\r\n")[-1].split("\r\n--")[0])
    st["sync"] = {"body": body}
    P.js("()=>{ delete store.d.ui.kaoriFileId; delete store.d.ui.kaoriFileName; delete store.d.ui.pickerKey; store.save(); window.driveToken=()=>Promise.resolve('tok'); }")
    P.click_in('[data-drive="sync"]'); P.pg.wait_for_timeout(900)
    assert P.js("()=>store.d.ui.kaoriFileId") == "K1" and len(st["kpatch"]) == 3
    assert P.js("()=>store.d.ui.pickerKey") == "AIzaTEST_key-0123456789abcdef"
    # 書けない（この端末では選んでいない扱い）→ 選び直しを案内
    st["deny"] = True
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); viewSettings(); }")
    P.click_in('[data-act="drive-today"]'); P.pg.wait_for_timeout(900)
    assert "共有ファイルを選ぶ" in P.toast(), P.toast()


@test
def pack_keeps_number(P):
    # 作りものの問題。出典に番号ありの問題・なしの問題・番号が変な問題
    qs = [
        {"id": "n-q1", "subject": "電力", "unit": "番号テスト", "no": "E901", "source": "E901（テスト 問1）", "order": 1,
         "text": "番号テスト 1 の答えは{{1}}。", "blanks": [{"label": "1", "choices": ["あ", "い", "う"], "answer": 0}], "explanation": ""},
        {"id": "n-q2", "subject": "電力", "unit": "番号テスト", "no": " E902 ", "source": "テスト 問2", "order": 2,
         "text": "番号テスト 2 の答えは{{1}}。", "blanks": [{"label": "1", "choices": ["あ", "い", "う"], "answer": 1}], "explanation": ""},
        {"id": "n-q3", "subject": "電力", "unit": "番号テスト", "no": {"x": 1}, "source": "テスト 問3", "order": 3,
         "text": "番号テスト 3 の答えは{{1}}。", "blanks": [{"label": "1", "choices": ["あ", "い", "う"], "answer": 2}], "explanation": ""},
    ]
    P.paste(F.pack_file())
    P.paste(json.dumps({"format": "denken3-drill/pack-v1", "title": "番号テスト", "questions": qs}, ensure_ascii=False))
    got = P.js("()=>['n-q1','n-q2','n-q3','t-q1'].map((id)=>store.d.questions[id].no ?? null)")
    assert got == ["E901", "E902", None, None], got
    # 取り込み直し後も残る（再読み込みしても）
    P.reload()
    assert P.js("()=>store.d.questions['n-q2'].no") == "E902"
    labels = P.js("()=>['n-q1','n-q2','n-q3','t-q1'].map((id)=>srcLabel(store.d.questions[id]))")
    assert labels == ["E901（テスト 問1）", "E902（テスト 問2）", "テスト 問3", "テスト 1"], labels
    # 問題画面に出る
    P.open("#/list"); P.pg.click('.qrow[data-id="n-q2"]'); P.pg.wait_for_timeout(300)
    assert "E902（テスト 問2）" in P.pg.inner_text(".meta")
    P.js("()=>{ const c=store.d.session.cur; c.picks=[1]; grade(store.d.questions['n-q2']); }")
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q1"]'); P.pg.wait_for_timeout(300)
    P.js("()=>{ const c=store.d.session.cur; c.picks=[0]; grade(store.d.questions['t-q1']); }")
    # 今日の解答に番号が入る（番号のない問題には付かない）
    h = P.js("()=>todayPayload()")
    by = {e["id"]: e for e in h["history"]}
    assert by["n-q2"].get("no") == "E902" and by["n-q2"]["marks"] == ["(2)"], by["n-q2"]
    assert "no" not in by["t-q1"], by["t-q1"]
    # 回答記録そのものに番号と指紋が残る（v1.24.3）
    import re
    rec = P.js("()=>store.d.history.find((h)=>h.id==='n-q2')")
    assert rec.get("no") == "E902" and re.fullmatch(r"[0-9a-f]{8}", rec.get("qh", "")), rec
    assert "no" not in P.js("()=>store.d.history.find((h)=>h.id==='t-q1')")
    # 同じ id の問題が後で差し替わっても、記録の番号は解いたときのまま。指紋は変わるので見分けられる
    qs2 = [dict(qs[1], no="E999", text="差し替えた問題{{1}}。")]
    P.paste(json.dumps({"format": "denken3-drill/pack-v1", "title": "差し替え", "questions": qs2}, ensure_ascii=False))
    by = {e["id"]: e for e in P.js("()=>todayPayload()")["history"]}
    assert by["n-q2"]["no"] == "E902" and by["n-q2"]["qh"] == rec["qh"], by["n-q2"]
    assert P.js("()=>questionHash(store.d.questions['n-q2'])") != rec["qh"]
    # 古い記録（番号・指紋なし）は今までどおり、今の問題の番号で補う
    P.js("()=>{ store.d.history.push({id:'n-q1', at: Date.now()-1, ok:true, picks:[0], results:[true], mode:'output', subject:'電力'}); }")
    old = [e for e in P.js("()=>answersOnly(store.d.history)") if e["id"] == "n-q1"][0]
    assert old["no"] == "E901" and "qh" not in old, old
    # 別の端末から取り込んだ記録も番号と指紋を持ったまま
    P.js("()=>applyImported([{id:'n-q3', no:'E903', qh:'0badf00d', at: Date.now()-5, ok:false, picks:[1], results:[false], mode:'output', subject:'電力', device:'dX'}])")
    imp = P.js("()=>store.d.history.find((h)=>h.id==='n-q3')")
    assert imp["no"] == "E903" and imp["qh"] == "0badf00d", imp


@test
def kotan_hidden(P):
    # 作りものの工担問題と電験問題。工担はふだん隠れ、設定で戻せる。問題と記録は消えない
    qs = [
        {"id": "kt-x1", "subject": "工担基礎", "unit": "テスト", "source": "工担テスト 1", "order": 1,
         "text": "工担テスト{{1}}。", "blanks": [{"label": "1", "choices": ["あ", "い"], "answer": 0}], "explanation": ""},
        {"id": "kt-x2", "subject": "工担法規", "unit": "テスト", "source": "工担テスト 2", "order": 2,
         "text": "工担テスト2{{1}}。", "blanks": [{"label": "1", "choices": ["あ", "い"], "answer": 1}], "explanation": ""},
    ]
    P.paste(F.pack_file())
    P.paste(json.dumps({"format": "denken3-drill/pack-v1", "title": "工担テスト", "questions": qs}, ensure_ascii=False))
    assert P.js("()=>Object.keys(store.d.questions).filter((id)=>id.startsWith('kt-')).length") == 2
    P.js("()=>{ store.d.history.push({id:'kt-x1', at: Date.now()-9, ok:false, picks:[1], results:[false], mode:'output', subject:'工担基礎'}); store.d.progress['kt-x1']={n:1,ok:0,streak:0,weak:true,last:'ng',at:Date.now()-9}; store.save(); }")
    assert P.js("()=>allQ().some((q)=>q.id.startsWith('kt-'))") is False
    assert P.js("()=>weakQ().length") == 0
    assert P.js("()=>(searchQ('工担テスト')||[]).length") == 0
    P.open("#/list"); P.pg.wait_for_timeout(300)
    assert P.pg.locator('.qrow[data-id^="kt-"]').count() == 0
    # 途中のセッションに入っていてもとばす
    P.js("()=>{ startSession('output', ['kt-x1','t-q1']); }"); P.pg.wait_for_timeout(300)
    assert P.js("()=>store.d.session.cur.id") == "t-q1"
    # 設定：数と表示のスイッチ。記録は残っている
    P.open("#/settings"); P.js("()=>viewSettings()")
    assert "工担 2デジ（2問）を表示する" in P.pg.inner_text("#app")
    assert P.js("()=>store.d.history.some((h)=>h.id==='kt-x1')") is True
    P.pg.check('[data-act="show-kotan"]'); P.pg.wait_for_timeout(200)
    assert P.js("()=>allQ().filter((q)=>q.id.startsWith('kt-')).length") == 2
    assert P.js("()=>weakQ().map((q)=>q.id)") == ["kt-x1"]
    P.reload()
    assert P.js("()=>store.d.ui.showKotan") is True
    P.open("#/settings"); P.js("()=>viewSettings()")
    P.pg.uncheck('[data-act="show-kotan"]'); P.pg.wait_for_timeout(200)
    assert P.js("()=>allQ().some((q)=>q.id.startsWith('kt-'))") is False


@test
def kind_switch(P):
    # 作りものの問題。kind あり・番号あり・教材の□・単元「過去問…」・どちらでもないもの
    def q(i, **kw):
        base = {"id": f"k-q{i}", "subject": "理論", "unit": "種類テスト", "source": f"テスト {i}", "order": i,
                "text": f"種類テスト {i} の答えは{{{{1}}}}。", "blanks": [{"label": "1", "choices": ["あ", "い"], "answer": 0}], "explanation": ""}
        base.update(kw); return base
    qs = [q(1, kind="past"), q(2, no="T901"), q(3, source="理論 □9"), q(4, subject="電力", unit="過去問 テスト"),
          q(5, kind="drill", no="T902"), q(6), q(7, kind="what")]
    P.paste(json.dumps({"format": "denken3-drill/pack-v1", "title": "種類テスト", "questions": qs}, ensure_ascii=False))
    kinds = P.js("()=>['k-q1','k-q2','k-q3','k-q4','k-q5','k-q6','k-q7'].map((id)=>kindOf(store.d.questions[id]))")
    assert kinds == ["past", "past", "drill", "past", "drill", None, None], kinds
    assert P.js("()=>[store.d.questions['k-q1'].kind, store.d.questions['k-q7'].kind ?? null]") == ["past", None]
    # 一覧：切り替えで絞れて、選んだものを覚える
    P.open("#/list")
    assert P.pg.locator('.chips.kinds .chip').count() == 3
    P.pg.click('.chips.kinds [data-v="drill"]'); P.pg.wait_for_timeout(200)
    ids = P.js("()=>[...document.querySelectorAll('.qrow')].map((e)=>e.dataset.id)")
    assert sorted(ids) == ["k-q3", "k-q5"], ids
    P.reload(); P.open("#/list")
    assert P.js("()=>store.d.ui.kind") == "drill"
    assert P.pg.get_attribute('.chips.kinds [data-v="drill"]', "aria-pressed") == "true"
    # ランダム演習：ドリルだけで回り続ける（一巡しても過去問が混ざらない）
    P.open("#/random"); P.pg.click('[data-act="start"]'); P.pg.wait_for_timeout(300)
    seen = set()
    for _ in range(6):
        seen.add(P.js("()=>store.d.session.queue[store.d.session.pos]"))
        P.js("()=>nextQuestion()")
    assert seen == {"k-q3", "k-q5"}, seen
    assert P.js("()=>store.d.session.kind") == "drill"
    # 過去問：科目チップも過去問の中だけで数える
    P.open("#/random"); P.pg.click('.chips.kinds [data-v="past"]'); P.pg.wait_for_timeout(200)
    assert "過去問・全科目（3問）" in P.pg.inner_text('[data-act="start"]')
    P.pg.click('.chips:not(.kinds) [data-v="電力"]'); P.pg.wait_for_timeout(200)
    assert "過去問・電力（1問）" in P.pg.inner_text('[data-act="start"]')
    # どちらでもない問題は「すべて」でだけ出る
    P.open("#/list"); P.pg.click('.chips.kinds [data-v="all"]'); P.pg.click('.chips:not(.kinds) [data-v="all"]'); P.pg.wait_for_timeout(200)
    assert P.pg.locator('.qrow[data-id="k-q6"]').count() == 1
    # 苦手克服：ドリルの苦手が無ければ、表示は「すべて」に戻る（覚えた選択は変えない）
    P.js("()=>{ store.d.progress['k-q2']={weak:true,n:1,ok:0,last:'ng'}; store.d.ui.kind='drill'; store.save(); }")
    P.open("#/weak")
    assert P.pg.get_attribute('.chips.kinds [data-v="all"]', "aria-pressed") == "true"
    assert P.pg.locator('.qrow[data-id="k-q2"]').count() == 1
    assert P.js("()=>store.d.ui.kind") == "drill"


@test
def list_search(P):
    # 作りものの問題。番号つき・教材の □ 番号つき・番号が似ているもの
    def q(i, **kw):
        base = {"id": f"s-q{i}", "subject": "理論", "unit": "検索テスト", "source": f"テスト {i}", "order": i,
                "text": f"検索テスト {i} の答えは{{{{1}}}}。", "blanks": [{"label": "1", "choices": ["あ", "い"], "answer": 0}], "explanation": ""}
        base.update(kw); return base
    qs = [q(1, no="T905", source="T905（テスト 問5）"), q(2, source="理論 □9"), q(3, source="理論 □90"), q(4, text="フランシス水車の問題{{1}}")]
    P.paste(json.dumps({"format": "denken3-drill/pack-v1", "title": "検索テスト", "questions": qs}, ensure_ascii=False))
    P.open("#/list")
    rows = lambda: P.js("()=>[...document.querySelectorAll('#listbody .qrow')].map((e)=>e.dataset.id)")
    def search(text):
        P.pg.fill('[data-act="qsearch"]', text); P.pg.wait_for_timeout(300)
    search("t905"); assert rows() == ["s-q1"], rows()
    search("T5"); assert rows() == [], rows()          # T5 は T005 として探す
    search("T0905"); assert rows() == ["s-q1"], rows()  # 頭の 0 は落として探す
    search("理論9"); assert rows() == ["s-q2"], rows()   # ぴったり合うものがあればそれだけ
    search("理論 9"); assert rows() == ["s-q2"], rows()
    search("ﾌﾗﾝｼｽ"); assert rows() == ["s-q4"], rows()   # 問題文にも当たる（半角カナも）
    assert "1件" in P.pg.inner_text(".topbar")
    # 結果は一覧に戻っても残り、切り替えのチップは出ない
    P.pg.click('.qrow[data-id="s-q4"]'); P.pg.wait_for_timeout(300)
    assert P.js("()=>location.hash") == "#/play"
    P.open("#/list")
    assert P.pg.input_value('[data-act="qsearch"]') == "ﾌﾗﾝｼｽ" and rows() == ["s-q4"]
    assert P.pg.locator('#listbody .chips').count() == 0
    # Enter で 1 件ならそのまま開く
    P.pg.fill('[data-act="qsearch"]', "T905"); P.pg.press('[data-act="qsearch"]', "Enter"); P.pg.wait_for_timeout(300)
    assert P.js("()=>[location.hash, store.d.session.queue]") == ["#/play", ["s-q1"]]
    # 空にすると元の一覧（チップあり）
    P.open("#/list"); search("")
    assert P.pg.locator('#listbody .chips.kinds').count() == 1 and len(rows()) == 4
    # 長い一覧をスクロールしても、検索欄は画面の上に残る
    many = [q(10 + i) for i in range(40)]
    P.paste(json.dumps({"format": "denken3-drill/pack-v1", "title": "検索テスト2", "questions": many}, ensure_ascii=False))
    P.open("#/list"); P.pg.wait_for_timeout(200)
    P.js("()=>window.scrollTo(0, 2000)"); P.pg.wait_for_timeout(200)
    top = P.js("()=>[window.scrollY, document.querySelector('[data-act=qsearch]').getBoundingClientRect().top, getComputedStyle(document.querySelector('.listhead')).backgroundColor]")
    assert top[0] > 1000 and 0 <= top[1] < 120, top
    assert not top[2].startswith("rgba(") and top[2] != "transparent", top


@test
def list_search_number(P):
    # 数字だけなら、番号の数字がぴったり合う過去問を科目の順で先頭に。ほかに数字を含む問題はその下に今までの順で続く
    def q(i, subject, **kw):
        base = {"id": f"n-q{i}", "subject": subject, "unit": "番号テスト", "source": f"番号テスト {i}", "order": i,
                "text": f"番号テスト {i} の答えは{{{{1}}}}。", "blanks": [{"label": "1", "choices": ["あ", "い"], "answer": 0}], "explanation": ""}
        base.update(kw); return base
    qs = [q(1, "理論", no="T928", source="R3 問28", text="828 V を加えた{{1}}"),   # 数字を含むだけ（番号は合わない）
          q(2, "理論", no="T289", source="R5上 問9"),
          q(3, "電力", no="E289", source="R7下 問5"),
          q(4, "電力", no="E928", source="H30 問289"),                              # 出典に 289 を含むだけ
          q(5, "理論", no="T005", source="R6上 問5")]
    P.paste(json.dumps({"format": "denken3-drill/pack-v1", "title": "番号テスト", "questions": qs}, ensure_ascii=False))
    P.open("#/list")
    rows = lambda: P.js("()=>[...document.querySelectorAll('#listbody .qrow')].map((e)=>e.dataset.id)")
    def search(text):
        P.pg.fill('[data-act="qsearch"]', text); P.pg.wait_for_timeout(300)
    search("289"); r = rows()
    assert r[:2] == ["n-q2", "n-q3"] and "n-q4" in r[2:], r   # 理論 T289・電力 E289 が上、出典に 289 を含む E928 はその下
    assert P.pg.locator('#listbody .group-h[data-top]').count() == 1
    assert "289" in P.pg.inner_text('#listbody .group-h[data-top]')
    search("０２８９"); assert rows()[:2] == ["n-q2", "n-q3"], rows()   # 全角・頭の 0 でも同じ
    search("928"); assert rows()[:2] == ["n-q1", "n-q4"], rows()
    search("5"); assert rows()[0] == "n-q5", rows()                     # 1 桁は T005 に当たる
    search("T289"); assert rows() == ["n-q2"], rows()                   # 科目の字つきは今までどおりその問題だけ
    search("番号テスト"); assert len(rows()) == 5 and P.pg.locator('#listbody .group-h[data-top]').count() == 0
    # 番号が合う問題が 1 つなら、ほかに数字を含む問題があっても Enter でそれを開く
    P.pg.fill('[data-act="qsearch"]', "5"); P.pg.press('[data-act="qsearch"]', "Enter"); P.pg.wait_for_timeout(300)
    assert P.js("()=>[location.hash, store.d.session.queue]") == ["#/play", ["n-q5"]]
    # 2 つ合うときは開かずに一覧のまま
    P.open("#/list")
    P.pg.fill('[data-act="qsearch"]', "289"); P.pg.press('[data-act="qsearch"]', "Enter"); P.pg.wait_for_timeout(300)
    assert P.js("()=>location.hash") == "#/list"


@test
def figure_white_panel(P):
    # 作りものの図：黒線の画像だけの図（ink）と、線で描いた図。暗い画面で、画像の図だけ白い台に乗る
    png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
    ink = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image class="ink" href="{png}" width="10" height="10"/></svg>'
    vec = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><line x1="0" y1="0" x2="10" y2="10" stroke="currentColor"/></svg>'
    q = {"id": "f-q1", "subject": "理論", "unit": "図テスト", "source": "図 1", "order": 1, "text": "図テスト{{1}}",
         "blanks": [{"label": "1", "choices": ["あ", "い"], "answer": 0}], "explanation": "", "figures": [ink, vec]}
    P.paste(json.dumps({"format": "denken3-drill/pack-v1", "title": "図テスト", "questions": [q]}, ensure_ascii=False))
    P.js("()=>{document.documentElement.dataset.theme='dark'}")
    P.js("()=>startSession('list',['f-q1'],0)"); P.pg.wait_for_timeout(300)
    P.js("()=>{document.documentElement.dataset.theme='dark'}")
    figs = P.js("()=>[...document.querySelectorAll('.qtext .figure')].map((f)=>[f.classList.contains('has-ink'), getComputedStyle(f).backgroundColor, getComputedStyle(f.querySelector('image')||f).filter])")
    assert len(figs) == 2, figs
    assert figs[0][0] and figs[0][1] == "rgb(255, 255, 255)" and figs[0][2] == "none", figs
    assert not figs[1][0] and figs[1][1] != "rgb(255, 255, 255)", figs
    # 拡大しても白い台のまま
    P.pg.click(".qtext .figure.has-ink"); P.pg.wait_for_timeout(200)
    assert P.js("()=>getComputedStyle(document.querySelector('.zoom-inner')).backgroundColor") == "rgb(255, 255, 255)"


# ---------------- 設定の入口（v1.27.0） ----------------
@test
def settings_one_send_button(P):
    """解き終わったあとの大きいボタンは「新しい解答を Drive に送る」1 つ。ほかの出し方・バックアップの細かいのはたたむ。"""
    P.paste(F.pack_file())
    P.open("#/settings")
    ids = P.js("()=>[...document.querySelectorAll('#app > section, #app > details')].map(e=>e.id).filter(Boolean)")
    assert ids[:4] == ["since", "sync", "import", "backup"], ids
    prim = P.js("()=>[...document.querySelectorAll('#since .btn.primary')].map(b=>b.dataset.act)")
    assert prim == ["drive-since"], prim
    assert P.js("()=>document.getElementById('since-more').open") is False
    assert P.js("()=>!!document.querySelector('#since-more [data-act=\"export-since\"]') && !!document.querySelector('#since-more #today [data-act=\"export-today\"]')")
    assert P.js("()=>!!document.querySelector('#import #drive [data-drive=\"list\"]')")
    assert P.js("()=>!!document.querySelector('#backup .btn.primary[data-drive=\"backup\"]') && !!document.querySelector('#backup-more [data-drive=\"history\"]')")
    # 共有用ファイルが決まるまでは「記録をそろえる」を開いておく。決まったらたたむ
    assert P.js("()=>document.getElementById('sync').open") is True
    P.js("()=>{ store.d.ui.kaoriFileId='K1'; viewSettings(); }")
    assert P.js("()=>document.getElementById('sync').open") is False
    assert "共有用ファイルも直近7日" in P.pg.inner_text("#since")
    seen = P.js("""()=>[...document.querySelectorAll('#app button, #app label.btn')]
      .filter(b=>b.offsetParent && /Drive|書き出|共有|保存|そろえ|送る|読み込|バックアップ/.test(b.textContent)).map(b=>b.textContent.trim())""")
    assert len(seen) <= 3, seen


@test
def drive_status_near_button(P):
    """Drive の作業中・失敗の知らせは、押したボタンの欄に出る。送るは新しい分がなくても共有用ファイルを書く。"""
    st = {"fail": False, "kpatch": [], "new": []}

    def api(route):
        req = route.request
        u = urllib.parse.unquote(req.url)
        body = req.post_data or ""
        if st["fail"] and req.method in ("POST", "PATCH"):
            return route.fulfill(status=500, body='{"error":{"message":"boom"}}', content_type="application/json")
        if req.method == "PATCH" and "/files/K1" in u:
            st["kpatch"].append(body)
            return route.fulfill(body='{"id":"K1"}', content_type="application/json")
        if "fields=version" in u:
            return route.fulfill(body='{"version":"1"}', content_type="application/json")
        if "upload/drive" in u:
            if "denken3-new-" in body:
                st["new"].append(body)
            return route.fulfill(body='{"id":"N1"}', content_type="application/json")
        if "name='denken3-drill'" in u:
            return route.fulfill(body='{"files":[{"id":"F1","name":"denken3-drill"}]}', content_type="application/json")
        return route.fulfill(body='{"files":[]}', content_type="application/json")

    P.ctx.route("https://www.googleapis.com/**", api)
    P.paste(F.pack_file())
    P.js("()=>{ store.d.ui.kaoriFileId='K1'; store.d.history.push({id:'t-q1', at:Date.now()-60000, ok:true, picks:[0], results:[true], mode:'list', subject:'理論'}); store.save(); }")
    P.open("#/settings")
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); }")
    P.pg.click('[data-act="drive-since"]'); P.pg.wait_for_timeout(1200)
    assert len(st["new"]) == 1 and '"scope":"since"' in st["new"][0], st
    assert len(st["kpatch"]) == 1 and '"scope":"week"' in st["kpatch"][0]
    # もう一度：新しい分はない。新しいファイルは作らず、共有用ファイルだけ書く
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); }")
    P.pg.click('[data-act="drive-since"]'); P.pg.wait_for_timeout(1200)
    assert len(st["new"]) == 1 and len(st["kpatch"]) == 2, st
    # バックアップの失敗はバックアップの欄に
    st["fail"] = True
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); }")
    P.pg.click('[data-drive="backup"]'); P.pg.wait_for_timeout(1000)
    assert P.pg.query_selector("#backup .drive-err") and not P.pg.query_selector("#since .drive-err") and not P.pg.query_selector("#drive .drive-err")
    # そろえるの失敗はそろえるの欄に（前の知らせは消える）
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); }")
    P.click_in('[data-drive="sync"]'); P.pg.wait_for_timeout(1000)
    assert P.pg.query_selector("#sync .drive-err") and not P.pg.query_selector("#backup .drive-err")


@test
def question_to_calc(P):
    """問題画面から、つながっている途中式へ。戻ると同じ問題。記録は増えない。"""
    P.paste(F.pack_file())
    P.js("""()=>{ calcApply([
      {id:'t-q1-calc', subject:'理論', unit:'テスト', title:'問1 の途中式', vars:{}, text:'問1', steps:[{name:'I',label:'電流',expr:'2'},{name:'P',label:'電力',expr:'4'}], explanation:'x'},
      {id:'t-q2a-calc', subject:'理論', unit:'テスト', title:'問2(a)', vars:{}, text:'問2a', steps:[{name:'A',label:'a',expr:'1'}], explanation:'', figuresFrom:'t-q2'},
      {id:'t-q2b-calc', subject:'理論', unit:'テスト', title:'問2(b)', vars:{}, text:'問2b', steps:[{name:'B',label:'b',expr:'1'}], explanation:'', figuresFrom:'t-q2'}]);
      store.save(); }""")
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q1"]'); P.pg.wait_for_timeout(300)
    b = P.pg.query_selector('[data-act="to-calc"]')
    assert b and b.get_attribute("data-id") == "t-q1-calc" and "2段" in b.inner_text()
    b.click(); P.pg.wait_for_timeout(300)
    assert P.js("()=>[location.hash, store.d.calc.live.id]") == ["#/calcplay", "t-q1-calc"]
    assert P.pg.get_attribute(".topbar a", "href") == "#/play"
    P.js("()=>{ store.d.calc.live.done=true; store.save(); calcRender(); }")
    P.pg.click('.c-done a.btn.primary:has-text("問題に戻る")'); P.pg.wait_for_timeout(300)
    assert P.js("()=>[location.hash, store.d.session.cur.id, store.d.history.length]") == ["#/play", "t-q1", 0]
    # B 問題は (a)(b) の 2 つ、途中式のない問題には出さない
    assert P.js("()=>calcForQuestion('t-q2').map(t=>t.id)") == ["t-q2a-calc", "t-q2b-calc"]
    assert P.js("()=>calcForQuestion('t-q4').length") == 0
    P.js("()=>{ store.d.session.pos=store.d.session.queue.indexOf('t-q4'); store.d.session.cur=null; viewPlay(); }")
    assert not P.pg.query_selector('[data-act="to-calc"]')
    # 計算練習の一覧から開いたときの戻るは一覧
    P.js("()=>calcStart('t-q2a-calc')"); P.pg.wait_for_timeout(200)
    assert P.pg.get_attribute(".topbar a", "href") == "#/calc"


# ---------------- 古い版で上書きしない・重複表の直し（v1.36.0） ----------------
def _gq(i, ver, no=None, **kw):
    q = {"id": i, "subject": "理論", "unit": "版テスト", "source": f"{no or i}（テスト）", "order": 1, "text": f"版テスト {ver} の答えは{{{{1}}}}。",
         "blanks": [{"label": "1", "choices": ["あ", "い", "う"], "answer": 0}], "explanation": ""}
    if no:
        q["no"] = no
    q.update(kw)
    return q


def _gpack(ver, at, ids=("r6f-91", "x-q1"), **kw):
    d = {"format": "denken3-drill/pack-v1", "title": f"版テスト {ver}", "questions": [_gq(i, ver) for i in ids],
         "templates": [dict(F.TEMPLATES[0], title=f"途中式 {ver}")], "cards": [dict(F.CARDS[0], front=f"カード {ver}")]}
    if at:
        d["createdAt"] = at
    d.update(kw)
    return json.dumps(d, ensure_ascii=False)


VERS = "()=>[store.d.questions['r6f-91'].text, store.d.questions['x-q1'].text, store.d.cards['t-card1'].front, calcData().templates['t-calc1'].title].map(t=>(t.match(/[旧新]\\d?/)||[''])[0])"
OLD, NEW = "2026-12-26T00:00:00Z", "2026-12-26T01:00:00Z"


@test
def old_pack_never_overwrites(P):
    P.paste(_gpack("旧", OLD))
    P.js("()=>{ store.d.progress['x-q1']={n:3,ok:2,streak:0,weak:true}; store.d.history.push({id:'x-q1',at:1,ok:false,picks:[1],results:[false]}); store.save(); }")
    # 旧 → 新：入れかわる
    P.paste(_gpack("新", NEW))
    assert P.js(VERS) == ["新"] * 4 and "更新 2問" in P.toast(), P.toast()
    # 同じ版・入れ直し：変わりなし
    P.paste(_gpack("新", NEW))
    assert P.js(VERS) == ["新"] * 4 and "変わりなし 2問" in P.toast() and "更新 0問" in P.toast(), P.toast()
    # 新 → 旧：入れない（問題・途中式・カードとも）。無い問題だけは足す
    P.paste(_gpack("旧", OLD, ids=("r6f-91", "x-q1", "x-q2")))
    assert P.js(VERS) == ["新"] * 4, P.js(VERS)
    assert "新規 1問" in P.toast() and "入れなかった 2問" in P.toast() and "端末の問題のほうが新しい" in P.toast(), P.toast()
    assert P.js("()=>store.d.questions['x-q2'].text.includes('旧')")
    # 作った時刻のないファイル（単体の問題・カード・途中式も）では上書きしない
    P.paste(_gpack("旧", None)); assert P.js(VERS) == ["新"] * 4
    P.paste(json.dumps({"format": "denken3-drill/v1", "questions": [_gq("x-q1", "旧")]})); assert P.js(VERS) == ["新"] * 4
    P.paste(json.dumps({"format": "denken3-drill/cards-v1", "cards": [dict(F.CARDS[0], front="カード 旧")]})); assert P.js(VERS) == ["新"] * 4
    P.paste(json.dumps({"format": "denken3-drill/calc-v1", "templates": [dict(F.TEMPLATES[0], title="途中式 旧")]})); assert P.js(VERS) == ["新"] * 4
    # 読み込み直しても印は残り、学習記録もそのまま
    P.reload()
    P.paste(_gpack("旧", OLD)); assert P.js(VERS) == ["新"] * 4
    assert P.js("()=>[store.d.progress['x-q1'].n, store.d.history.length]") == [3, 1]
    # 消したあとは、古いパックでも入る。そのあと新しいパックで新しくなる
    P.js("()=>{ store.d.questions={}; store.d.cards={}; calcData().templates={}; store.touch('all'); return store.flush(); }")
    P.paste(_gpack("旧", OLD)); assert P.js(VERS) == ["旧"] * 4
    P.paste(_gpack("新", NEW)); assert P.js(VERS) == ["新"] * 4


@test
def old_pack_on_unmarked_device(P):
    # v1.35.0 までに入れた問題には版の印がない。いま配っている版より古いパックでは上書きしない
    unmark = "()=>{ Object.values(store.d.questions).forEach(q=>{ delete q.pv; }); store.touch('questions'); return store.flush(); }"
    P.paste(_gpack("新", NEW)); P.js(unmark)
    P.paste(_gpack("旧", "2026-12-14T00:00:00Z"))
    assert P.js("()=>store.d.questions['r6f-91'].text.includes('新')"), "過去問が古いパックで戻った"
    P.paste(_gpack("旧", "2026-12-25T02:10:00Z"))   # 図がまちがっていた版
    assert P.js("()=>store.d.questions['r6f-91'].text.includes('新')")
    # 印のない古い問題は、新しいパックで新しくなる
    P.js("()=>{ store.d.questions={}; }")
    P.paste(_gpack("旧", "2026-12-14T00:00:00Z")); P.js(unmark)
    P.paste(_gpack("新", "2026-12-25T23:44:11Z"))
    assert P.js("()=>store.d.questions['r6f-91'].text.includes('新') && store.d.questions['r6f-91'].pv>0")
    # 番号の形ごとの、いま配っている版
    day = P.js("()=>['h25-01','r2-18','r3-01','r8f-01','c-ohm','denryoku-h27-01','kikai-r8f-18','houki-h25-01','riron-001','denryoku-001','gal-ac-pf-1','card-1','kt-r7-1-d01','x-1'].map(i=>floorOf(i)?new Date(floorOf(i)).toISOString().slice(5,16):'')")
    assert day == ["12-25T02:10"] * 2 + ["12-25T23:44"] * 3 + ["12-14T00:35", "12-25T01:39", "12-25T02:41"] + ["11-21T00:00"] * 4 + ["12-07T00:00", ""], day


@test
def restore_keeps_newer(P):
    P.paste(_gpack("旧", OLD))
    P.js("()=>{ store.d.progress['x-q1']={n:1,ok:0,streak:0,weak:true}; }")
    bk = P.js("()=>JSON.stringify({format:'denken3-drill/backup-v1',data:store.d})")
    P.paste(_gpack("新", NEW, ids=("r6f-91", "x-q1", "x-q9")))
    P.js("()=>{ store.d.progress={}; }")
    P.js("(t)=>restoreBackup(t)", bk); P.pg.wait_for_timeout(300)
    assert P.js(VERS) == ["新"] * 4 and P.js("()=>!!store.d.questions['x-q9']")
    assert "今の端末のものを残しました" in P.toast(), P.toast()
    assert P.js("()=>store.d.progress['x-q1'].n") == 1


@test
def drive_bulk_import(P):
    files = {"A": ["denken3-pack_旧.json", "2026-12-26T00:10:00Z", _gpack("旧", OLD)],
             "B": ["denken3-pack_新.json", "2026-12-26T01:10:00Z", _gpack("新", NEW)],
             "K": ["denken3-pack_工担2デジ.json", "2026-12-07T00:00:00Z", _gpack("工担", OLD, ids=("kt-1",))],
             "H": ["denken3-new-1_2.json", "2026-12-26T02:00:00Z", "{}"]}
    got = []

    def api(route):
        u = route.request.url
        if "alt=media" in u:
            i = u.split("files/")[1][0]; got.append(i)
            return route.fulfill(body=files[i][2], content_type="application/json")
        if "denken3-drill" in u.replace("%27", "'"):
            return route.fulfill(body='{"files":[{"id":"F1","name":"denken3-drill"}]}', content_type="application/json")
        return route.fulfill(body=json.dumps({"files": [{"id": k, "name": v[0], "modifiedTime": v[1], "size": "100"} for k, v in files.items()]}), content_type="application/json")

    st = "()=>Object.fromEntries((drive.files||[]).filter(driveIsPack).map(f=>[f.id,drivePackState(f)]))"
    P.ctx.route("https://www.googleapis.com/**", api)
    P.open("#/settings")
    P.js("()=>{ window.driveToken=()=>Promise.resolve('tok'); }")
    P.pg.click('[data-drive="list"]'); P.pg.wait_for_timeout(400)
    assert P.js(st) == {"A": "todo", "B": "todo", "K": "todo"}, P.js(st)
    assert "まだのパックが 2個" in P.pg.inner_text('[data-slot="drive"]')
    P.pg.click('[data-drive="all"]'); P.pg.wait_for_timeout(900)
    assert got == ["A", "B"], got  # 表示を切っている工担は入れない
    assert P.js(VERS) == ["新"] * 4
    assert P.js(st) == {"A": "old", "B": "done", "K": "todo"}, P.js(st)
    t = P.pg.inner_text('[data-slot="drive"]')
    assert "2個のパックを取り込みました" in t and "取り込み済み" in t and "古い版（取り込まなくて大丈夫）" in t, t
    # もう一度押しても、することはない
    P.pg.click('[data-drive="all"]'); P.pg.wait_for_timeout(500)
    assert got == ["A", "B"] and "新しく取り込むものはありません" in P.pg.inner_text('[data-slot="drive"]')
    # 古いほうを自分で選んでも、新しい問題は残る
    P.pg.click('[data-drive="get"][data-id="A"]'); P.pg.wait_for_timeout(500)
    assert P.js(VERS) == ["新"] * 4 and P.js(st)["A"] == "old"
    # Drive のファイルが新しくなったら「新しくなりました」。端末から問題が消えたら「まだ」に戻る
    files["B"][1] = "2026-12-26T03:00:00Z"
    P.pg.click('[data-drive="list"]'); P.pg.wait_for_timeout(400)
    assert P.js(st)["B"] == "new"
    P.js("()=>{ store.d.questions={}; }")
    assert P.js(st)["B"] == "todo" and P.js(st)["A"] == "todo"
    got.clear()
    P.pg.click('[data-drive="all"]'); P.pg.wait_for_timeout(900)
    assert got == ["A", "B"] and P.js(VERS) == ["新"] * 4 and P.js(st)["B"] == "done"


class FakeDrive:
    """本物の Drive の代わり（v1.37.0）。2 台のページで同じものを使えば、2 台の書き合いを確かめられる。"""
    FOLDER = "application/vnd.google-apps.folder"

    def __init__(self):
        self.f, self.n, self.log = {}, 0, []
        self.fail = {}             # id → 返す状態（中身を読むとき）
        self.f["F1"] = {"id": "F1", "name": "denken3-drill", "mimeType": self.FOLDER, "parents": ["root"], "version": 1}

    def put(self, name, body, fid=None, **kw):
        self.n += 1
        fid = fid or f"N{self.n}"
        self.f[fid] = dict({"id": fid, "name": name, "parents": ["F1"], "body": body if isinstance(body, str) else json.dumps(body, ensure_ascii=False), "version": 1,
                            "createdTime": f"2026-12-01T00:00:{self.n:02d}Z", "modifiedTime": f"2026-12-26T00:00:{self.n:02d}Z", "shared": False}, **kw)
        return fid

    def named(self, name):
        return [x for x in self.f.values() if x["name"].startswith(name)]

    def sync(self):
        return json.loads(self.named("denken3-回答履歴_同期.json")[0]["body"])

    def _find(self, q):
        import re
        out = [x for x in self.f.values()]
        m = re.search(r"name='([^']*)'", q)
        if m: out = [x for x in out if x["name"] == m[1]]
        m = re.search(r"name contains '([^']*)'", q)
        if m: out = [x for x in out if x["name"].startswith(m[1])]
        m = re.search(r"'([^']*)' in parents", q)
        if m: out = [x for x in out if m[1] in x["parents"]]
        if "'me' in owners" in q: out = [x for x in out if not x.get("foreign")]
        if "mimeType!=" in q: out = [x for x in out if x.get("mimeType") != self.FOLDER]
        if "mimeType='" in q: out = [x for x in out if x.get("mimeType") == self.FOLDER]
        return [{k: v for k, v in x.items() if k not in ("body", "foreign")} | {"version": str(x["version"])} for x in out]

    def __call__(self, route):
        req = route.request
        u = urllib.parse.urlparse(req.url)
        qs = urllib.parse.parse_qs(u.query)
        ok = lambda o: route.fulfill(body=o if isinstance(o, str) else json.dumps(o, ensure_ascii=False), content_type="application/json")
        fid = u.path.split("/files/")[1] if "/files/" in u.path else ""
        if "/permissions" in u.path:
            return route.fulfill(status=404, body="{}", content_type="application/json")
        if req.method == "GET" and not fid:
            return ok({"files": self._find(qs.get("q", [""])[0])})
        if req.method == "GET":
            if fid in self.fail: return route.fulfill(status=self.fail[fid], body="{}", content_type="application/json")
            if fid not in self.f: return route.fulfill(status=404, body="{}", content_type="application/json")
            x = self.f[fid]
            return ok(x["body"]) if qs.get("alt") == ["media"] else ok({k: v for k, v in x.items() if k != "body"} | {"version": str(x["version"])})
        if req.method == "PATCH":
            x = self.f[fid]
            x["body"] = req.post_data; x["version"] += 1
            self.log.append(("PATCH", x["name"]))
            return ok({"id": fid, "version": str(x["version"])})
        if req.method == "POST" and "upload/" in u.path:
            raw = (req.post_data_buffer or b"").decode("utf-8", "replace")
            meta = json.loads(raw.split("\r\n\r\n")[1].split("\r\n--")[0])
            nid = self.put(meta["name"], raw.split("\r\n\r\n")[2].rsplit("\r\n--", 1)[0], parents=meta.get("parents", ["root"]))
            self.log.append(("POST", meta["name"]))
            return ok({"id": nid})
        return ok({"files": []})


LIVE = "()=>{ drive.token='tok'; drive.exp=Date.now()+3600000; drive.confirmWait=0; }"  # ログインが生きている
KEY = "AIzaTEST_key-0123456789abcdef"


def _use(P, D):
    P.ctx.route("https://www.googleapis.com/**", D)


def _ans(qid, at, ok=True, dev="dOTHER"):
    return {"id": qid, "at": at, "ok": ok, "picks": [1], "results": [ok], "mode": "output", "subject": "理論", "device": dev}


def _solve(P, qid="t-q1", ok=True):
    """1 問だけの演習を始めて、答えて、終わりまで押す。"""
    P.js("([id,ok])=>{ startSession('list',[id]); const q=store.d.questions[id]; viewPlay(); store.d.session.cur.picks=q.blanks.map((b)=>ok?b.answer:(b.answer+1)%b.choices.length); grade(q); }", [qid, ok])
    P.js("()=>nextQuestion()")


@test
def auto_send_after_session(P):
    # 解き終わるたびに自動で送る：ログインが生きていればそのまま、無ければ閉じるだけのログイン画面を 1 回、だめなら件数と理由を出す
    import time
    now = int(time.time() * 1000)
    D = FakeDrive()
    D.put("denken3-回答履歴_同期.json", {"format": "denken3-drill/sync-v1", "history": [_ans("t-q2", now - 90000, False)]}, fid="S1")
    _use(P, D)
    P.paste(F.pack_file())
    # 一度も Drive とそろえていない端末では、勝手にログイン画面を出さない。送っていないことと、送るボタンは出す
    P.js("()=>{ window.__asks=[]; window.google={accounts:{oauth2:{initTokenClient:(o)=>({requestAccessToken:(p)=>{ window.__asks.push(p||null); window.__o=o; }})}}}; }")
    _solve(P); P.pg.wait_for_timeout(200)
    t = P.pg.inner_text('[data-slot="auto"]')
    assert P.js("()=>window.__asks.length") == 0 and "1件は、まだ Drive に送っていません" in t, t
    # 送るボタンを 1 回 → ログインして送る。次からは自動
    P.js("()=>{ drive.confirmWait=0; }")
    P.pg.click('[data-drive="auto"]'); P.pg.wait_for_timeout(100)
    assert P.js("()=>window.__asks") == [{"prompt": ""}], P.js("()=>window.__asks")
    assert "送っています" in P.pg.inner_text('[data-slot="auto"]')
    P.js("()=>window.__o.callback({access_token:'tok',expires_in:3600})"); P.pg.wait_for_timeout(700)
    assert "全部 Drive に送ってあります" in P.pg.inner_text('[data-slot="auto"]'), P.pg.inner_text("#app")
    assert len(D.sync()["history"]) == 2
    # ログインが生きているあいだは、解き終わるだけで送る（何も押さない・ログイン画面も出ない）
    _solve(P, ok=False); P.pg.wait_for_timeout(700)
    assert len(D.sync()["history"]) == 3 and P.js("()=>window.__asks.length") == 1
    assert P.js("()=>driveUnsent()") == 0
    # 送ったあとに △ を付けたら、もう一度送る分に戻る
    P.js("()=>{ startSession('list',['t-q1']); viewPlay(); const q=store.d.questions['t-q1']; store.d.session.cur.picks=[q.blanks[0].answer]; grade(q); }")
    P.open("#/list"); P.pg.wait_for_timeout(600)  # 途中で離れても送る
    assert len(D.sync()["history"]) == 4 and P.js("()=>driveUnsent()") == 0
    P.js("()=>toggleUnsure(store.d.questions['t-q1'])")
    assert P.js("()=>driveUnsent()") == 1
    P.js("()=>driveAuto()"); P.pg.wait_for_timeout(500)
    assert D.sync()["history"][-1].get("unsure") is True and P.js("()=>driveUnsent()") == 0
    # ログインが切れていて、ログイン画面を閉じた → 黙らない。同じ画面を何度も出さない
    P.js("()=>{ drive.token=''; }")
    _solve(P); P.pg.wait_for_timeout(100)
    assert P.js("()=>window.__asks.length") == 2
    P.js("()=>window.__o.error_callback({type:'popup_closed'})"); P.pg.wait_for_timeout(200)
    t = P.pg.inner_text('[data-slot="auto"]')
    assert "まだ Drive に送っていない解答が 1件" in t and "閉じました" in t and P.pg.query_selector('[data-drive="auto"]'), t
    _solve(P); P.pg.wait_for_timeout(200)
    assert P.js("()=>window.__asks.length") == 2 and "2件" in P.pg.inner_text('[data-slot="auto"]')
    P.open("#/")
    assert "まだ Drive に送っていない解答が 2件" in P.pg.inner_text("#app")
    # 送っている途中でログインが切れた（401）→ 送ったことにしない
    P.js(LIVE); P.ctx.route("https://www.googleapis.com/**", lambda r: r.fulfill(status=401, body="{}", content_type="application/json"))
    P.js("()=>driveAuto({hand:true})"); P.pg.wait_for_timeout(300)
    assert P.js("()=>driveUnsent()") == 2 and "ログインが切れました" in P.pg.inner_text('[data-slot="auto"]')
    # つながったら残りが入る
    P.ctx.route("https://www.googleapis.com/**", D)
    P.js(LIVE); P.js("()=>driveAuto()"); P.pg.wait_for_timeout(600)
    assert len(D.sync()["history"]) == 6 and P.js("()=>driveUnsent()") == 0
    # 切っておけば送らない
    P.js("()=>{ store.d.ui.autoSend=false; }")
    n = len(D.log); _solve(P); P.pg.wait_for_timeout(300)
    assert len(D.log) == n


@test
def auto_send_reaches_shared_file(P):
    # 12/29 に実機で起きた形：途中で一度送ったあとに解いた 2 問が、かおりが読む共有用ファイルに入らなかった。
    # 送っている途中でほかのアプリに移ると、同期ファイルまでは届いて、共有用ファイルの前で止まることがある
    import time
    D = FakeDrive()
    D.put("denken3-回答履歴_同期.json", {"format": "denken3-drill/sync-v1", "history": []}, fid="S1")
    D.put("denken3-回答_最新_共有用.json", "", fid="K1")
    _use(P, D)
    P.paste(F.pack_file()); P.js(LIVE)
    P.js("()=>{ drive.retryWait=300; store.d.ui.lastSync={at:1,imported:0,count:0,devices:1}; store.d.ui.syncBackup='x'; store.d.ui.kaoriFileId='K1'; }")
    shared = lambda: len(json.loads(D.f["K1"]["body"] or '{"history":[]}')["history"])
    # 共有用ファイルの手前で通信が切れた：全部送ったことにしない・理由と送るボタンを出す
    D.fail["K1"] = 500
    P.js("()=>{ drive.retryWait=60000; }")
    _solve(P); P.pg.wait_for_timeout(700)
    assert len(D.sync()["history"]) == 1 and shared() == 0
    t = P.pg.inner_text('[data-slot="auto"]')
    assert "全部 Drive に送ってあります" not in t and "1件" in t and P.pg.query_selector('[data-drive="auto"]'), t
    # アプリを閉じて開き直しても、まだ届いていないことを覚えている
    P.js("async()=>{ await store.flush(); }"); P.reload(); P.open("#/")
    assert "全部 Drive に送ってあります" not in P.pg.inner_text("#app") and P.pg.query_selector('[data-drive="auto"]')
    # アプリに戻ってきたら、押さなくても残りが届く
    D.fail.clear(); P.js(LIVE)
    P.js("()=>document.dispatchEvent(new Event('visibilitychange'))"); P.pg.wait_for_timeout(700)
    assert shared() == 1 and "全部 Drive に送ってあります" in P.pg.inner_text("#app")
    # 画面を開いたまま一度だけ失敗した：少し待って自分でやり直す
    P.js("()=>{ drive.retryWait=300; }"); D.fail["K1"] = 500
    _solve(P); P.pg.wait_for_timeout(250); D.fail.clear(); P.pg.wait_for_timeout(1200)
    assert shared() == 2
    # ログインが生きていれば、演習の途中でも 1 問ごとに送る（終わってすぐ別のアプリへ移っても間に合うように）
    P.js("()=>{ drive.soonWait=50; startSession('list',['t-q1','t-q2']); viewPlay(); const q=store.d.questions['t-q1']; store.d.session.cur.picks=q.blanks.map((b)=>b.answer); grade(q); }")
    P.pg.wait_for_timeout(700)
    assert P.js("()=>!!store.d.session && store.d.session.cur.graded") and shared() == 3 and len(D.sync()["history"]) == 3
    # 送ったあとの △ も共有用ファイルに届く
    P.js("()=>toggleUnsure(store.d.questions['t-q1'])"); P.pg.wait_for_timeout(700)
    assert json.loads(D.f["K1"]["body"])["history"][-1].get("unsure") is True
    # 見直しを待っているあいだに止まっても、共有用ファイルには先に届いている
    P.js("()=>{ drive.confirmWait=60000; const q=store.d.questions['t-q2']; nextQuestion(); store.d.session.cur.picks=q.blanks.map((b)=>b.answer); grade(q); }")
    P.pg.wait_for_timeout(700)
    assert shared() == 4 and P.js("()=>driveUnsent()") == 1


@test
def auto_send_never_shrinks_drive(P):
    # 空の端末・ファイルが読めないとき・検索に出てこないときに、Drive の良い記録を減らさない
    import time
    now = int(time.time() * 1000)
    good = [_ans("t-q1", now - 1000 * i, i % 3 > 0) for i in range(1, 41)]
    D = FakeDrive()
    D.put("denken3-回答履歴_同期.json", {"format": "denken3-drill/sync-v1", "pickerKey": KEY, "history": good}, fid="S1")
    _use(P, D)
    P.open("#/"); P.js(LIVE)
    # まっさらな端末からそろえる：Drive は 40 件のまま、端末に 40 件入る。空のバックアップは作らない
    P.js("async()=>{ await driveSync(); }")
    assert len(D.sync()["history"]) == 40 and P.js("()=>store.d.history.length") == 40
    assert D.sync()["pickerKey"] == KEY and not D.named("denken3-backup")
    # 消えたあと 1 問だけ解いた端末（問題は入れ直した・記録は空）から自動で送る
    P.js("()=>{ store.d=normalize(null); store.d.ui.lastSync={at:1,imported:0,count:0,devices:1}; }")
    P.paste(F.pack_file()); P.js(LIVE)
    _solve(P); P.pg.wait_for_timeout(700)
    assert len(D.sync()["history"]) == 41 and P.js("()=>store.d.history.length") == 41, len(D.sync()["history"])
    # 読めない（500）・中身がこわれている：書かずに、まだ送っていないと出す
    for how in ("500", "broken"):
        keep = D.f["S1"]["body"]
        if how == "500": D.fail["S1"] = 500
        else: D.f["S1"]["body"] = '{"hello":1}'
        n = len(D.log)
        _solve(P); P.pg.wait_for_timeout(500)
        assert len(D.log) == n, D.log[n:]
        assert "まだ Drive に送っていない解答" in P.pg.inner_text('[data-slot="auto"]')
        D.fail.clear(); D.f["S1"]["body"] = keep
    # 検索に出てこないが、前に書いた id では見つかる：新しく作らず、そこに足す
    find = D._find
    D._find = lambda q: [] if "同期.json" in q else find(q)
    P.js("()=>driveAuto()"); P.pg.wait_for_timeout(600)
    D._find = find
    assert len(D.named("denken3-回答履歴_同期.json")) == 1 and len(D.sync()["history"]) == 43
    # 見つからないあいだに別の端末が作っていた：上書きせず 2 つ目を作り、次で合わせる
    del D.f["S1"]
    def late():
        D.put("denken3-回答履歴_同期.json", {"format": "denken3-drill/sync-v1", "history": [_ans("t-q2", now - 5)]}, fid="S2")
    seen = []
    def find2(q):
        if "同期.json" in q and not seen:
            seen.append(1); late(); return []
        return find(q)
    D._find = find2
    _solve(P); P.pg.wait_for_timeout(700)
    D._find = find
    assert len(D.named("denken3-回答履歴_同期.json")) == 2 and len(json.loads(D.f["S2"]["body"])["history"]) == 1
    _solve(P); P.pg.wait_for_timeout(700)
    assert len(json.loads(D.f["S2"]["body"])["history"]) == 46, len(json.loads(D.f["S2"]["body"])["history"])
    # だれかが同じ名前のファイルを共有してきても、読まない・書かない
    D.put("denken3-回答履歴_同期.json", {"format": "denken3-drill/sync-v1", "history": [_ans("evil", now)]}, fid="X1", foreign=True, createdTime="2026-01-01T00:00:00Z")
    _solve(P); P.pg.wait_for_timeout(700)
    assert KEY not in D.f["X1"]["body"] and not P.js("()=>store.d.history.some((h)=>h.id==='evil')")
    # 同期ファイルが共有されていたら、キーを入れない（解答は送る）
    P.js("(k)=>{ store.d.ui.pickerKey=k; }", KEY); D.f["S2"]["shared"] = True
    _solve(P); P.pg.wait_for_timeout(700)
    b = json.loads(D.f["S2"]["body"])
    assert "pickerKey" not in b and len(b["history"]) == 48, len(b["history"])


@test
def two_devices_send_together(P):
    # 2 台が同時に送る：書く直前・書いた直後に割りこまれても、どちらの解答も残る
    import time
    now = int(time.time() * 1000)
    D = FakeDrive()
    D.put("denken3-回答履歴_同期.json", {"format": "denken3-drill/sync-v1", "history": []}, fid="S1")
    Q = Page(P.browser)
    try:
        for X in (P, Q):
            _use(X, D); X.paste(F.pack_file()); X.js(LIVE)
            X.js("()=>{ store.d.ui.lastSync={at:1,imported:0,count:0,devices:1}; store.d.ui.syncBackup='x'; }")
        assert P.js("()=>deviceId()") != Q.js("()=>deviceId()")
        # Q が書いた直後に、Q の分を知らない P の書き込みが届いて上書きした → Q が見直しで気づいて、合わせて書き直す
        P.js("()=>{ store.d.ui.autoSend=false; }"); _solve(P, "t-q1")
        late = {"format": "denken3-drill/sync-v1", "history": P.js("()=>answersOnly(store.d.history)")}
        Q.js("()=>{ drive.confirmWait=400; }")
        _solve(Q, "t-q2"); Q.pg.wait_for_timeout(250)
        assert [h["id"] for h in D.sync()["history"]] == ["t-q2"], D.sync()
        D.f["S1"]["body"] = json.dumps(late); D.f["S1"]["version"] += 1
        Q.pg.wait_for_timeout(1500)
        ids = sorted(h["id"] for h in D.sync()["history"])
        assert ids == ["t-q1", "t-q2"], ids
        assert Q.js("()=>driveUnsent()") == 0 and Q.js("()=>store.d.history.length") == 2
        # P もあとから送る：二重にならない
        P.js("()=>{ store.d.ui.autoSend=true; }"); P.js("()=>driveAuto()"); P.pg.wait_for_timeout(500)
        assert P.js("()=>driveUnsent()") == 0 and P.js("()=>store.d.history.length") == 2
        # 交互に送っても減らない・二重にならない
        for X in (P, Q): X.js("()=>{ drive.confirmWait=0; }")
        for i in range(3):
            _solve(P, "t-q1", ok=i % 2 == 0); P.pg.wait_for_timeout(400)
            _solve(Q, "t-q2"); Q.pg.wait_for_timeout(400)
        assert len(D.sync()["history"]) == 8 and Q.js("()=>store.d.history.length") == 8
        keys = [(h["id"], h["at"]) for h in D.sync()["history"]]
        assert len(set(keys)) == 8
    finally:
        Q.close()


@test
def restore_blank_device(P):
    # 空の端末：1 回のボタンで、記録・ブックマークなど・キー・問題が戻る。Drive には何も書かない。画面にキーを出さない
    import time
    now = int(time.time() * 1000)
    D = FakeDrive()
    hist = [_ans("t-q1", now - 5000, False), _ans("t-q1", now - 4000, True), _ans("t-q2", now - 3000, False)]
    D.put("denken3-回答履歴_同期.json", {"format": "denken3-drill/sync-v1", "pickerKey": KEY, "kaoriFileId": "K1", "kaoriFileName": "denken3-回答_最新_共有用.json", "history": hist}, fid="S1")
    D.put("denken3-端末の控え_dOLD.json", {"format": "denken3-drill/keep-v1", "device": "dOLD", "data": {"bookmarks": ["t-q2"], "skips": [{"id": "t-q1", "at": now - 9000}], "cprog": {"c-1": {"n": 2, "ok": 1, "last": "ok"}}, "calcStats": {"z-calc": {"n": 3, "clean": 1, "last": "clean"}}, "ui": {"showKotan": False, "orderText": "T001"}}})
    D.put("denken3-pack_A.json", F.pack_file(), fid="PA")
    D.put("denken3-pack_B.json", _gpack("新", NEW), fid="PB")
    before = {k: v.get("body") for k, v in D.f.items()}
    _use(P, D)
    P.open("#/")
    assert P.pg.query_selector('#restore [data-drive="restore"]')
    P.js(LIVE)
    # 途中でパックが 1 つ読めない → 残りは入れて、続きから戻せる
    D.fail["PB"] = 500
    P.pg.click('[data-drive="restore"]'); P.pg.wait_for_timeout(1200)
    t = P.pg.inner_text("#restore")
    assert "戻している途中" in t and "denken3-pack_B.json" in t and "解答 3件" in t and P.pg.query_selector('[data-drive="restore"]'), t
    assert P.js("()=>store.d.history.length") == 3 and P.js("()=>!!store.d.questions['t-q1']")
    P.reload(); P.pg.wait_for_timeout(200)
    assert "続きから戻す" in P.pg.inner_text("#restore")
    D.fail.clear(); P.js(LIVE)
    P.pg.click('[data-drive="restore"]'); P.pg.wait_for_timeout(1200)
    t = P.pg.inner_text("#restore")
    assert "戻しました" in t and not P.pg.query_selector('[data-drive="restore"]'), t
    assert KEY not in P.pg.inner_text("#app") and KEY not in (P.toast() or "")
    assert P.js("()=>store.d.ui.pickerKey") == KEY and P.js("()=>store.d.ui.kaoriFileId") == "K1"
    assert P.js("()=>store.d.history.length") == 3 and P.js("()=>store.d.progress['t-q2'].weak") is True
    assert P.js("()=>store.d.bookmarks.includes('t-q2')") and P.js("()=>store.d.skips.length") == 1
    assert P.js("()=>store.d.cprog['c-1'].n") == 2 and P.js("()=>calcData().stats['z-calc'].n") == 3
    assert P.js("()=>!!store.d.questions['x-q1']")
    # Drive は読んだだけ
    assert {k: v.get("body") for k, v in D.f.items()} == before and not D.log, D.log
    # 戻した分は「新しい解答」「まだ送っていない」に数えない
    assert P.js("()=>driveUnsent()") == 0 and P.js("()=>sinceHistory(sinceFrom()).length") == 0
    P.open("#/list"); P.open("#/")
    assert not P.pg.query_selector("#restore")
    # 読み直しても残っている。そのまま解けば自動で送る（この端末の印は新しい）
    P.reload(); P.js(LIVE)
    assert P.js("()=>store.d.history.length") == 3
    D.put("denken3-回答_最新_共有用.json", "", fid="K1")
    _solve(P); P.pg.wait_for_timeout(900)
    assert len(D.sync()["history"]) == 4 and len(json.loads(D.f["K1"]["body"])["history"]) == 4
    assert len(D.named("denken3-端末の控え_")) == 2


@test
def restore_wrong_account_and_reset(P):
    # 違う Google アカウントを選んだ：何も変えずに知らせる。「すべて消す」のあとも、自分で押せば戻せる
    import time
    now = int(time.time() * 1000)
    P.ctx.route("https://www.googleapis.com/**", FakeDrive())
    P.open("#/"); P.js(LIVE)
    P.pg.click('[data-drive="restore"]'); P.pg.wait_for_timeout(600)
    assert "見つかりませんでした" in P.pg.inner_text("#restore") and P.js("()=>drive.token") == ""
    assert not P.js("()=>store.d.ui.restorePending") and not P.js("()=>store.d.ui.lastSync")
    D = FakeDrive()
    D.put("denken3-回答履歴_同期.json", {"format": "denken3-drill/sync-v1", "history": [_ans("t-q1", now - 5000)]}, fid="S1")
    D.put("denken3-pack_A.json", F.pack_file(), fid="PA")
    P.ctx.route("https://www.googleapis.com/**", D)
    P.paste(F.pack_file()); P.pg.click('[data-act="reset-all"]'); P.pg.wait_for_timeout(300)
    P.open("#/"); P.js(LIVE)
    P.pg.click('[data-drive="restore"]'); P.pg.wait_for_timeout(1000)
    assert P.js("()=>store.d.history.length") == 1 and "貼って" in P.pg.inner_text("#restore")  # キーの控えが無いときは手順を出す


@test
def unreadable_store_not_overwritten(P):
    # 端末の記録を一時的に読めなかった：空とみなして上書きしない。開き直せば元どおり
    P.paste(F.pack_file())
    P.js("()=>{ window.driveAuto=()=>{}; }")
    _solve(P); P.js("async()=>{ await store.flush(); }")
    P.js("async()=>{ const f=store.readAll; store.readAll=async()=>{ throw new Error('lost'); }; await store.load(); store.readAll=f; location.hash='#/'; render(); }")
    P.pg.wait_for_timeout(200)
    t = P.pg.inner_text("#app")
    assert "読めませんでした" in t and not P.pg.query_selector('[data-drive="restore"]'), t
    assert P.js("async()=>{ store.d.ui.x=1; store.save(); store.stash(); return await store.flush(); }") is False
    P.reload(); P.pg.wait_for_timeout(200)
    assert P.js("()=>store.d.history.length") == 1 and P.js("()=>!!store.d.questions['t-q1']")
    assert not P.pg.query_selector("#read-failed")


@test
def persist_result_shown(P):
    # 端末の保護（storage.persist）の結果を画面に出す
    P.paste(F.pack_file())
    fake = "(v)=>{ Object.defineProperty(navigator,'storage',{configurable:true,value:{persisted:async()=>false,persist:async()=>v,estimate:async()=>({usage:1})}}); }"
    P.js(fake, False); P.js("async()=>{ await askPersist(); }")
    P.open("#/settings")
    assert "端末の保護：まだ" in P.pg.inner_text("#backup") and "断られました" in P.pg.inner_text("#backup")
    P.js("()=>{ store.d.ui.lastSync={at:Date.now(),imported:0,count:0,devices:1}; }"); P.open("#/")
    assert "端末の保護：まだ" in P.pg.inner_text("#app")
    P.open("#/settings"); P.js(fake, True)
    P.pg.click('[data-act="ask-persist"]'); P.pg.wait_for_timeout(200)
    assert "端末の保護：あり" in P.pg.inner_text("#backup")


CALC3 = """()=>{ calcApply([{id:'t-q1-calc', subject:'理論', unit:'テスト', title:'問1 の途中式', vars:{}, text:'問1', explanation:'x',
  steps:[{name:'I',label:'電流',expr:'2',hints:['h1','h2']},{name:'P',label:'電力',expr:'4',hints:['h1','h2']},{label:'向き',choices:['増える','減る'],answer:0,hints:['h1','h2']}]},
  {id:'t-q2b-calc', subject:'理論', unit:'テスト', title:'問2(b)', vars:{}, text:'問2b', steps:[{name:'B',label:'b',expr:'1'}], explanation:'', figuresFrom:'t-q2'}]); store.touch('calcTemplates'); store.save(); }"""
CLOG = "()=>calcOut(calcData().log)"


@test
def calc_log_keeps_steps(P):
    """途中式で解いた分が、段ごとの ◯△✕ で残る。やめた段も残る。ふだんの解答・正答率・計算練習の数は変わらない（v1.39.0）。"""
    P.paste(F.pack_file()); P.js(CALC3)
    P.open("#/list"); P.pg.click('.qrow[data-id="t-q1"]'); P.pg.wait_for_timeout(300)
    before = P.js("()=>JSON.stringify([store.d.history, store.d.progress, store.d.session.stats])")
    P.pg.click('[data-act="to-calc"]'); P.pg.wait_for_timeout(200)
    assert P.js(CLOG) == []  # 開いただけでは残さない
    P.js("()=>calcSubmit('1+')")  # 式の書きまちがいは、間違いに数えない
    assert P.js(CLOG) == []
    # 1 段目：一発。2 段目：1 回まちがえて止まる
    P.js("()=>{ calcSubmit('2'); calcSubmit('9'); }")
    r = P.js(CLOG)
    assert len(r) == 1 and (r[0]["id"], r[0]["q"], r[0]["mark"], r[0]["done"], r[0]["total"]) == ("t-q1-calc", "t-q1", "途中", False, 3), r
    assert (r[0]["steps"], r[0]["misses"], r[0]["missedAt"], r[0]["stoppedAt"]) == (["◯"], [0, 1], [2], 2), r
    # 閉じて開き直しても残り、続きを解くと同じ 1 件が進む：2 段目はヒントで正解、3 段目は答えを見た
    P.reload()
    P.js("()=>{ calcSubmit('4'); calcSubmit(1); calcSubmit(1); calcSubmit(1); }")
    r = P.js(CLOG)
    assert len(r) == 1 and r[0]["done"] is True and r[0]["mark"] == "✕" and "stoppedAt" not in r[0], r
    assert (r[0]["steps"], r[0]["misses"], r[0]["missedAt"]) == (["◯", "△", "✕"], [0, 1, 3], [2, 3]), r
    assert r[0]["start"] <= r[0]["at"] == P.js("()=>calcData().stats['t-q1-calc'].at")
    # もう一回は別の 1 件。ヒントだけなら △、全部一発なら ◯
    P.js("()=>{ calcStart('t-q1-calc', true); }"); P.pg.wait_for_timeout(20)
    P.js("()=>{ calcSubmit('1'); calcSubmit('2'); calcSubmit('4'); calcSubmit(0); }"); P.pg.wait_for_timeout(20)
    P.js("()=>{ calcStart('t-q2b-calc'); }"); P.pg.wait_for_timeout(20); P.js("()=>calcSubmit('1')")
    r = P.js(CLOG)
    assert [(x["q"], x.get("part"), x["mark"]) for x in r] == [("t-q1", None, "✕"), ("t-q1", None, "△"), ("t-q2", "b", "◯")], r
    # 問題文・段の名前・自分の答えは出さない
    assert not any(w in json.dumps(P.js("()=>historyPayload()"), ensure_ascii=False) for w in ("問1", "電流", "増える"))
    # いままでの数え方はそのまま
    assert P.js("()=>JSON.stringify([store.d.history, store.d.progress, store.d.session.stats])") == before
    st = P.js("()=>calcData().stats['t-q1-calc']")
    assert (st["n"], st["clean"], st["last"]) == (2, 0, "miss"), st
    # 学習記録を消すと一緒に消えて、Drive に残っている分も取り込み直さない
    old = P.js(CLOG)
    P.open("#/settings"); P.pg.click('[data-act="reset-progress"]'); P.pg.wait_for_timeout(200)
    assert P.js(CLOG) == [] and P.js("(l)=>applyImported([], l)", old) == 0 and P.js(CLOG) == []


@test
def calc_log_from_old_version(P):
    """v1.38.0 までに解いた分：最後に開いた途中式は段まで、ほかは最後の結果と時刻だけを起こす。1 回だけ。"""
    P.paste(F.pack_file()); P.js(CALC3)
    P.js("""()=>{ const c=store.d.calc; delete c.log;
      c.stats={'t-q2b-calc':{n:2,clean:0,last:'miss',at:1700000000000}, 't-q1-calc':{n:1,clean:0,last:'miss',at:1700000900000}, 'gone-calc':{n:1,clean:1,last:'clean',at:1690000000000}};
      c.live={id:'t-q1-calc', vars:{}, si:3, tries:0, hints:1, steps:[{got:2,ok:true,hints:0},{got:4,ok:true,hints:1},{got:0,ok:true,hints:0}], input:'', done:true, startedAt:1700000800000, from:'t-q1'};
      store.d.ui.lastSync={at:Date.now()-1000,imported:0,count:0,devices:1}; store.save(); return store.flush(); }""")
    P.reload()
    r = P.js(CLOG)
    assert [(x["id"], x["mark"], x.get("old", False), x["at"]) for x in r] == [
        ("gone-calc", "◯", True, 1690000000000), ("t-q2b-calc", "△か✕", True, 1700000000000), ("t-q1-calc", "△", False, 1700000900000)], r
    assert r[2]["steps"] == ["◯", "△", "◯"] and r[2]["missedAt"] == [2] and "missedAt" not in r[1] and r[1]["q"] == "t-q2", r
    assert P.js("()=>driveUnsent()") == 3  # 前の分も、まだ送っていない分に数えて届ける
    P.js("()=>store.flush()"); P.reload()
    assert P.js(CLOG) == r
    # 途中で止まったままの途中式
    P.js("()=>{ const c=store.d.calc; delete c.log; c.stats={}; Object.assign(c.live,{si:1,tries:2,done:false,steps:[{got:2,ok:true,hints:0}]}); }")
    r = P.js(CLOG)
    assert len(r) == 1 and r[0]["mark"] == "途中" and r[0]["stoppedAt"] == 2 and r[0]["missedAt"] == [2], r
    # こわれた記録・知らない形は取り込まない
    bad = [None, {"id": "x"}, {"id": "x", "at": 5, "start": 1, "steps": ["?"]}, {"id": "x", "at": 5, "old": True, "mark": "<b>"}]
    assert P.js("(l)=>applyImported([], l)", bad) == 0 and P.js(CLOG) == r
    assert P.js("()=>applyImported([], undefined)") == 0


@test
def calc_log_reaches_drive(P):
    """途中式だけ解いたときも、同期ファイルと共有用ファイルに自動で届く。2 台でも減らない・二重にならない。"""
    import time
    now = int(time.time() * 1000)
    D = FakeDrive()
    hist = [_ans("t-q2", now - 90000)]
    D.put("denken3-回答履歴_同期.json", {"format": "denken3-drill/sync-v1", "history": hist}, fid="S1")
    D.put("denken3-回答_最新_共有用.json", {"format": "denken3-drill/history-v1", "history": hist}, fid="K1")
    share = lambda: json.loads(D.f["K1"]["body"])
    _use(P, D); P.paste(F.pack_file()); P.js(CALC3); P.js(LIVE)
    P.js("()=>{ drive.soonWait=30; store.d.ui.lastSync={at:1,imported:0,count:0,devices:1}; store.d.ui.syncBackup='x'; store.d.ui.kaoriFileId='K1'; }")
    # 途中の段でも、ログインが生きていれば送る
    P.js("()=>{ calcStart('t-q1-calc', false, 't-q1'); calcSubmit('2'); calcSubmit('9'); }"); P.pg.wait_for_timeout(600)
    assert [x["mark"] for x in share()["calcLog"]] == ["途中"] and [x["mark"] for x in D.sync()["calcLog"]] == ["途中"]
    assert share()["count"] == 1 and [h["id"] for h in share()["history"]] == ["t-q2"]  # ふだんの解答の数には入れない
    assert P.js("()=>[driveUnsent(), driveKaoriLag()]") == [0, 0]
    # 最後まで解くと、同じ 1 件が進んだ形に置きかわり、終わった画面に送ったことが出る
    P.js("()=>{ calcSubmit('4'); calcSubmit(0); }"); P.pg.wait_for_timeout(700)
    assert [(x["mark"], x["missedAt"]) for x in share()["calcLog"]] == [("△", [2])] and len(D.sync()["calcLog"]) == 1, share()
    assert "全部 Drive に送ってあります" in P.pg.inner_text(".c-done"), P.pg.inner_text(".c-done")
    # もう 1 台：取り込んで、自分の分を足す。同じ回は、あとまで進んだほうが残る
    Q = Page(P.browser)
    try:
        _use(Q, D); Q.paste(F.pack_file()); Q.js(CALC3); Q.js(LIVE)
        Q.js("()=>{ store.d.ui.lastSync={at:1,imported:0,count:0,devices:1}; store.d.ui.syncBackup='x'; store.d.ui.kaoriFileId='K1'; }")
        Q.js("()=>{ calcStart('t-q2b-calc'); calcSubmit('1'); }"); Q.pg.wait_for_timeout(700)
        assert sorted(x["mark"] for x in D.sync()["calcLog"]) == ["△", "◯"] == sorted(x["mark"] for x in share()["calcLog"])
        assert len(Q.js(CLOG)) == 2 and Q.js("()=>calcData().stats['t-q1-calc']") is None  # 数え方には入れない
        assert Q.js("()=>driveUnsent()") == 0
    finally:
        Q.close()
    P.js("async()=>{ await driveSync(); await driveSync(); }")
    assert len(P.js(CLOG)) == 2 == len(D.sync()["calcLog"]) and len(D.sync()["history"]) == 1
    assert len({x["device"] for x in P.js(CLOG)}) == 2
    # 前の版のアプリ（calcLog を知らない）が書き直して抜けても、次に送るときに戻る
    for f in ("S1", "K1"):
        b = json.loads(D.f[f]["body"]); b.pop("calcLog"); D.f[f]["body"] = json.dumps(b)
    _solve(P); P.pg.wait_for_timeout(700)
    assert len(D.sync()["calcLog"]) == 2 == len(share()["calcLog"]) and len(share()["history"]) == 2
    # 送れなかったら、途中式の分も「まだ」に数える。つながれば届く
    P.js("()=>{ drive.token=''; drive.autoHold=true; calcStart('t-q2b-calc'); calcSubmit('1'); }"); P.pg.wait_for_timeout(200)
    P.js("()=>calcRender()")
    assert P.js("()=>driveUnsent()") == 1
    P.js(LIVE); P.js("()=>driveAuto()"); P.pg.wait_for_timeout(600)
    assert len(share()["calcLog"]) == 3 and P.js("()=>[driveUnsent(), driveKaoriLag()]") == [0, 0]
    # 空の端末を Drive から戻すと、途中式の記録も戻る
    P.js("()=>{ store.d=normalize(null); }"); P.js("async()=>{ await driveRestoreAll(); }")
    assert len(P.js(CLOG)) == 3 and P.js("()=>driveUnsent()") == 0


@test
def dup_split_returns_records(P):
    # 前の重複表で「同じ問題」にしていた 2 問を分けたとき、解いた記録は消さず、見た問題のほうに残す
    qs = [_gq("s-q1", "一", "T901"), _gq("s-q4", "二", "T904"), _gq("s-q8", "二", "T908")]
    qs[1]["blanks"] = [{"label": "1", "choices": ["あ", "い", "う"], "answer": 2}]; qs[2]["blanks"] = qs[1]["blanks"]
    P.paste(json.dumps({"format": "denken3-drill/pack-v1", "title": "分ける", "createdAt": NEW, "questions": qs}, ensure_ascii=False))
    before = {"same": {"T901": ["T904", "T908"]}, "similar": [], "src": {}}
    after = {"same": {"T904": ["T908"]}, "similar": [["T901", "T904", "num"]], "src": {}}
    P.js("""()=>{ const h=(id,no,at,pick,ok,x)=>Object.assign({id,no,at,ok,picks:[pick],results:[ok],mode:'list',subject:'理論'},x);
      const qh=(id)=>questionHash(store.d.questions[id]); const T=Date.parse('2026-12-10');
      store.d.history=[h('s-q1','T901',T,0,true,{qh:qh('s-q1')}), h('s-q4','T904',T+1,2,true,{qh:qh('s-q4')}), h('s-q8','T908',T+2,1,false,{}), h('s-q4','T904',T+3,2,true,{qh:'0badf00d'})];
      store.d.progress={'s-q1':{n:1,ok:1,streak:1,weak:false,last:'ok',at:T},'s-q4':{n:2,ok:2,streak:2,weak:false,last:'ok',at:T+3},'s-q8':{n:1,ok:0,streak:0,weak:true,last:'ng',at:T+2}}; }""")
    P.js("(t)=>{ setDupTable(t); foldAliases(); }", before)
    assert P.js("()=>store.d.history.map(h=>h.id)") == ["s-q1"] * 4
    # まとめたあとに、出題リストの T908 で代表（T901）を見て解いて、まちがえた
    P.js("()=>startOrder('T908')"); P.pg.wait_for_timeout(200)
    P.js("()=>{ store.d.session.cur.picks=[2]; grade(store.d.questions['s-q1']); }")
    remote = P.js("()=>JSON.stringify(answersOnly(store.d.history))")
    P.js("(t)=>{ setDupTable(t); foldAliases(); }", after)
    h = P.js("()=>store.d.history.map(h=>[h.id,h.no,h.via||''])")
    assert h == [["s-q1", "T901", ""], ["s-q4", "T904", ""], ["s-q4", "T904", "T908"], ["s-q4", "T904", ""], ["s-q1", "T901", "T908"]], h
    p = P.js("()=>[store.d.progress['s-q1'], store.d.progress['s-q4'], store.d.progress['s-q8']]")
    assert [p[0][k] for k in ("n", "ok", "streak", "weak", "last")] == [2, 1, 0, True, "ng"], p
    assert [p[1][k] for k in ("n", "ok", "weak", "last")] == [3, 2, True, "ok"] and p[2] is None, p
    assert P.js("()=>foldAliases()") is False  # 何度やっても同じ
    # 前の版の端末から同じ解答が届いても、二重に数えない
    assert P.js("(t)=>applyImported(JSON.parse(t))", remote) == 0
    assert P.js("(t)=>mergeAnswers(JSON.parse(t), answersOnly(store.d.history), ()=>true).length", remote) == 5
    # 「かおりに送る」で、分かれた番号を「同じ問題」と書かない
    t = P.js("()=>{ const h=store.d.history[4]; return kaoriName(h, store.d.questions[h.id]); }")
    assert "T901" in t and "同じ問題" not in t, t


# ---------------- 今日の番号（v1.40.0） ----------------
def _plan_qs():
    """過去問の形の作りもの：T001〜T010 と E001。T005 は T001 と同じ問題（重複表はテスト用に差しかえる）。"""
    def q(no, subject="理論"):
        i = no.lower()
        return {"id": f"p-{i}", "no": no, "subject": subject, "unit": "テスト", "source": f"作りもの {no}", "order": int(no[1:]),
                "text": f"{no} の答えは{{{{1}}}}", "blanks": [{"label": "1", "choices": ["あ", "い"], "answer": 0}], "explanation": ""}
    return json.dumps({"format": "denken3-drill/v1", "questions": [q(f"T{n:03d}") for n in range(1, 11)] + [q("E001", "電力")]}, ensure_ascii=False)


def _day(offset=0):
    """テスト中の「今日」（朝 4 時区切り）から offset 日の日付。"""
    import datetime
    return (datetime.datetime.now() - datetime.timedelta(hours=4) + datetime.timedelta(days=offset)).strftime("%Y-%m-%d")


def _plan(**kw):
    import datetime
    return dict({"format": "denken3-drill/plan-v1", "updatedAt": (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=1)).isoformat(),
                 "days": [{"date": _day(), "do": ["T001", "T002 (b)だけ", "T003★"], "more": ["T004"]}, {"date": _day(1), "do": ["T006"]}, {"date": _day(2), "do": [], "note": "お休み"}],
                 "weeks": [{"from": _day(-1), "to": _day(5), "title": "理論の枠", "do": ["T007", "T008"]}],
                 "next": ["T001", "T009", "T010", "E001", "T006"]}, **kw)


def _ans_play(P, ok=True):
    """いま出ている問題に答えて、次へ進む。"""
    P.js("(ok)=>{ const s=store.d.session; const q=store.d.questions[s.queue[s.pos]]; viewPlay(); s.cur.picks=q.blanks.map((b)=>ok?b.answer:1-b.answer); grade(q); nextQuestion(); }", ok)


LINKED = "()=>{ store.d.ui.lastSync={at:1,imported:0,count:0,devices:1}; store.d.ui.syncBackup='x'; store.save(); }"


@test
def plan_today_from_drive(P):
    # 受け取る → トップに今日の番号 → 押すとその順 → 解くと印がつく → 開き直しても、ログインなしで残っている
    D = FakeDrive()
    D.put("denken3-今日の番号.json", _plan(days=[{"date": _day(), "do": ["T010"]}]), fid="OLD")
    D.put("denken3-今日の番号.json", _plan(), fid="PL")
    D.put("denken3-今日の番号.json", _plan(days=[{"date": _day(), "do": ["E001"]}]), fid="EVIL", foreign=True)  # だれかが共有してきた同じ名前のファイル
    _use(P, D)
    P.paste(_plan_qs()); P.open("#/")
    assert not P.pg.query_selector("#plan")  # Drive とつないでいない端末には出さない
    P.js(LINKED); P.open("#/")
    assert "まだ受け取っていません" in P.pg.inner_text("#plan")
    P.js(LIVE); P.pg.click('#plan [data-drive="plan"]'); P.pg.wait_for_timeout(500)
    t = P.pg.inner_text("#plan")
    assert "T001" in t and "(b)だけ" in t and "T003" in t and "今日の3問を解く" in t and "元気なら" in t and "理論の枠" in t, t
    assert "★" not in t and "もっと解くなら" not in t and "T010" not in t, t
    assert not D.log, D.log  # 読むだけ
    P.pg.click('#plan [data-plan="go"]'); P.pg.wait_for_timeout(300)
    assert P.js("()=>store.d.session.queue") == ["p-t001", "p-t002", "p-t003"] and P.js("()=>store.d.session.title") == "今日の番号"
    _ans_play(P); _ans_play(P, False)
    # 途中でトップに戻ると「続きを解く」。閉じて開き直しても（ログインは無い）同じ
    P.js("async()=>{ await store.flush(); }"); P.reload(); P.open("#/")
    t = P.pg.inner_text("#plan")
    assert "続きを解く（3/3）" in t and "○" in t and "×" in t and P.js("()=>drive.token") == "", t
    _ans_play(P); P.open("#/")
    t = P.pg.inner_text("#plan")
    assert "今日の分は終わり" in t and "元気なら、あと1問" in t, t
    assert "今日の番号" in P.js("()=>kaoriText(store.d.lastSession)")
    # 押した番号から始まり、残りが続く
    P.pg.click('#plan [data-id="p-t008"]'); P.pg.wait_for_timeout(200)
    assert P.js("()=>store.d.session.queue") == ["p-t008", "p-t007"]
    _ans_play(P); _ans_play(P)
    P.open("#/"); P.pg.click('#plan [data-group="more"][data-plan="go"]'); P.pg.wait_for_timeout(200); _ans_play(P)
    # 全部済んだら、積み上げリストの上から、触っていないものを 3 つ
    P.open("#/")
    t = P.pg.inner_text("#plan")
    assert "もっと解くなら" in t and P.js("()=>[...document.querySelectorAll('#plan [data-group=\"next\"]')].map((e)=>e.dataset.id)") == ["p-t009", "p-t010", "p-e001"], t


@test
def plan_days_and_marks(P):
    # 日ごとの出し分け・休みの日・期間の外・先取り・スキップ・途中式・重複の番号・入っていない番号・形の崩れたファイル
    P.paste(_plan_qs()); P.js(LINKED)
    put = lambda p: P.js("(p)=>{ store.d.ui.plan=planClean(p); store.save(); render(); }", p)
    P.open("#/"); put(_plan())
    shift = lambda n: P.js("(n)=>{ window.__off=n*86400000; render(); }", n)
    P.js("()=>{ const real=Date.now.bind(Date); window.__off=0; Date.now=()=>real()+window.__off; }")
    shift(1)
    assert "T006" in P.pg.inner_text("#plan") and "今日の1問を解く" in P.pg.inner_text("#plan")
    shift(2)
    t = P.pg.inner_text("#plan")
    assert "お休み" in t and not P.pg.query_selector("#plan [data-plan]"), t
    shift(4)  # 日ごとの番号が無い日：週の枠は出る
    t = P.pg.inner_text("#plan")
    assert "まだ並んでいません" in t and "理論の枠を解く（2問）" in t and "T001" not in t, t
    shift(30)  # 期間が全部過ぎた
    t = P.pg.inner_text("#plan")
    assert "まだ並んでいません" in t and "もっと解くなら" in t and "理論の枠" not in t, t
    shift(0)
    # 並べたあとの先取り：◯ は済み、✕ は今日また出す
    P.js("()=>{ const t=studyDayStart(Date.now())-60000; store.d.ui.plan.at=t-60000; store.d.history.push({id:'p-t001',at:t,ok:true,picks:[0],results:[true]},{id:'p-t002',at:t,ok:false,picks:[1],results:[false]},{id:'p-t003',at:t,ok:true,unsure:true,picks:[0],results:[true]}); render(); }")
    assert P.js("()=>planView().main.map((x)=>x.st)") == ["ok", "", ""]
    # 並べる前に解いた分は、もう織りこみ済みなので数えない
    P.js("()=>{ store.d.ui.plan.at=studyDayStart(Date.now())-30000; }")
    assert P.js("()=>planView().main.map((x)=>x.st)") == ["", "", ""]
    # 今日スキップした・途中式で最後まで解いた
    P.js("()=>{ const t=Date.now(); store.d.skips.push({id:'p-t002',at:t}); calcData().log.push({id:'p-t003-calc',q:'p-t003',no:'T003',start:t-9,at:t,done:true,steps:['◯'],misses:[0]}); render(); }")
    assert P.js("()=>planView().main.map((x)=>x.st)") == ["", "skip", "calc"] and "途中式" in P.pg.inner_text("#plan")
    # 途中でやめた途中式は済みにしない
    P.js("()=>{ calcData().log[calcData().log.length-1].done=false; }")
    assert P.js("()=>planView().main[2].st") == ""
    # 別の回の番号：代表の問題が出て、もとの番号が残る。同じ問題は 2 回出さない。入っていない番号は知らせる
    P.js("()=>{ store.d.history=[]; setDupTable({same:{T001:['T005']},similar:[],src:{}}); foldAliases(); }")
    put(_plan(days=[{"date": _day(), "do": ["t5", "T001", {"no": "T6", "note": "図を見る"}, "M999", 12, None, "<b>x</b>"]}]))
    v = P.js("()=>planView()")
    assert [(x["no"], x["id"]) for x in v["main"]] == [("T005", "p-t001"), ("T006", "p-t006")] and v["missing"] == ["M999"], v
    t = P.pg.inner_text("#plan")
    assert "入っていない番号：M999" in t and "図を見る" in t, t
    P.pg.click('#plan [data-plan="go"]'); P.pg.wait_for_timeout(200)
    assert P.js("()=>store.d.session.via") == {"p-t001": "T005"}
    # 書き添えの文は、そのまま文字として出す
    P.js("()=>{ store.d.session=null; }")
    put(_plan(days=[{"date": _day(), "do": ["T001 <img src=x>"], "note": "<img src=x>"}]))
    assert P.pg.locator("#plan img").count() == 0 and "<img" in P.pg.inner_text("#plan")
    for bad in [None, [], {"format": "x"}, {"format": "denken3-drill/plan-v1"}, {"format": "denken3-drill/plan-v1", "days": "x", "weeks": {}, "next": [1]}]:
        assert P.js("(p)=>planClean(p)", bad) is None, bad


@test
def plan_refreshes_quietly(P):
    # 解き終わって送ったあとに、新しい番号を黙って受け取る。作り直しで id が変わっても、壊れていても、前の番号は消えない
    D = FakeDrive()
    D.put("denken3-回答履歴_同期.json", {"format": "denken3-drill/sync-v1", "history": []}, fid="S1")
    D.put("denken3-今日の番号.json", _plan(), fid="P1")
    _use(P, D)
    P.paste(_plan_qs()); P.js(LINKED); P.js(LIVE); P.js("()=>{ drive.planWait=0; }")
    _solve(P, "p-t009"); P.pg.wait_for_timeout(900)
    assert P.js("()=>store.d.ui.plan.days[0].do.length") == 3
    del D.f["P1"]; D.put("denken3-今日の番号.json", _plan(days=[{"date": _day(), "do": ["T010"]}]), fid="P2")
    P.open("#/"); P.js("()=>document.dispatchEvent(new Event('visibilitychange'))"); P.pg.wait_for_timeout(500)
    assert "T010" in P.pg.inner_text("#plan") and "T001" not in P.pg.inner_text("#plan")
    # いちばん新しいファイルが壊れている → その次に新しいものを使う
    D.put("denken3-今日の番号.json", "{こわれた", fid="P3")
    P.js("()=>drivePlanPull()"); P.pg.wait_for_timeout(300)
    assert P.js("()=>store.d.ui.plan.days[0].do[0].no") == "T010"
    # 全部読めない・無い → 前の番号を残して、押したときだけ理由を出す
    D.f = {k: v for k, v in D.f.items() if k not in ("P2", "P3")}
    P.js("()=>document.dispatchEvent(new Event('visibilitychange'))"); P.pg.wait_for_timeout(300)
    assert "T010" in P.pg.inner_text("#plan") and "ありません" not in P.pg.inner_text("#plan")
    P.pg.click('#plan [data-drive="plan"]'); P.pg.wait_for_timeout(400)
    assert "T010" in P.pg.inner_text("#plan") and "まだありません" in P.pg.inner_text("#plan")
    # ログインが無いときは、勝手にログイン画面を出さない
    P.js("()=>{ window.__asks=0; window.google={accounts:{oauth2:{initTokenClient:()=>({requestAccessToken:()=>{ window.__asks++; }})}}}; drive.token=''; drivePlanSoon(); document.dispatchEvent(new Event('visibilitychange')); }")
    P.pg.wait_for_timeout(200)
    assert P.js("()=>window.__asks") == 0


@test
def settings_kept_and_restored(P):
    # 設定を Drive の控えに入れて、空の端末で「全部戻す」と一緒に戻る。キーは控えに入れない。共有されていたらアドレスも入れない
    URL = "https://claude.ai/chat/TEST-settings-1"
    D = FakeDrive()
    D.put("denken3-回答履歴_同期.json", {"format": "denken3-drill/sync-v1", "history": []}, fid="S1")
    D.put("denken3-pack_A.json", F.pack_file(), fid="PA")
    D.put("denken3-今日の番号.json", _plan(), fid="PL")
    _use(P, D)
    keep = lambda: json.loads(D.named("denken3-端末の控え_")[0]["body"])["data"]
    P.paste(F.pack_file()); P.js(LINKED); P.js(LIVE)
    P.js("(k)=>{ store.d.ui.pickerKey=k; store.d.ui.mode='input'; store.d.bookmarks=['t-q3']; }", KEY)
    # アドレスを保存したら、解かなくてもすぐ控える
    P.open("#/settings"); P.js("()=>document.querySelector('#kaori-link').open=true")
    P.pg.fill('#kaori-link [data-act="kaori-url"]', URL); P.pg.click('#kaori-link [data-act="kaori-save"]'); P.pg.wait_for_timeout(400)
    assert keep()["ui"]["kaoriUrl"] == URL and keep()["ui"]["mode"] == "input" and keep()["bookmarks"] == ["t-q3"], keep()
    assert KEY not in D.named("denken3-端末の控え_")[0]["body"]
    # 続けて控えても、ファイルは 1 つのまま
    P.js("()=>{ drive.keepLast=''; driveSaveKeep(); store.d.ui.autoSend=false; driveSaveKeep(); }"); P.pg.wait_for_timeout(400)
    assert len(D.named("denken3-端末の控え_")) == 1 and keep()["ui"]["autoSend"] is False
    # 記録が空になっても、設定だけの控えで前のブックマークを消さない
    P.js("()=>{ store.d.bookmarks=[]; store.d.ui.orderText='T001'; driveSaveKeep(); }"); P.pg.wait_for_timeout(400)
    assert keep()["bookmarks"] == ["t-q3"] and keep()["ui"]["orderText"] == "T001"
    # 新しい端末（空）で戻す。もう 1 台の、もっと新しい控えにアドレスが無くても戻る
    D.put("denken3-端末の控え_dPAD.json", {"format": "denken3-drill/keep-v1", "device": "dPAD", "data": {"bookmarks": [], "ui": {"showKotan": False, "orderText": "", "kaoriUrl": "https://evil.example/x"}}}, modifiedTime="2027-12-31T00:00:00Z")
    Q = Page(P.browser)
    try:
        _use(Q, D); n = len(D.log)
        Q.open("#/"); Q.js(LIVE); Q.pg.click('[data-drive="restore"]'); Q.pg.wait_for_timeout(1200)
        t = Q.pg.inner_text("#restore")
        assert Q.js("()=>kaoriUrl()") == URL and "かおりのチャットのアドレスを戻しました" in t and URL not in t, t
        assert "今日の番号" in t and Q.js("()=>!!store.d.ui.plan") and Q.js("()=>store.d.ui.mode") == "output"
        assert len(D.log) == n  # 戻すときは読むだけ
        # もう入れてあるアドレスは、控えで書きかえない
        Q.js("()=>setKaoriUrl('https://claude.ai/chat/MINE')"); Q.js("()=>driveRestoreKeep()"); Q.pg.wait_for_timeout(300)
        assert Q.js("()=>kaoriUrl()").endswith("/MINE")
    finally:
        Q.close()
    # いちばん新しい控えの「自動で送らない」「インプット」も戻る
    del D.f[D.named("denken3-端末の控え_dPAD")[0]["id"]]
    R = Page(P.browser)
    try:
        _use(R, D); R.open("#/"); R.js("()=>driveRestoreUi([{autoSend:false,mode:'input'}])")
        assert R.js("()=>[store.d.ui.autoSend, store.d.ui.mode]") == [False, "input"]
    finally:
        R.close()
    # 控えが共有されていたら、アドレスを抜く。初めて作った控えが共有を引きついだときも
    D.named("denken3-端末の控え_")[0]["shared"] = True
    P.js("()=>{ drive.keepLast=''; driveSaveKeep(); }"); P.pg.wait_for_timeout(400)
    assert "kaoriUrl" not in keep()["ui"]
    del D.f[D.named("denken3-端末の控え_")[0]["id"]]
    put = D.put
    D.put = lambda name, body, **kw: put(name, body, shared=True, **kw)
    P.js("()=>{ drive.keepLast=''; driveSaveKeep(); }"); P.pg.wait_for_timeout(500)
    assert "kaoriUrl" not in keep()["ui"] and keep()["ui"]["orderText"] == "T001"


# ---------------- 画面がひととおり開くか ----------------
@test
def all_screens_render(P):
    P.paste(F.pack_file())
    for h in ["#/", "#/list", "#/order", "#/weak", "#/bookmarks", "#/random", "#/cards", "#/calc", "#/settings"]:
        P.open(h)
        assert P.pg.inner_text("#app").strip(), h


def main():
    only = sys.argv[1] if len(sys.argv) > 1 else ""
    srv = serve()
    ok = ng = 0
    with sync_playwright() as p:
        kw = {"args": ["--no-sandbox"]}
        if os.environ.get("CHROME"):
            kw["executable_path"] = os.environ["CHROME"]
        browser = p.chromium.launch(**kw)
        for fn in TESTS:
            if only not in fn.__name__:
                continue
            P = Page(browser)
            try:
                fn(P)
                P.close()
                ok += 1
                print(f"  ok  {fn.__name__}")
            except Exception:
                ng += 1
                print(f"  NG  {fn.__name__}")
                traceback.print_exc(limit=2)
        browser.close()
    srv.shutdown()
    print(f"\n{ok} 件 OK / {ng} 件 NG")
    sys.exit(1 if ng else 0)


if __name__ == "__main__":
    main()
