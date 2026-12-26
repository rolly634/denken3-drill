"""図の検査（tools/figcheck.py）の試験。作りものの図だけを使う。

    pip install numpy pillow && python3 tests/figcheck_test.py
"""
import base64, io, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'tools'))
from PIL import Image, ImageDraw
import figcheck as F


def fig(kind, pad=0):
    """軸の付いた、形の少しずつ違うグラフ。pad は切り取りの余白（入れちがいは切り取りの大きさが少し違うことがある）"""
    im = Image.new('RGB', (420 + pad, 300 + pad), 'white')
    d = ImageDraw.Draw(im)
    o = pad // 2
    d.line((o + 40, o + 20, o + 40, o + 260, o + 400, o + 260), fill='black', width=3)
    pts = [[(40, 250), (400, 40)], [(40, 40), (400, 250)], [(40, 150), (200, 40), (400, 150)],
           [(40, 40), (200, 250), (400, 40)], [(40, 250), (200, 250), (200, 60), (400, 60)]][kind]
    d.line([(x + o, y + o) for x, y in pts], fill='black', width=4)
    b = io.BytesIO(); im.save(b, 'PNG')
    w, h = im.width / 3, im.height / 3
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}"><image width="{w}" height="{h}" href="data:image/png;base64,{base64.b64encode(b.getvalue()).decode()}"/></svg>'


def q(choices, answer=4, no='T901'):
    return {'id': 'r99-01', 'no': no, 'text': '図のグラフを選べ。', 'blanks': [{'choices': choices, 'answer': answer}]}


def main():
    good = [fig(i) for i in range(5)]
    run = lambda qs, old=None, seen=('T901',): F.check_all(qs, old, '', set(seen), 1)[0]
    cases = [
        ('正しい図は通る', run([q(good)]), None),
        ('同じ図が 2 つ（切り取りの大きさが違っても）', run([q(good[:4] + [fig(1, 14)])]), '同じ図'),
        ('直す前の版と番号が入れちがい', run([q([good[4], good[3], good[2], good[1], good[0]])], [q(good)]), 'T901'),
        ('真っ白・一部だけ図', run([q(good[:4] + ['文字の選択肢'])]), 'T901'),
        ('目で見ていない', run([q(good)], seen=()), '目で見ていない'),
    ]
    ng = 0
    for name, bad, want in cases:
        ok = not bad if want is None else any(want in b for b in bad)
        ng += not ok
        print(('  ok  ' if ok else '  NG  ') + name + ('' if ok else f'：{bad}'))
    sys.exit(1 if ng else 0)


if __name__ == '__main__':
    main()
