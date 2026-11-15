"""Turn data-raw/SOURCES.md (user-supplied) into public/data/sources.json for the Sources panel.

    python3 scripts/build_sources.py

Only what the file says is used: its heading, intro paragraph, and each numbered entry's
title, file, NASA ID, centre, date, source page and image URL.
"""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
text = open(os.path.join(ROOT, 'data-raw/SOURCES.md'), encoding='utf-8-sig').read().replace('\r', '')
sections, cur, intro = [], None, []
title = re.search(r'^#\s+(.+)$', text, re.M).group(1).strip()
for line in text.splitlines():
    if m := re.match(r'^##\s+(?:\d+\.\s*)?(.+)$', line):
        cur = {'title': m.group(1).strip()}; sections.append(cur); continue
    if cur is None:
        if line.strip() and not line.startswith('#'): intro.append(line.strip())
        continue
    if m := re.match(r'^-\s*File:\s*(.+)$', line): cur['file'] = m.group(1).strip()
    elif m := re.match(r'^-\s*NASA ID:\s*(.+)$', line): cur['nasa_id'] = m.group(1).strip()
    elif m := re.match(r'^-\s*Center:\s*([^|]+)\|\s*Date:\s*(.+)$', line): cur['center'], cur['date'] = m.group(1).strip(), m.group(2).strip()[:10]
    elif m := re.match(r'^-\s*Source page:\s*(\S+)', line): cur['page'] = m.group(1).strip()
    elif m := re.match(r'^-\s*Image URL:\s*(\S+)', line): cur['image'] = m.group(1).strip()
out = {'title': title, 'intro': ' '.join(intro), 'items': sections}
json.dump(out, open(os.path.join(ROOT, 'public/data/sources.json'), 'w'), indent=1, ensure_ascii=False)
print(f'{title}: {len(sections)} sources'); [print(' ', s['nasa_id'], s['title']) for s in sections]
