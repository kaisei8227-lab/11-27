import re,sys
src=open(sys.argv[1]).read()
css=src[src.index('<style>')+7:src.index('</style>')]
css=re.sub(r'/\*.*?\*/','',css,flags=re.S)
DROP=re.compile(r'^(html|body|header|\.back\b|\.modal|\.list\b|\.item\b|\.stage-item|\.modal-actions|\.mbtn|\.rank-table|\.rt-|\.group-list|\.gl-|\.matched-fx|body\.matched|\.cpu-opts|\.pills|\.pill\b|\.rank-emblem-btn|\.emblem\b)')
def split_sel(s):
    out=[];depth=0;cur=''
    for ch in s:
        if ch in '([': depth+=1
        if ch in ')]': depth-=1
        if ch==',' and depth==0: out.append(cur);cur=''
        else: cur+=ch
    out.append(cur); return [x.strip() for x in out if x.strip()]
def fix(sel):
    sel=sel.replace('.panel','.bs-panel')
    m=re.match(r'^(body(?:\.[\w-]+)+)\s+(.*)$',sel)
    if m and not m.group(1).startswith('body.matched'): return f'{m.group(1)} .bsl {m.group(2)}'
    if DROP.match(sel): return None
    if sel=='*': return '.bsl *'
    return '.bsl '+sel
def parse(s):
    out=[];i=0
    while i<len(s):
        j=s.find('{',i)
        if j<0: break
        head=s[i:j].strip()
        # find matching brace
        d=0;k=j
        while True:
            if s[k]=='{': d+=1
            elif s[k]=='}':
                d-=1
                if d==0: break
            k+=1
        body=s[j+1:k]
        if head.startswith('@media'):
            inner=parse(body)
            if inner.strip(): out.append(f'{head} {{\n{inner}\n}}')
        elif head.startswith('@keyframes'):
            out.append(f'{head} {{{body}}}')
        else:
            sels=[x for x in (fix(x) for x in split_sel(head)) if x]
            if sels: out.append(f'{", ".join(sels)} {{{body.strip()}}}')
        i=k+1
    return '\n'.join(out)
print('/* battle_select.html の見た目を 2Pick の待機画面で使うために、.bsl の中だけに効くようにしたもの（scripts で自動生成） */')
print(parse(css))
