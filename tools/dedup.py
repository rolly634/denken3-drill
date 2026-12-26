"""過去問の重複を探して、アプリの重複表 dups.js を作る（v1.31.0）。

    python3 tools/dedup.py パック1.json パック2.json …           # 一覧を出すだけ
    python3 tools/dedup.py --write パック1.json パック2.json …   # dups.js も書き直す

読むのは Drive の過去問パック（KK_WORK など、リポジトリの外に置いたもの）。
dups.js に書くのは番号と回（「T203」「R5上 問5」）だけで、問題文・選択肢・解説は入れない。

分け方（科目の中で 2 問ずつ比べる）：
- 完全一致：問題文・選択肢・答え・図の数字が同じ。言い回しの手直し（「(ア),(イ)及び(ウ)」→「(ア)〜(ウ)」、
  全角・半角、記号）や、答えでない選択肢の文言を少し直しただけのものも、同じ知識を問うので同じ問題とみなす。
  一番古い番号を代表にして、ほかは別名にする（番号は振り直さない）。
- 類題：
  - 数値違い：問題文や図の数値だけが違い、答えが変わる。計算は数値違いを解くことが練習になるので、まとめずにつなぐ。
  - 記述違い：「正しいもの／誤っているもの」を選ぶ問題で、5 つの記述のうち 3 つ以上が同じで、残りが入れ替わっている。
- 問題文の書き出しが同じでも、記述がほとんど違うもの（同じ分野の別の問題）はつながない。

図のある問題は、番号の付いた文字が図の中に残っていないと（PDF から切り出した図は文字も線になっている）図の違いを自動で
見分けられない。どちらかの問題に図があるのに「完全一致」と出た組は、図を目で見比べて FIG_SEEN に書くまで
「図を目で確かめる」に出し、dups.js は書かない（2026-12-26、T190 と T244・T280 の取り違えのあと）。

自動の判定で決めきれないものは、下の MERGE（同じ問題にする）・SIMILAR（類題にする）・APART（つながない）で直す。
"""
import difflib, itertools, json, re, sys, unicodedata
from collections import Counter

# 目で見て決めたもの（番号だけ）。2026-12-20、電験 理論 T001〜T324・電力 E001〜E255 で確認。2026-12-25 に機械 M001〜M324、法規 L001〜L234 を足した
MERGE = {  # 答えでない選択肢・問題文の言い回しを少し直しただけ
    ('E144', 'E178'), ('T191', 'T299'), ('T109', 'T308'), ('T064', 'T226'), ('E053', 'E154'),
    # 2026-12-25、機械 M001〜M324 で確認（真理値表・組合せ表の書き方の違い、ただし書きの追加、答えでない記述の手直し）
    ('M072', 'M270'), ('M263', 'M299'), ('M010', 'M227'), ('M085', 'M228'), ('M058', 'M310'),
}
SIMILAR = {  # 例 ('E108', 'E175'): 'part'
    # 2026-12-26：問題文も選択肢も同じで、図のコンデンサの値と正解だけが違う。同じ問題にまとめない
    ('T190', 'T244'): 'num', ('T190', 'T280'): 'num',
    # 2026-12-25、機械：数値違い（2 進数の値・巻上の速さや出力・試験の数値）と、一部の空欄や小問が違う同じ題材の問題
    ('M086', 'M248'): 'num', ('M170', 'M243'): 'num', ('M243', 'M297'): 'num', ('M154', 'M245'): 'num', ('M154', 'M281'): 'num',
    ('M132', 'M313'): 'part', ('M117', 'M314'): 'part', ('M142', 'M214'): 'part',
    # 2026-12-25、法規 L001〜L234：法改正で文言が変わった同じ問題（配電事業・蓄電所の追加）は、まとめずにつなぐ
    ('L049', 'L157'): 'part', ('L053', 'L170'): 'part', ('L138', 'L228'): 'part',
    ('L074', 'L202'): 'part', ('L082', 'L148'): 'part',  # 数値ではなく条文の言い回しが変わった
}
APART = set()
# 図のある「完全一致」の組のうち、図を目で見比べて同じと確かめたもの（番号だけ）
FIG_SEEN = {  # 2026-12-26、理論・電力・機械・法規
    ('E084', 'E221'), ('E102', 'E204'), ('L012', 'L208'), ('L019', 'L177'), ('L025', 'L154'),
    ('L052', 'L167'), ('L090', 'L168'), ('L090', 'L181'), ('L091', 'L155'), ('L091', 'L194'),
    ('L102', 'L169'), ('L155', 'L194'), ('L168', 'L181'), ('M014', 'M266'), ('M014', 'M284'),
    ('M032', 'M212'), ('M033', 'M321'), ('M034', 'M286'), ('M046', 'M280'), ('M053', 'M306'),
    ('M072', 'M270'), ('M103', 'M319'), ('M107', 'M233'), ('M196', 'M250'), ('M197', 'M269'),
    ('M232', 'M268'), ('M263', 'M299'), ('M266', 'M284'), ('T004', 'T220'), ('T005', 'T313'),
    ('T006', 'T203'), ('T006', 'T239'), ('T027', 'T242'), ('T050', 'T302'), ('T052', 'T233'),
    ('T052', 'T251'), ('T059', 'T311'), ('T064', 'T226'), ('T071', 'T269'), ('T072', 'T216'),
    ('T078', 'T257'), ('T091', 'T218'), ('T108', 'T214'), ('T109', 'T308'), ('T114', 'T221'),
    ('T125', 'T306'), ('T154', 'T298'), ('T157', 'T319'), ('T160', 'T232'), ('T161', 'T215'),
    ('T168', 'T312'), ('T203', 'T239'), ('T212', 'T320'), ('T233', 'T251'), ('T244', 'T280'),
}

OUT = 'dups.js'


def loose(s):
    s = re.sub(r'<svg.*?</svg>', '[SVG]', s, flags=re.S)
    s = unicodedata.normalize('NFKC', s)
    s = re.sub(r'\s+', '', s)
    s = s.replace('\\mathrm', '').replace('\\dfrac', '\\frac').replace('\\tfrac', '\\frac').replace('\\,', '').replace('\\Omega', 'Ω')
    s = re.sub(r'[${}]', '', s)
    for a in '·⋅･':
        s = s.replace(a, '・')
    s = s.replace('−', '-').replace('~', '〜').replace('～', '〜')
    s = re.sub(r'\(ア\)(,\([イウエオカ]\))*(及び|,)\(([イウエオカ])\)', r'(ア)〜(\3)', s)
    s = s.replace('(選択問題)', '')
    return s


def nums(s):
    return Counter(re.findall(r'\d+(?:\.\d+)?', s))


def nonum(s):
    return re.sub(r'\d+(?:\.\d+)?', '#', s)


def ratio(a, b):
    return difflib.SequenceMatcher(None, a, b, autojunk=False).ratio()


def figtext(q):
    return unicodedata.normalize('NFKC', ' '.join(' '.join(re.findall(r'>([^<>]+)<', f.get('svg', ''))) for f in (q.get('figures') or [])))


def has_fig(q):
    """問題の図か選択肢の図がある"""
    return bool(q.get('figures')) or any('<svg' in c for b in q['blanks'] for c in b['choices'])


def exam_of(q):
    """「T203（R5上 問5）」→「R5上 問5」"""
    m = re.search(r'[（(]([^（）()]+)[）)]\s*$', q.get('source') or '')
    return m.group(1) if m else (q.get('source') or '')


def shared_statements(A, B):
    """選択肢（記述）のうち、ほぼ同じ文が相手にもある数"""
    if len(A['q']['blanks']) != 1 or len(B['q']['blanks']) != 1:
        return 0
    ca, cb = A['ch'][0], B['ch'][0]
    if min(map(len, ca + cb)) < 20:
        return 0  # 記述ではない（語句や数値の組合せ）
    return sum(1 for x in ca if any(ratio(x, y) >= 0.9 for y in cb))


def classify(questions):
    info = {}
    for q in questions:
        if not re.fullmatch(r'[TEML]\d{3}', str(q.get('no') or '')):
            continue
        info[q['no']] = dict(q=q, t=loose(q['text']),
                             ch=[sorted(loose(c) for c in b['choices']) for b in q['blanks']],
                             an=[loose(b['choices'][b['answer']]) for b in q['blanks']], fig=figtext(q))
    pairs = {}
    by = {}
    for no in info:
        by.setdefault(no[0], []).append(no)
    for L in by.values():
        for a, b in itertools.combinations(sorted(L), 2):
            A, B = info[a], info[b]
            ta, tb = A['t'], B['t']
            if abs(len(ta) - len(tb)) > max(len(ta), len(tb)) * 0.15:
                continue
            if difflib.SequenceMatcher(None, ta, tb, autojunk=False).quick_ratio() < 0.9:
                continue
            rt, rn = ratio(ta, tb), ratio(nonum(ta), nonum(tb))
            if rn < 0.93:
                continue
            cha = '|'.join('|'.join(x) for x in A['ch'])
            chb = '|'.join('|'.join(x) for x in B['ch'])
            rc, rcn = ratio(cha, chb), ratio(nonum(cha), nonum(chb))
            same_t = rt >= 0.95 and nums(ta) == nums(tb)
            same_c = A['ch'] == B['ch'] or rc >= 0.97
            same_a = A['an'] == B['an'] or ratio('|'.join(A['an']), '|'.join(B['an'])) >= 0.97
            same_f = nums(A['fig']) == nums(B['fig'])
            if same_t and same_c and same_a and same_f:
                pairs[(a, b)] = 'same'
            elif rn >= 0.95 and rcn >= 0.85 and not (same_t and same_c and same_a and same_f):
                pairs[(a, b)] = 'num'  # 問題文・選択肢の形は同じで、数値か答えが違う
            elif shared_statements(A, B) >= 3:
                pairs[(a, b)] = 'part'
    # 渡したパックにない番号の組は使わない（科目の一部だけで調べるとき）
    for k in MERGE:
        if all(x in info for x in k):
            pairs[tuple(sorted(k))] = 'same'
    for k, v in SIMILAR.items():
        if all(x in info for x in k):
            pairs[tuple(sorted(k))] = v
    for k in APART:
        pairs.pop(tuple(sorted(k)), None)
    unseen = sorted(k for k, kind in pairs.items()
                    if kind == 'same' and k not in FIG_SEEN and any(has_fig(info[x]['q']) for x in k))
    for k in unseen:
        pairs.pop(k)
    # 完全一致はつながりごとにまとめ、一番古い番号（番号が小さい）を代表にする
    parent = {}

    def find(x):
        while parent.get(x, x) != x:
            x = parent[x]
        return x
    for (a, b), kind in pairs.items():
        if kind == 'same':
            ra, rb = find(a), find(b)
            if ra != rb:
                parent[max(ra, rb)] = min(ra, rb)
    groups = {}
    for (a, b), kind in pairs.items():
        if kind == 'same':
            for x in (a, b):
                groups.setdefault(find(x), set()).add(x)
    groups = {rep: sorted(m - {rep}) for rep, m in groups.items()}
    links = {}
    for (a, b), kind in pairs.items():
        if kind == 'same':
            continue
        ra, rb = find(a), find(b)
        if ra == rb:
            continue
        key = tuple(sorted((ra, rb)))
        if key not in links or kind == 'num':
            links[key] = kind
    src = {}
    for rep, al in groups.items():
        for x in [rep] + al:
            src[x] = exam_of(info[x]['q'])
    for (a, b) in links:
        for x in (a, b):
            src[x] = exam_of(info[x]['q'])
    return groups, links, src, unseen


def js(groups, links, src, stamp):
    out = ['/* 過去問の重複表（tools/dedup.py で作る。手で直さない）',
           '   same：完全一致。キーが代表（一番古い番号）で、値が同じ問題の別名。番号は振り直さない。',
           '   similar：類題。[番号, 番号, 種類]。種類 num＝数値違い、part＝記述が一部違う。番号は代表で書く。',
           '   src：表に出てくる番号の回（出題年度の表示に使う）。問題文・選択肢は入れない。 */',
           'const DUPS = {', f"  made: '{stamp}',", '  same: {']
    for rep in sorted(groups):
        out.append(f"    {rep}: [{', '.join(repr(x) for x in groups[rep])}],")
    out.append('  },')
    out.append('  similar: [')
    for (a, b), k in sorted(links.items()):
        out.append(f"    ['{a}', '{b}', '{k}'],")
    out.append('  ],')
    out.append('  src: {')
    keys = sorted(src)
    for i in range(0, len(keys), 4):
        out.append('    ' + ' '.join(f"{k}: '{src[k]}'," for k in keys[i:i + 4]))
    out.append('  },')
    out.append('};')
    return '\n'.join(out).replace('"', "'") + '\n'


def main(argv):
    write = '--write' in argv
    files = [a for a in argv if not a.startswith('--')]
    qs = []
    for f in files:
        with open(f, encoding='utf-8') as fh:
            qs += json.load(fh).get('questions', [])
    groups, links, src, unseen = classify(qs)
    n_alias = sum(len(v) for v in groups.values())
    print(f'完全一致 {len(groups)} 組（別名 {n_alias} 問）・類題 {len(links)} 組')
    for rep in sorted(groups):
        print(f"  {rep}（{src[rep]}） = " + '、'.join(f"{x}（{src[x]}）" for x in groups[rep]))
    print('類題：')
    for (a, b), k in sorted(links.items()):
        print(f"  {a}（{src[a]}） ~ {b}（{src[b]}） {'数値違い' if k == 'num' else '記述違い'}")
    if unseen:
        print('図を目で確かめる（同じなら FIG_SEEN、違うなら SIMILAR か APART に書く）：')
        for a, b in unseen:
            print(f'  {a} と {b}')
        if write:
            print('確かめていない図があるので、dups.js は書きませんでした')
        return 1
    if write:
        import datetime, os
        path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), OUT)
        with open(path, 'w', encoding='utf-8') as fh:
            fh.write(js(groups, links, src, datetime.date.today().isoformat()))
        print('書きました：', path)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
