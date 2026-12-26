"""過去問パックの図の検査（v1.36.0）。Drive に置く前・make_pack.py で書き出す前に必ず通す。

    python3 tools/figcheck.py 新しいパック.json [--old 直す前のパック.json] [--pdf 原本PDFのフォルダ] [--sheet 出力フォルダ] [--seen T150,T235]

2026-12-25 の図直しで、選択肢の図を「形が似ている箱」から自動で選んだため、T235 の (5) に (2) の図、
T150 の (1)(2) に (5)(4) の図が入った。切り取りの大きさが少し違うので、データの一致では見つからない。そこで次を見る。

止める（終了コード 1）：
- 選択肢の図が、同じ問題のほかの選択肢の図と同じ・ほぼ同じ（余白を落とし、大きさをそろえて比べる）
- 選択肢の一部だけが図、真っ白な図、正解の番号に図がない
- --old：選択肢の図が、直す前の版の同じ番号ではなく別の番号の図にいちばん似ている
- --pdf：図が原本と合わない（部品のずれも含む）、選択肢の図が原本の別の番号の場所にある、
  問題の図が前の問題より前のページにある
- 選択肢が図の問題のうち、--seen に番号がないもの（--sheet で出した画像を目で見てから書く。
  --old があれば、図が変わっていない問題は要らない）
気をつける（終了コードは変えない）：問題文に「図」とあるのに図がない問題。

原本の名前は R6F_riron.pdf の形（回_科目）。回は id から読む（r6f-01、kikai-r6f-01）。過去問の図・PDF・画像はリポジトリに入れない。
"""
import argparse, base64, io, itertools, json, os, re, subprocess, sys, tempfile
for _k in ('OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS'):
    os.environ.setdefault(_k, '1')
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SAME = 6.0     # gap() がこれより小さければ「同じ図」とみなす（入れちがいは 0〜3、正しい図で一番似ていた M284 は 12。2026-12-26 に 4 科目で確認）
FOUND = 0.65   # 原本のページの中で見つかったとみなす相関
# 原本の (1)〜(5) と目で見くらべて正しいと確かめた問題。線が細かくて機械では決めきれないので、並びの NG を「注意」に下げる
EYE = {'M266'}  # 2026-12-26、波形 5 本が点線を共有して並ぶ
SUBJ = {'T': 'riron', 'E': 'denryoku', 'M': 'kikai', 'L': 'houki'}


def is_svg(s):
    return isinstance(s, str) and s.lstrip().startswith('<svg')


def ink(svg):
    """図の線の濃さ（0〜1、白が 0）と大きさ（pt）。画像でない図（ベクター）は None"""
    m = re.search(r'data:image/\w+;base64,([A-Za-z0-9+/=]+)', svg)
    if not m:
        return None
    im = Image.open(io.BytesIO(base64.b64decode(m.group(1)))).convert('RGBA')
    bg = Image.new('RGBA', im.size, 'white')
    bg.alpha_composite(im)
    a = 1 - np.asarray(bg.convert('L'), dtype=float) / 255
    v = re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', svg)
    w, h = (float(v.group(1)), float(v.group(2))) if v else (im.width / 3, im.height / 3)
    return a, w, h


def trim(a):
    """余白と、端に残った文字の切れはし（図から離れた細い線）を落とす"""
    b = a > 0.3
    if not b.any():
        return None
    ys, xs = np.where(b.any(1))[0], np.where(b.any(0))[0]
    y0, y1 = ys[0], ys[-1] + 1
    gap = np.where(np.diff(ys) > a.shape[0] * 0.03)[0]  # 下の端の切れはし
    if len(gap) and y1 - ys[gap[-1] + 1] < a.shape[0] * 0.04 and y1 > a.shape[0] * 0.97:
        y1 = ys[gap[-1]] + 1
    xs = np.where(b[y0:y1].any(0))[0]
    return a[y0:y1, xs[0]:xs[-1] + 1]


def shrink(a, w, h):
    return np.asarray(Image.fromarray(np.uint8(a * 255)).resize((max(1, int(w)), max(1, int(h))), Image.BOX), dtype=float) / 255


def gap(a, b):
    """2 つの図の違い。余白を落として同じ大きさにし、相手の線から離れた線が、狭い範囲（40 px 四方）にどれだけ集まっているか。
    文字や軸が同じで線 1 本・数字 1 つだけ違う図と、切り取りの大きさだけが違う同じ図を分けるため、割合でなく「いちばん違う所」で決める。
    形（縦横の比）が違えば inf"""
    a, b = trim(a), trim(b)
    if a is None or b is None:
        return float('inf')
    ra, rb = a.shape[1] / a.shape[0], b.shape[1] / b.shape[0]
    if max(ra, rb) / min(ra, rb) > 1.04:
        return float('inf')
    W, H = 480, max(16, int(round(480 / ((ra + rb) / 2))))
    A, B = (np.clip(shrink(v / v.max(), W, H) * 1.2, 0, 1) for v in (a, b))
    best = float('inf')
    for dy, dx in itertools.product((-2, 0, 2), (-2, 0, 2)):
        worst = 0.0
        for x, y in ((A, np.roll(B, (dy, dx), (0, 1))), (np.roll(B, (dy, dx), (0, 1)), A)):
            fat = np.asarray(Image.fromarray(np.uint8(y * 255)).filter(ImageFilter.MaxFilter(5)), dtype=float) / 255
            over = np.clip(x - fat - 0.15, 0, 1)
            c = np.pad(np.cumsum(np.cumsum(over, 0), 1), ((1, 0), (1, 0)))
            k, m = min(40, H), min(40, W)
            worst = max(worst, float((c[k:, m:] - c[:-k, m:] - c[k:, :-m] + c[:-k, :-m]).max()))
        best = min(best, worst)
    return best


def blur(a, r=1):
    return np.asarray(Image.fromarray(np.uint8(np.clip(a, 0, 1) * 255)).filter(ImageFilter.BoxBlur(r)), dtype=float) / 255


class Field:
    """画像の中から小さい図を探す（正規化した相関）。同じ画像で何度も探すので、途中の計算を取っておく"""
    def __init__(self, img):
        self.shape = img.shape
        self.n = (img.shape[0] + 8, img.shape[1] + 8)
        self.f = np.fft.rfft2(img, self.n)
        self.c = [np.cumsum(np.cumsum(np.pad(v, ((1, 0), (1, 0))), 0), 1) for v in (img, img ** 2)]

    def find(self, t):
        (H, W), (h, w) = self.shape, t.shape
        if h > H or w > W:
            return np.zeros((1, 1))
        tz = t - t.mean()
        num = np.fft.irfft2(self.f * np.fft.rfft2(tz[::-1, ::-1], self.n), self.n)[h - 1:H, w - 1:W]
        s1, s2 = (v[h:, w:] - v[:-h, w:] - v[h:, :-w] + v[:-h, :-w] for v in self.c)
        return num / np.sqrt(np.maximum(s2 - s1 ** 2 / (h * w), 1e-2) * max((tz ** 2).sum(), 1e-6))


def olds(new, old):
    """新しい図の中に、直す前の図がどれだけそのまま入っているか（切り取りの大きさがちがってもよい）"""
    f = blur(np.pad(shrink(new[0], new[1] * 1.5, new[2] * 1.5), 60))
    a = trim(old[0])
    if a is None:
        return 0.0
    k = 1.5 * old[1] / old[0].shape[1]
    return float(Field(f).find(blur(shrink(a, a.shape[1] * k, a.shape[0] * k))).max())


# ---------- 原本 PDF の中の場所 ----------
_pages = {}


def pages(pdf):
    """ページごとの（粗い 72dpi の探しもの, 細かい 216dpi の画像）"""
    if pdf not in _pages:
        _pages.clear()  # 1 回分ずつ持つ（メモリを使いすぎない）
        with tempfile.TemporaryDirectory() as d:
            subprocess.run(['pdftoppm', '-r', '216', '-gray', '-png', pdf, d + '/p'], check=True, stderr=subprocess.DEVNULL)
            out = []
            for f in sorted(os.listdir(d)):
                im = Image.open(os.path.join(d, f)).convert('L')
                a = 1 - np.asarray(im.resize((im.width // 3, im.height // 3), Image.BOX), dtype=float) / 255
                out.append((Field(blur(a)), 255 - np.asarray(im)))
            _pages[pdf] = out
    return _pages[pdf]


def locate(pdf, fig):
    """原本の中で合う場所の候補（近さ, ページ, x, y, そこの画像）を、よく合う順に。粗く候補を出し、似た図を取りちがえないよう細かい画像で決める"""
    a, w, h = fig
    t = blur(shrink(a, w, h))
    cand = []
    for p, (coarse, _) in enumerate(pages(pdf), 1):
        c = coarse.find(t).copy()
        for _ in range(8):
            y, x = np.unravel_index(np.argmax(c), c.shape)
            cand.append((float(c[y, x]), p, int(x), int(y)))
            dy, dx = t.shape[0] // 2, t.shape[1] // 2  # 表の行がずれて重なる所を別の候補に数えない
            c[max(0, y - dy):y + dy + 1, max(0, x - dx):x + dx + 1] = -1
            if c.max() < 0.3:
                break
    cand.sort(reverse=True)
    fine = blur(shrink(a, w * 3, h * 3))
    hits = []
    for c, p, x, y in cand[:8]:
        if c < cand[0][0] - 0.35:
            break
        img = pages(pdf)[p - 1][1]
        y0, x0 = max(0, y * 3 - 9), max(0, x * 3 - 9)
        raw = img[y0:y0 + fine.shape[0] + 18, x0:x0 + fine.shape[1] + 18] / 255
        if raw.shape[0] < fine.shape[0] or raw.shape[1] < fine.shape[1]:
            continue
        m = Field(blur(raw)).find(fine)
        yy, xx = np.unravel_index(np.argmax(m), m.shape)
        hits.append((float(m[yy, xx]), p, x, y, raw[yy:yy + fine.shape[0], xx:xx + fine.shape[1]]))
    return sorted(hits, key=lambda h: -h[0])


def found(a, h):
    """見つかったとみなすか。線が細かくて相関が低くても、違う所がなければよい"""
    return h[0] >= FOUND or (h[0] >= 0.5 and gap(a, h[4]) < 3 * SAME)


def order(pdf, figs):
    """選択肢の図が、原本の (1)(2)… の場所にそのままあるか。問題があれば理由の一覧"""
    hits = [locate(pdf, g) for g in figs]
    n = len(figs)
    miss = [i for i in range(n) if not hits[i] or not found(figs[i][0], hits[i][0])]
    if miss:
        return [f'選択肢 ({i + 1}) が原本で見つからない（いちばん近い所で {hits[i][0][0] if hits[i] else 0:.2f}）' for i in miss]
    # 図のある場所を、よく合う順に選択肢の数だけ拾い、読む順（上の段から、左から）に並べる
    spots = []
    for h in sorted((h for hs in hits for h in hs), key=lambda h: -h[0]):
        if all(h[1] != s[1] or abs(h[2] - s[2]) > 20 or abs(h[3] - s[3]) > 20 for s in spots):
            spots.append(h)
    spots = spots[:n]
    if len(spots) < n:
        return [f'原本で選択肢の場所が {len(spots)}か所しか見つからない（{n}か所のはず）']
    hh = min(g[2] for g in figs) / 2
    spots = sorted(spots, key=lambda h: (h[1], sum(1 for y in {s[3] for s in spots if s[1] == h[1]} if y < h[3] - hh), h[2]))
    out = []
    for i in range(n):
        at = [next((h for h in hits[i] if h[1] == s[1] and abs(h[2] - s[2]) <= 20 and abs(h[3] - s[3]) <= 20), None) for s in spots]
        v = [h[0] if h else -1.0 for h in at]
        d = [gap(figs[i][0], h[4]) if h and h[0] > max(v) - 0.12 else float('inf') for h in at]
        j = int(np.argmax(v))
        # 数字 1 つだけ違う図は相関だけ・違いの大きさだけでは決まらないので、両方がほかの場所を指したときに止める
        if j != i and v[i] < v[j] - 0.01 and d[i] > d[j] + 1:
            out.append(f'選択肢 ({i + 1}) の図が、原本では ({j + 1}) の場所にある（自分の場所 {v[i]:.2f}・そこ {v[j]:.2f}）')
    return out


def pdf_of(q, folder):
    m = re.search(r'(?:^|-)([hr]\d+[fs]?)-\d+$', q['id'])
    s = SUBJ.get(str(q.get('no') or '')[:1])
    if not m or not s:
        return None
    for d in (folder, os.path.join(folder, s)):
        f = os.path.join(d, f'{m.group(1).upper()}_{s}.pdf')
        if os.path.exists(f):
            return f
    return None


# ---------- 検査 ----------
def name(q):
    return q.get('no') or q['id']


def choice_figs(q):
    return [(bi, b) for bi, b in enumerate(q['blanks']) if any(is_svg(c) for c in b['choices'])]


def check(qs, old=None, pdf=None, seen=()):
    """(止める理由, 気をつけること, 目で見る番号, 数)"""
    bad, warn, look = [], [], []
    cnt = dict(choice=0, located=0, figs=0, figs_located=0, nopdf=set())
    oldq = {q['id']: q for q in old or []}
    last = {}
    for q in sorted(qs, key=lambda q: str(q.get('no') or q['id'])):
        n = name(q)
        f = pdf_of(q, pdf) if pdf else None
        if not q.get('figures') and not choice_figs(q) and re.search(r'図(?!書|る|り|っ|記号)', q['text']):
            warn.append(f'{n}：問題文に「図」とあるが図がない')
        for i, x in enumerate(q.get('figures') or []):
            g = ink(x['svg'])
            if g is None:
                continue
            cnt['figs'] += 1
            if trim(g[0]) is None:
                bad.append(f'{n}：問題の図{i + 1}が真っ白')
                continue
            if f:
                hs = locate(f, g)
                if not hs or not found(g[0], hs[0]):
                    bad.append(f'{n}：問題の図{i + 1}が原本と合わない（いちばん近い所で {hs[0][0] if hs else 0:.2f}、{hs[0][1] if hs else 0}ページ）')
                    continue
                p = hs[0][1]
                cnt['figs_located'] += 1
                if p < last.get(f, (0, ''))[0]:
                    bad.append(f'{n}：問題の図{i + 1}が {p}ページで、前の問題 {last[f][1]} の図（{last[f][0]}ページ）より前')
                last[f] = (max(p, last.get(f, (0, ''))[0]), n)
        for bi, b in choice_figs(q):
            cnt['choice'] += 1
            lab = n if len(q['blanks']) == 1 else f'{n}({b.get("label", bi + 1)})'
            ch = b['choices']
            if not all(is_svg(c) for c in ch):
                bad.append(f'{lab}：選択肢の一部だけが図')
                continue
            figs = [ink(c) for c in ch]
            if any(g is None or trim(g[0]) is None for g in figs):
                bad.append(f'{lab}：選択肢の図が画像でない・真っ白')
                continue
            for i, j in itertools.combinations(range(len(ch)), 2):
                v = gap(figs[i][0], figs[j][0])
                if v < SAME:
                    hit = '（正解の番号）' if b['answer'] in (i, j) else ''
                    bad.append(f'{lab}：選択肢 ({i + 1}) と ({j + 1}) が同じ図{hit}（違い {v:.1f}）')
            o = oldq.get(q['id'])
            changed = True
            if o and len(o['blanks']) == len(q['blanks']) and all(is_svg(c) for c in o['blanks'][bi]['choices']) and len(o['blanks'][bi]['choices']) == len(ch):
                och = o['blanks'][bi]['choices']
                changed = och != ch
                og = [ink(c) for c in och]
                for i in range(len(ch)) if changed else ():
                    s = [olds(figs[i], g) for g in og]
                    if s[i] < max(s) - 0.02:
                        bad.append(f'{lab}：選択肢 ({i + 1}) が、直す前の版では ({int(np.argmax(s)) + 1}) の図に近い（同じ番号 {s[i]:.2f}・最大 {max(s):.2f}）')
            if pdf and not f:
                cnt['nopdf'].add(lab)
            if f:
                ng = order(f, figs)
                (warn if n in EYE else bad).extend(f'{lab}：{x}' + ('　→ 目で確かめ済み' if n in EYE else '') for x in ng)
                cnt['located'] += not ng
            if changed and n not in seen:
                look.append(n)
    return bad, warn, look, cnt


def _part(args):
    return check(*args)


def check_all(qs, old=None, pdf=None, seen=(), jobs=3):
    """回ごとに分けて check() を並べて走らせ、結果を 1 つにまとめる"""
    parts = {}
    for q in qs:
        parts.setdefault((pdf_of(q, pdf) if pdf else '') or str(q.get('no') or q['id'])[:1], []).append(q)
    args = [(v, old, pdf, seen) for v in parts.values()]
    if jobs > 1 and len(args) > 1:
        from multiprocessing import Pool
        with Pool(jobs) as pool:
            rs = pool.map(_part, args, chunksize=1)
    else:
        rs = [_part(a) for a in args]
    bad, warn, look = ([x for r in rs for x in r[i]] for i in range(3))
    cnt = {k: set().union(*(r[3][k] for r in rs)) if k == 'nopdf' else sum(r[3][k] for r in rs) for k in ('choice', 'located', 'figs', 'figs_located', 'nopdf')}
    if look:
        bad.append(f'選択肢が図の問題を目で見ていない：{",".join(sorted(set(look)))}（--sheet の画像を原本と見くらべて、--seen に番号を書く）')
    return bad, warn, look, cnt


def sheet(qs, out, old=None):
    """選択肢が図の問題を 1 枚ずつの画像にする（上：新しい版、下：直す前の版。正解に印）"""
    os.makedirs(out, exist_ok=True)
    oldq = {q['id']: q for q in old or []}
    W, H = 380, 260
    for q in qs:
        for bi, b in choice_figs(q):
            rows = [('new', b)]
            o = oldq.get(q['id'])
            if o and bi < len(o['blanks']):
                rows.append(('old', o['blanks'][bi]))
            S = Image.new('RGB', (W * max(len(r[1]['choices']) for r in rows), H * len(rows)), 'white')
            d = ImageDraw.Draw(S)
            for r, (tag, bb) in enumerate(rows):
                for i, c in enumerate(bb['choices']):
                    g = ink(c) if is_svg(c) else None
                    if g is None:
                        continue
                    im = Image.fromarray(np.uint8((1 - g[0]) * 255))
                    im.thumbnail((W - 16, H - 36))
                    S.paste(im, (i * W + 8, r * H + 28))
                    d.text((i * W + 8, r * H + 6), f'{name(q)} {tag} ({i + 1}){" ANSWER" if i == bb["answer"] else ""}', fill='red', font_size=16)
                    d.rectangle((i * W, r * H, (i + 1) * W - 1, (r + 1) * H - 1), outline='gray')
            S.save(os.path.join(out, f'{name(q)}_{bi + 1}.png'))


def load(files):
    qs = []
    for f in files or []:
        with open(f, encoding='utf-8') as fh:
            qs += json.load(fh).get('questions', [])
    return qs


def report(bad, warn, cnt):
    print(f'選択肢が図の問題 {cnt["choice"]}（原本で場所と並びを確かめた {cnt["located"]}）・問題の図 {cnt["figs"]}枚（原本で見つけた {cnt["figs_located"]}）')
    if cnt['nopdf']:
        print('原本の PDF がなくて見くらべていない：' + '、'.join(sorted(cnt['nopdf'])))
    for w in warn:
        print('  注意 ' + w)
    for b in bad:
        print('  NG  ' + b)
    print('検査 NG：Drive に置かないこと' if bad else '検査 OK')


def main():
    ap = argparse.ArgumentParser(description='過去問パックの図の検査')
    ap.add_argument('pack', nargs='+')
    ap.add_argument('--old', nargs='*', default=[])
    ap.add_argument('--pdf', default='')
    ap.add_argument('--sheet', default='')
    ap.add_argument('--seen', default='')
    ap.add_argument('--jobs', type=int, default=3)
    a = ap.parse_args()
    qs, old = load(a.pack), load(a.old)
    if a.sheet:
        sheet(qs, a.sheet, old)
    bad, warn, _, cnt = check_all(qs, old, a.pdf, {x.strip() for x in a.seen.split(',') if x.strip()}, a.jobs)
    report(bad, warn, cnt)
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
