"""Reconcile both displayed graphs with the OpenAlex snapshot, including edge direction."""
import csv, json
from collections import Counter
from pathlib import Path

here = Path(__file__).resolve().parent
data = here.parent / 'data'
read = lambda p: list(csv.DictReader(p.open(encoding='utf-8')))
works = {r['id']:r for r in read(data/'works.csv')}
edges = {(r['citing_id'],r['cited_id']) for r in read(data/'citations.csv')}
counts = Counter(target for source,target in edges if works[target]['is_seed']=='0')
refs = set(sorted(counts, key=lambda uid: (-counts[uid],uid))[:4])
wanted = {(s,t) for s,t in edges if t in refs}
endpoints = {i for e in wanted for i in e}
force=json.loads((here/'runs/3332a6da6fac40ff.json').read_text())
bundle=json.loads((here/'runs/4a05360fafc64256.json').read_text())
assert force['status']==bundle['status']=='succeeded'
assert bundle['parent_run_id']==force['run_id'] and bundle['data_run_id']==force['data_run_id']
assert force['datasets']==bundle['datasets']
for run in (force,bundle):
    ds=run['datasets']
    observed={(r['source'],r['target']) for r in ds['network_links']}
    assert observed==wanted and len(ds['network_links'])==len(wanted)
    assert {r['id'] for r in ds['network_nodes']}==endpoints
    for r in ds['network_nodes']: assert r['topic']==works[r['id']]['topic']
cross=sum(works[s]['topic']!=works[t]['topic'] for s,t in wanted)
assert ('W2794588549','W2394945029') in wanted
print(f'{len(endpoints)} papers, {len(wanted)} directed citations, {cross} cross-topic links. Identical inputs in both layouts.')
