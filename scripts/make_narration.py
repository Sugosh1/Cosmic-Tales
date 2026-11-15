"""Record the timeline narration with the Kokoro-82M voice model (https://github.com/hexgrad/kokoro).

    bash scripts/get_kokoro.sh          # once: fetch model, voices and tools into .kokoro/
    npm run narration                   # record any new/changed lines -> public/audio/narration/

Every line comes from scripts/narration_texts.mjs (the same builder the site uses), so the audio can
only say what the data says. Each unique line becomes one small MP3; manifest.json maps line -> file.
The site plays these files and falls back to the browser's own voice for any line not recorded.
Options: --voice af_heart  --speed 0.92  --force (re-record everything)
"""
import argparse, hashlib, json, os, re, subprocess, sys, time
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KOKORO = os.environ.get('KOKORO_DIR', os.path.join(ROOT, '.kokoro'))
OUT = os.path.join(ROOT, 'public/audio/narration')
NORMALIZER = 2  # bump when speech_text() changes, so lines are re-recorded

ap = argparse.ArgumentParser()
ap.add_argument('--voice', default='af_heart')   # Kokoro's highest-rated English voice
ap.add_argument('--speed', type=float, default=0.92)
ap.add_argument('--bitrate', type=int, default=56)
ap.add_argument('--force', action='store_true')
args = ap.parse_args()

def speech_text(t):
    """Kokoro-only pronunciation tweaks (the on-screen text is unchanged). Years: 1969 -> 19 69."""
    def year(m):
        y = int(m.group(0))
        if 2000 <= y <= 2009: return m.group(0)            # "two thousand nine"
        hi, lo = divmod(y, 100)
        return f'{hi} hundred' if lo == 0 else f'{hi} oh {lo}' if lo < 10 else f'{hi} {lo}'
    return re.sub(r'(?<![\d,.])(1[1-9]\d\d|20[1-9]\d)(?!\d|[,.]\d)', year, t)

def key(text):
    return hashlib.sha1(f'{NORMALIZER}|{args.voice}|{args.speed}|{text}'.encode()).hexdigest()[:16]

def main():
    from kokoro_onnx import Kokoro
    import lameenc
    texts = json.loads(subprocess.run(['node', os.path.join(ROOT, 'scripts/narration_texts.mjs')], capture_output=True, text=True, check=True).stdout)
    os.makedirs(OUT, exist_ok=True)
    man_path = os.path.join(OUT, 'manifest.json')
    old = json.load(open(man_path)) if os.path.exists(man_path) and not args.force else {'lines': {}}
    tts = Kokoro(os.path.join(KOKORO, 'model_fp32.onnx'), os.path.join(KOKORO, 'voices.npz'))
    lang = 'en-gb' if args.voice[0] == 'b' else 'en-us'
    lines, made, t0 = {}, 0, time.time()
    for n, text in enumerate(texts, 1):
        k = key(text); f = f'{k}.mp3'; prev = old['lines'].get(text)
        if prev and prev['src'].endswith(f) and os.path.exists(os.path.join(OUT, f)):
            lines[text] = prev; continue
        audio, sr = tts.create(speech_text(text), voice=args.voice, speed=args.speed, lang=lang)
        pcm = (np.clip(audio, -1, 1) * 32767).astype(np.int16)
        enc = lameenc.Encoder(); enc.set_bit_rate(args.bitrate); enc.set_in_sample_rate(sr); enc.set_channels(1); enc.set_quality(2)
        open(os.path.join(OUT, f), 'wb').write(enc.encode(pcm.tobytes()) + enc.flush())
        lines[text] = {'src': f'/audio/narration/{f}', 'dur': round(len(audio) / sr, 2)}
        made += 1
        print(f'  [{n}/{len(texts)}] {lines[text]["dur"]:5.1f}s  {text[:70]}', flush=True)
    # remove recordings no longer used
    keep = {os.path.basename(v['src']) for v in lines.values()}
    for f in os.listdir(OUT):
        if f.endswith('.mp3') and f not in keep: os.remove(os.path.join(OUT, f))
    json.dump({'engine': 'Kokoro-82M (hexgrad/kokoro, Apache-2.0)', 'voice': args.voice, 'speed': args.speed,
               'generated': time.strftime('%Y-%m-%d'), 'lines': lines}, open(man_path, 'w'), indent=1, ensure_ascii=False)
    total = sum(v['dur'] for v in lines.values()); size = sum(os.path.getsize(os.path.join(OUT, os.path.basename(v['src']))) for v in lines.values())
    print(f'\n{len(lines)} lines ({made} new) · {total/60:.1f} min of audio · {size/1e6:.1f} MB · {time.time()-t0:.0f}s')

if __name__ == '__main__':
    main()
