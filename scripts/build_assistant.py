"""Build the Cosmic Tales assistant's knowledge base from the user's Data.zip documents ONLY.

    python3 scripts/build_assistant.py            # data-raw/assistant/* -> public/data/assistant-index.json

Every passage in the index is text copied from one of these files (cleaned of page furniture and
line wraps; "label / value" lines are joined as "label: value"). Nothing else goes in, so the
assistant can only ever answer from these documents.
"""
import glob, html, json, os, re
import fitz  # PyMuPDF

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'data-raw/assistant')

# Section headings that appear on their own line (so they are not mistaken for "label: value" pairs).
HEADINGS = {
    'what was viking 1?', 'results', 'key dates', 'scientific instruments', 'orbiters', 'landers', 'aeroshells',
    'overview', "'planets are everywhere'", 'mission overview', 'key facts', 'mission results', 'airbag landing',
    'the sojourner rover', 'landing site: ares vallis', 'mars pathfinder science instruments', 'instrument', 'purpose',
    'mars pathfinder science highlights', 'what was surveyor 3?', 'mission at a glance', 'in depth: the mission',
    'description', 'mission profile', 'lunar module spacecraft and subsystems', 'alternate names', 'facts in brief',
    'personnel', 'funding agency', 'funding agencies', 'disciplines', 'what was near shoemaker?', 'what was near?', 'in depth',
}
SUBLISTS = {'orbiters', 'landers', 'aeroshells'}
# sections whose lines are a plain list (joined into one passage)
LISTS = {'alternate names': 'Alternate names', 'disciplines': 'Disciplines', 'funding agency': 'Funding agency', 'funding agencies': 'Funding agencies'}
# Page furniture / notes about how a PDF was prepared - not facts about the missions.
DROP = re.compile(r'^(page \d+|.*• nasa science$|.*• nasa lunar exploration$|source note|key source|source$|mission information adapted from|prepared from|repeated sojourner rover text|siddiqi, asif|nasa history program office|beyond earth:|this pdf summarizes|the supplied source notes)', re.I)
# words ending in "." that do not end a sentence
ABBR = re.compile(r'(?:\b[A-Z]|\bJr|\bSr|\bMr|\bMrs|\bDr|\bSt|\bNo|\bvs|\bFla|\bCalif|\bJan|\bFeb|\bMar|\bApr|\bAug|\bSept?|\bOct|\bNov|\bDec|\ba\.m|\bp\.m|\bU\.S|\be\.g|\bi\.e|\bapprox|\bca)\.$')
# sentences about how a PDF was prepared, not about the missions
META = re.compile(r'(supplied source notes|this pdf summarizes|- NASA Science$|adapted from the text supplied|supplied in the user)', re.I)
MONTH = re.compile(r'^(Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec)[a-z]*\.? \d', re.I)

def split_sentences(text):
    out, start = [], 0
    for m in re.finditer(r'[.!?]["”)]?\s+(?=["“(]?[A-Z0-9•])', text):
        head = text[start:m.start() + 1]
        if ABBR.search(head): continue
        out.append(text[start:m.end()].strip()); start = m.end()
    out.append(text[start:].strip())
    return [s for s in out if s]

def pdf_lines(path):
    return [l.strip() for p in fitz.open(path) for l in p.get_text().splitlines() if l.strip()]

def xml_lines(path):
    raw = open(path, encoding='utf-8', errors='ignore').read()
    body = raw[raw.find('<body'):]
    for tag in ('script', 'style'): body = re.sub(rf'<{tag}[\s\S]*?</{tag}>', ' ', body, flags=re.I)
    t = re.sub(r'<br\s*/?>', '\n', body); t = re.sub(r'</(p|li|h\d|div|tr)>', '\n', t)
    t = html.unescape(re.sub(r'<[^>]+>', ' ', t))
    lines = [re.sub(r'\s+', ' ', l).strip() for l in t.splitlines()]
    lines = [l for l in lines if l]
    # keep the spacecraft record itself: from its title down to the end of "Personnel"
    start = next(i for i, l in enumerate(lines) if l.startswith('NSSDCA/COSPAR ID')) - 1
    end = next(i for i, l in enumerate(lines) if l.startswith('Selected References'))
    out = lines[start:end]
    # personnel table rows read as "Mr. Name Role Affiliation"; drop the header row
    return [l for l in out if l != 'Name Role Original Affiliation E-mail' and not l.startswith('Questions and comments') and l not in ('Coordinated Request and User Support Office',) and not re.match(r'^(Launch/Orbital|Telecommunications|Experiments on|Data collections from) ', l) and l != 'Additional Information']

def is_sentence_end(l): return bool(re.search(r'[.!?]["”]?$', l)) and not ABBR.search(l)

def passages(lines, title):
    """Merge wrapped lines into paragraphs, pair label/value lines, split paragraphs into sentences."""
    out, section, i, para = [], title, 0, []
    def flush():
        nonlocal para
        if para:
            text = ' '.join(para)
            for s in split_sentences(text):
                s = s.strip(' •')
                if len(s) > 2 and not META.search(s): out.append({'section': section, 'text': s})
            para = []
    while i < len(lines):
        l = lines[i]
        if DROP.match(l): i += 1; continue
        low = l.lower()
        if low in LISTS:
            flush(); j, items = i + 1, []
            while j < len(lines) and lines[j].lower() not in HEADINGS and lines[j].lower() not in LISTS: items.append(lines[j].rstrip(':')); j += 1
            if items: out.append({'section': l, 'text': f'{LISTS[low]}: ' + ', '.join(items)})
            i = j; continue
        if low in HEADINGS or (l.isupper() and len(l) < 40 and ' ' in l):
            flush()
            # sub-lists of an instruments section keep the parent name ("Scientific Instruments - Landers")
            parent = section.split(' - ')[0]
            section = f'{parent} - {l}' if low in SUBLISTS and parent.lower() == 'scientific instruments' else (l.title() if l.isupper() else l)
            i += 1; continue
        # NSSDCA "Label: value" on one line, or "Label:" with the value on the next line
        if re.match(r'^[A-Z][\w /()-]{1,60}:$', l) and i + 1 < len(lines):
            flush()
            if len(lines[i + 1]) <= 60: out.append({'section': section, 'text': f'{l} {lines[i + 1]}'}); i += 2
            else: section = l.rstrip(':'); i += 1          # a sub-heading over a paragraph
            continue
        # lines that already read "Label: value", and personnel rows, stand on their own
        if (re.match(r'^[A-Z][\w /()-]{1,30}: \S', l) and len(l) <= 80) or section == 'Personnel':
            flush(); out.append({'section': section, 'text': l}); i += 1; continue
        # numbered list item ("1. Imaging System ...") -> its own passage
        if re.match(r'^\d+\.\s+\S', l) and len(l) < 90:
            flush(); out.append({'section': section, 'text': re.sub(r'^\d+\.\s+', '', l)}); i += 1; continue
        # a label that wraps onto a second line ("Mission Design and" / "Management")
        if len(l) <= 48 and re.search(r'(\band|\bof|&|/)$', l) and i + 1 < len(lines) and len(lines[i + 1]) <= 30:
            lines[i + 1] = l + ' ' + lines[i + 1]; i += 1; continue
        nxt = lines[i + 1] if i + 1 < len(lines) else ''
        short = len(l) <= 48 and not is_sentence_end(l)
        if short and para and is_sentence_end(para[-1]): flush()
        if short and not para and nxt and not DROP.match(nxt) and nxt.lower() not in HEADINGS and not (len(nxt) <= 48 and not is_sentence_end(nxt) and lines[i + 2:i + 3] and len(lines[i + 2]) > 48):
            # label line followed by its value (value may wrap over a few lines)
            val, j = [nxt], i + 2
            while j < len(lines) and len(lines[j - 1]) > 60 and not is_sentence_end(lines[j - 1]) and lines[j].lower() not in HEADINGS \
                    and not MONTH.match(lines[j]) and (len(lines[j]) > 25 or lines[j][:1].islower()):
                val.append(lines[j]); j += 1
            value = ' '.join(val)
            if len(value) > 160 and split_sentences(value)[1:]:
                # a sub-heading over a paragraph, not a label/value pair
                section = l; para = [value]; flush(); i = j; continue
            out.append({'section': section, 'text': f'{l}: {value}'})
            i = j; continue
        para.append(l)
        if is_sentence_end(l) and len(l) < 60: flush()   # short last line of a paragraph
        i += 1
    flush()
    return out

DOCS = [
    # file, machine shown to the user, source label shown under answers
    ('display.xml', 'Apollo 11 Lunar Module "Eagle"', 'NSSDCA spacecraft page: Apollo 11 Lunar Module / EASEP'),
    ('display (1).xml', 'Apollo 12 Lunar Module "Intrepid"', 'NSSDCA spacecraft page: Apollo 12 Lunar Module / ALSEP'),
    ('display (2).xml', 'Apollo 15 Lunar Module "Falcon"', 'NSSDCA spacecraft page: Apollo 15 Lunar Module / ALSEP'),
    ('Surveyor_3_NASA_Science.pdf', 'Surveyor 3', 'NASA Science: Surveyor 3'),
    ('Mars_Pathfinder_NASA_Science.pdf', 'Mars Pathfinder & Sojourner', 'NASA Science: Mars Pathfinder'),
    ('Viking_1_NASA_Science.pdf', 'Viking 1', 'NASA Science: Viking 1'),
    ('Kepler_K2_NASA_Science.pdf', 'Kepler / K2', 'NASA Science: Kepler / K2'),
    ('NEAR_Shoemaker_NASA_Science.pdf', 'NEAR Shoemaker', 'NASA Science: NEAR Shoemaker'),
]

def main():
    docs, items = [], []
    for k, (f, name, source) in enumerate(DOCS):
        path = os.path.join(SRC, f)
        lines = xml_lines(path) if f.endswith('.xml') else pdf_lines(path)
        ps = passages(lines, name)
        docs.append({'id': k, 'file': f, 'name': name, 'source': source})
        for n, p in enumerate(ps): items.append({'d': k, 'n': n, 's': p['section'], 't': p['text']})
        print(f'{f:36s} {len(ps):4d} passages')
    json.dump({'_comment': 'Built by scripts/build_assistant.py from the user-supplied Data.zip only.', 'docs': docs, 'passages': items},
              open(os.path.join(ROOT, 'public/data/assistant-index.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    print(len(items), 'passages,', os.path.getsize(os.path.join(ROOT, 'public/data/assistant-index.json')) // 1024, 'KB')

if __name__ == '__main__':
    main()
