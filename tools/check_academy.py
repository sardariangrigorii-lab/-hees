"""Check static assets, routes and course fragments, including hosting under a subpath."""
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urljoin,urlsplit,unquote
from functools import lru_cache
import re
root=Path(__file__).resolve().parents[1]/'public/academy'
prefix='https://example.invalid/repository/academy/'
class Page(HTMLParser):
 def __init__(self):
  super().__init__();self.ids=set();self.refs=[]
 def handle_starttag(self,t,attrs):
  d=dict(attrs)
  if d.get('id'):self.ids.add(d['id'])
  for k in ('href','src','poster'):
   if d.get(k):self.refs.append(d[k])
@lru_cache(None)
def page(p):
 q=Page();q.feed(p.read_text());return q
n=0;external=set(); programs=set()
for p in root.rglob('*'):
 if not p.is_file():continue
 assert p.suffix.lower() not in ('.pdf','.zip','.env','.mp3','.sqlite'),p
 if p.suffix not in ('.html','.css'):continue
 refs=re.findall(r'url\(\s*["\']?([^)"\'\s]+)',p.read_text())
 if p.suffix=='.html':
  q=page(p);refs+=q.refs
  programs.update(i for i in q.ids if re.fullmatch(r'program-\d+',i))
 for raw in refs:
  if raw.startswith(('data:','mailto:','javascript:')):continue
  url=urljoin(prefix+p.relative_to(root).as_posix(),raw);u=urlsplit(url)
  if u.hostname!='example.invalid':
   assert u.scheme=='https' and u.hostname=='31-220-79-153.nip.io' and u.path in ('/demo/chess-vhod-9q3t7w/doska.html','/demo/chess-vhod-9q3t7w/vhod-sem.html'),(p,raw)
   external.add(url);continue
  # The Academy also links to Vite entries which sit beside its static directory.
  entries={'/repository/index.html':'index.html','/repository/smart-bots/':'smart-bots/index.html'}
  if u.path in entries:
   assert (root.parents[1]/entries[u.path]).is_file(),(p,raw)
   n+=1;continue
  assert url.startswith(prefix),(p,raw)
  target=root/unquote(u.path[len('/repository/academy/'):])
  if target.is_dir():target=target/'index.html'
  assert target.is_file(),(p,raw,target)
  if u.fragment and target.suffix=='.html':assert unquote(u.fragment) in page(target).ids,(p,raw)
  n+=1
assert programs=={'program-'+str(n) for n in range(1,14)},programs
print(f'{n} local references verified, {len(programs)} programs, {len(external)} server URLs')
