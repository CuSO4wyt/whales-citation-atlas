"""Freeze the full OpenAlex query and the most widely shared reference neighbors."""
import argparse
import collections
import csv
import datetime
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import urllib.parse

ROOT = Path(__file__).resolve().parents[1]
FILTER = "institutions.id:I881766915,primary_topic.subfield.id:1709,from_publication_date:2018-01-01,to_publication_date:2023-12-31"
FIELDS = "id,display_name,publication_year,primary_topic,referenced_works,cited_by_count"

def request(params):
    q = {**params, "select": FIELDS, "per_page": 100}
    if os.environ.get("OPENALEX_API_KEY"):
        q["api_key"] = os.environ["OPENALEX_API_KEY"]
    url = 'https://api.openalex.org/works?' + urllib.parse.urlencode(q)
    # The URL is supplied over stdin so an API key never appears in process arguments.
    opts = 'url = "' + url + '"'
    out = subprocess.run(['curl','--silent','--show-error','--fail','--max-time','60','--retry','2','--config','-'],
                         input=opts, text=True, capture_output=True)
    if out.returncode:
        raise RuntimeError(out.stderr.strip())
    return json.loads(out.stdout)

def works(params):
    page = request({**params, "cursor":"*"})
    total = page["meta"]["count"]
    items = list(page["results"])
    while len(items) < total:
        cursor = page["meta"]["next_cursor"]
        if not cursor: raise ValueError("Incomplete OpenAlex results")
        page = request({**params, "cursor":cursor})
        items.extend(page["results"])
    return items, total

def short(identifier):
    return identifier.rsplit('/',1)[-1]

def csvfile(path, fields, rows):
    with path.open('w', newline='',encoding='utf-8') as f:
        w=csv.DictWriter(f,fieldnames=fields,lineterminator='\n')
        w.writeheader()
        w.writerows(rows)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--output',type=Path,required=True,help='New or empty output directory')
    output=p.parse_args().output.resolve()
    if output.exists() and list(output.iterdir()): p.error("Choose an empty destination to preserve the reviewed snapshot.")
    output.mkdir(exist_ok=True,parents=True)
    seeds,total=works({"filter":FILTER})
    byid={short(r['id']):r for r in seeds}
    if len(byid)!=total: raise ValueError("Non-unique seed IDs")
    seedids=set(byid)
    refs={key:{short(x) for x in r['referenced_works']} - {key} for key,r in byid.items()}
    counts=collections.Counter(x for s in refs.values() for x in s if x not in seedids)
    shared=sorted((x for x,n in counts.items() if n>=2), key=lambda x:(-counts[x],x))[:40]
    if shared:
        for start in range(0,len(shared),20):
            neighbors,_=works({"filter":"openalex:" + '|'.join(shared[start:start+20])})
            for r in neighbors: byid[short(r['id'])]=r
    rows=[]
    for key,r in sorted(byid.items()):
        t=r.get('primary_topic') or {}
        rows.append(dict(id=key,title=r['display_name'] or key,year=r['publication_year'],field=(t.get('field') or {}).get('display_name','Unclassified'),
                         subfield=(t.get('subfield') or {}).get('display_name','Unclassified'),topic=t.get('display_name','Unclassified'),
                         is_seed=int(key in seedids),cited_by_count=r['cited_by_count']))
    edges=sorted((s,t) for s,targets in refs.items() for t in targets if t in byid)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        folder=Path(tmp)
        csvfile(folder/'works.csv',list(rows[0]),rows)
        csvfile(folder/'citations.csv',['citing_id','cited_id'],(dict(citing_id=s,cited_id=t) for s,t in edges))
        # Source IDs of all references are retained so each included edge can be audited offline.
        (folder/'seed_references.json').write_text(json.dumps({s:sorted(v) for s,v in sorted(refs.items())},indent=2)+'\n')
        adjacent={k:set() for k in byid}
        for s,t in edges: adjacent[s].add(t); adjacent[t].add(s)
        unseen=set(byid); sizes=[]
        while unseen:
            queue=[unseen.pop()]; size=0
            while queue:
                item=queue.pop(); size+=1
                for other in adjacent[item] & unseen: unseen.remove(other);queue.append(other)
            sizes.append(size)
        manifest=dict(source="OpenAlex Works API",source_url="https://api.openalex.org/works",license="OpenAlex bibliographic metadata (CC0)",date_retrieved_utc=datetime.datetime.now(datetime.timezone.utc).date().isoformat(),
                      dataset="Nanjing University · Human–Computer Interaction",filter=FILTER,selected_fields=FIELDS,context_rule="Up to 40 non-seed works referenced by at least two distinct seed papers. Sort by number of citing seeds descending, then work ID ascending.",
                      edge_rule="Observed references from seeds to retained seed/context works, excluding self-loops. Context-to-context and incoming citations from outside the seed set are not sampled.",
                      seed_count=len(seedids),matched_count=total,context_count=len(byid)-len(seedids),edge_count=len(edges),unresolved_context_ids=sorted(set(shared)-set(byid)),topics=len({x['topic'] for x in rows}),component_sizes=sorted(sizes,reverse=True),
                      sha256={x.name:hashlib.sha256(x.read_bytes()).hexdigest() for x in sorted(folder.iterdir())})
        (folder/'manifest.json').write_text(json.dumps(manifest,indent=2,ensure_ascii=False)+'\n')
        for f in folder.iterdir(): f.replace(output/f.name)
    print(json.dumps({k:manifest[k] for k in ('seed_count','context_count','edge_count','topics')}))
if __name__=='__main__': main()
