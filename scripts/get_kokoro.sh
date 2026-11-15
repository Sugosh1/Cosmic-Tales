#!/usr/bin/env bash
# Fetches the Kokoro-82M voice model + tools into .kokoro/ (not deployed, ~450 MB).
# Model: Kokoro-82M (hexgrad, Apache-2.0), onnx-community fp32 export.
#   Weights: npm packages kokoro-fp32{a,b,c}-shards (byte-split copy of onnx/model.onnx).
#   Voices:  npm package kokoro-js (official JS release; voices/*.bin).
#   Runtime: PyPI kokoro-onnx (onnxruntime + espeak-ng phonemes).
set -euo pipefail
cd "$(dirname "$0")/.." && mkdir -p .kokoro && cd .kokoro
for p in kokoro-js@1.2.1 kokoro-fp32a-shards@1.0.0 kokoro-fp32b-shards@1.0.0 kokoro-fp32c-shards@1.0.0; do
  [ -f "$(echo $p | tr @ -).tgz" ] || npm pack "$p" --silent >/dev/null
done
rm -rf pkg && mkdir pkg
for t in *.tgz; do mkdir -p "pkg/${t%.tgz}" && tar xzf "$t" -C "pkg/${t%.tgz}"; done
ls pkg/kokoro-fp32*/package/kokoro-fp32.part*.bin | awk -F'part' '{print $2" "$0}' | sort -n | cut -d' ' -f2 | xargs cat > model_fp32.onnx
echo "8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb  model_fp32.onnx" | sha256sum -c -
[ -d venv ] || python3 -m venv venv
venv/bin/pip install -q kokoro-onnx==0.6.1 lameenc numpy
venv/bin/python - <<'PY'
import glob, os, numpy as np
vs = {os.path.basename(f)[:-4]: np.fromfile(f, dtype=np.float32).reshape(510, 1, 256) for f in glob.glob('pkg/kokoro-js-1.2.1/package/voices/*.bin')}
np.savez('voices.npz', **vs); print(len(vs), 'voices packed')
PY
echo "Kokoro ready in .kokoro/ - now run: npm run narration"
