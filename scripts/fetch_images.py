"""Download free-to-use photos for every image slot from ONE source: the NASA Image and Video Library.

    python3 scripts/fetch_images.py            # download + update machines.json + write CREDITS.md
    python3 scripts/fetch_images.py --dry-run  # only show which photos would be picked

Needs network access to images-api.nasa.gov and images-assets.nasa.gov.

- One unique photo per slot (Cosmic Card + every timeline event); a NASA ID is never used twice.
- Card photos are the largest available rendition ("orig"), resized to 1600 px and saved as WebP.
- Event photos use the "large" rendition, resized to 1280 px.
- Every photo's title, creator/photographer, NASA centre, date and source page are written to
  CREDITS.md and public/data/credits.json, and the credit is shown on the site under the photo.
- If no unused, relevant photo is found for a slot, the slot keeps its placeholder and is listed
  in the report (it never falls back to a duplicate).
NASA media is generally not copyrighted (https://www.nasa.gov/nasa-brand-center/images-and-media/);
each photo's own page should still be checked for third-party notices, which this script flags.
"""
import io, json, os, re, sys, time
import requests
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'public/data/machines.json')
OUT = os.path.join(ROOT, 'public/images')
API = os.environ.get('NASA_IMAGES_API', 'https://images-api.nasa.gov')  # override only for offline testing
DRY = '--dry-run' in sys.argv

# A result must mention one of these (title / description / keywords) to count as relevant.
MUST = {
    'apollo11-lm': ['apollo 11', 'as11', 'as-11', 'eagle'], 'apollo12-lm': ['apollo 12', 'as12', 'as-12', 'intrepid'],
    'apollo15-lm': ['apollo 15', 'as15', 'as-15', 'falcon'], 'mars-pathfinder': ['pathfinder', 'sojourner', 'sagan memorial'],
    'kepler': ['kepler'], 'surveyor3': ['surveyor'], 'viking1': ['viking'], 'near-shoemaker': ['near', 'eros', 'mathilde', 'shoemaker'],
}
THIRD_PARTY = re.compile(r'©|copyright|courtesy of (?!nasa)|getty|ap photo|reuters', re.I)

s = requests.Session(); s.headers['User-Agent'] = 'CosmicTales-education/1.0'

def get_json(url, **params):
    for attempt in range(3):
        try:
            r = s.get(url, params=params, timeout=30); r.raise_for_status(); return r.json()
        except Exception as e:
            if attempt == 2: raise
            time.sleep(2)

def search(q):
    j = get_json(f'{API}/search', q=q, media_type='image')
    return [(it['data'][0], it.get('links', [{}])[0].get('href')) for it in j['collection']['items'] if it.get('data')]

def renditions(nasa_id):
    j = get_json(f'{API}/asset/{nasa_id}')
    return [i['href'] if i['href'].startswith('http://127.') else i['href'].replace('http://', 'https://') for i in j['collection']['items']]

def pick_rendition(urls, hd):
    order = ['~orig.jpg', '~large.jpg', '~medium.jpg'] if hd else ['~large.jpg', '~medium.jpg', '~orig.jpg']
    for suf in order + ['~orig.png', '~large.png', '~orig.tif']:
        for u in urls:
            if u.lower().endswith(suf): return u
    return None

def relevant(meta, mid):
    hay = ' '.join([meta.get('title', ''), meta.get('description', ''), ' '.join(meta.get('keywords', []) or [])]).lower()
    return any(k in hay for k in MUST[mid])

def save(url, path, max_px):
    r = s.get(url, timeout=120); r.raise_for_status()
    im = Image.open(io.BytesIO(r.content)); im.load()
    im = im.convert('RGB'); im.thumbnail((max_px, max_px), Image.LANCZOS)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path, 'WEBP', quality=86, method=6)
    return im.size

def credit_of(meta, nasa_id, asset_url):
    creator = meta.get('photographer') or meta.get('secondary_creator') or ''
    centre = meta.get('center') or ''
    who = ' / '.join(x for x in [creator, f'NASA {centre}'.strip() if centre else 'NASA'] if x)
    return {
        'nasa_id': nasa_id, 'title': meta.get('title', ''), 'creator': who,
        'date': (meta.get('date_created') or '')[:10],
        'source': f'https://images.nasa.gov/details/{nasa_id}', 'file': asset_url,
        'license': 'NASA media - generally not subject to copyright in the US (NASA media usage guidelines)',
        'check': bool(THIRD_PARTY.search(meta.get('description', '') + ' ' + creator)),
    }

def main():
    data = json.load(open(DATA, encoding='utf-8'))
    queries = json.load(open(os.path.join(ROOT, 'scripts/image_queries.json'), encoding='utf-8'))
    used, credits, missing = set(), [], []
    for m in data['machines']:
        q = queries.get(m['id']);
        if not q: continue
        slots = [('card', None, q['card'])] + [(f'event-{i + 1}', e, q['events'][i] if i < len(q['events']) else []) for i, e in enumerate(m['events'])]
        for slot, ev, terms in slots:
            chosen = None
            for term in terms + [m['name']]:  # final fallback: the machine name itself
                for meta, _thumb in search(term):
                    nid = meta.get('nasa_id')
                    if nid in used or not relevant(meta, m['id']): continue
                    url = pick_rendition(renditions(nid), hd=slot == 'card')
                    if url: chosen = (nid, meta, url); break
                if chosen: break
            label = f"{m['id']}/{slot}" + (f" ({ev['title']})" if ev else ' (Cosmic Card)')
            if not chosen:
                missing.append(label); print('  MISSING ', label); continue
            nid, meta, url = chosen; used.add(nid)
            print(f"  {label:55s} <- {nid}: {meta.get('title', '')[:60]}")
            if DRY: continue
            rel = f"/images/{m['id']}/{slot}.webp"
            w, h = save(url, os.path.join(ROOT, 'public' + rel), 1600 if slot == 'card' else 1280)
            c = credit_of(meta, nid, url); c.update(machine=m['name'], slot=('Cosmic Card' if not ev else f"Timeline: {ev['title']}"), local=rel, size=f'{w}x{h}')
            credits.append(c)
            short = f"{c['creator']} · images.nasa.gov"
            if ev: ev.update(image=rel, caption=meta.get('title', ev['title']), credit=short)
            else: m['images'] = [{'src': rel, 'caption': meta.get('title', m['name']), 'credit': short}]
    if DRY: print(f'\n{len(used)} photos picked, {len(missing)} slots without a photo'); return

    json.dump(data, open(DATA, 'w', encoding='utf-8'), indent=2, ensure_ascii=False)
    json.dump(credits, open(os.path.join(ROOT, 'public/data/credits.json'), 'w', encoding='utf-8'), indent=2, ensure_ascii=False)
    lines = ['# Image credits', '',
             'All photos come from one source: the **NASA Image and Video Library** (https://images.nasa.gov).',
             'NASA media is generally not subject to copyright in the United States and may be used for educational purposes.',
             'NASA should be credited, and NASA logos and insignia are not used to imply endorsement.', '',
             '| # | Machine | Used for | Title | Creator / credit | Date | Source page |', '|---|---|---|---|---|---|---|']
    for i, c in enumerate(credits, 1):
        flag = ' ⚠️ check page' if c['check'] else ''
        lines.append(f"| {i} | {c['machine']} | {c['slot']} | {c['title'].replace('|', '/')} | {c['creator']}{flag} | {c['date']} | [{c['nasa_id']}]({c['source']}) |")
    if missing: lines += ['', '## Slots still using a placeholder', ''] + [f'- {x}' for x in missing]
    open(os.path.join(ROOT, 'CREDITS.md'), 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
    print(f'\nSaved {len(credits)} photos, {len(missing)} placeholders left. Wrote CREDITS.md')

if __name__ == '__main__':
    try:
        main()
    except requests.HTTPError as e:
        if e.response is not None and e.response.status_code == 403 and 'egress' in e.response.text:
            sys.exit('Blocked: this machine is not allowed to reach images-api.nasa.gov / images-assets.nasa.gov.')
        raise
