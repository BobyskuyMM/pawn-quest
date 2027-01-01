"""Records every fixed text of the game: audio/*.mp3 and js/voices.js. Setup and use: README.md, "Озвучення".

    python -I tools/voice/generate.py --style filatov.pt

Only new and changed texts are recorded; files that no text uses any more are deleted.
"""
import argparse
import hashlib
import json
import pathlib
import subprocess
import sys
from unicodedata import normalize

ROOT = pathlib.Path(__file__).resolve().parents[2]
AUDIO = ROOT / 'audio'
MODEL = 'patriotyk/styletts2_ukrainian_single'
REVISION = '2646553e1f9a8c832480e3ad5ccb6839245af584'
STYLE_SHA256 = 'f181646626df52fdcf749e93a311686ffb2eaeae8112be0005a8d6efa7dc5cc9'  # filatov.pt
RATE = 24000
FRAME = 600  # samples per unit of duration the model predicts
SPEED = 0.95
# ipa_uk understands only this stress mark. The default of ukrainian_word_stress is another one (U+00B4): it passes
# through as a symbol the model was never trained on, and every vowel then sounds unstressed.
STRESS = '\u0301'


def phonemes(text):
    from ipa_uk import ipa
    # The typographic apostrophe would make the consonant before it soft.
    return ipa(normalize('NFKC', text.replace('+', STRESS).replace('’', "'"))).strip()


class Voice:
    def __init__(self, style):
        digest = hashlib.sha256(pathlib.Path(style).read_bytes()).hexdigest()
        if digest != STYLE_SHA256:
            sys.exit(f'{style} is not the expected filatov.pt: SHA-256 {digest}, expected {STYLE_SHA256}')
        import torch
        from huggingface_hub import hf_hub_download
        from styletts2_inference.models import StyleTTS2
        self.torch = torch
        config, weights = (hf_hub_download(MODEL, f, revision=REVISION) for f in ('config.yml', 'pytorch_model.bin'))
        self.model = StyleTTS2(config_path=config, weights_path=weights, device='cpu')
        self.style = torch.load(style, map_location='cpu', weights_only=True)
        self.model.predictor.duration_proj.register_forward_hook(self.keep)
        # Symbols that never occurred in training still have their tiny initial vectors.
        size = self.model.plbert.embeddings.word_embeddings.weight.detach().norm(dim=1)
        self.known = {c for c, i in self.model.tokenizer.vocab_dict.items() if size[i] > 0.4}

    def keep(self, module, args, out):
        frames = (self.torch.sigmoid(out).sum(-1) / SPEED).squeeze().round().clamp(min=1)
        frames[-1] = frames[-1].clamp(max=6)
        self.frames = frames

    def say(self, item):
        """The sound of item['say'], cut out of the whole phrase when it has neighbours."""
        import numpy as np
        # Parts follow each other after a pause: a colon always makes the model
        # leave one (a comma does not), and that is where the phrase is cut.
        pause = lambda s: s if not s or s[-1] in '.:!?' else s.rstrip(',') + ':'
        pre, own, post = (phonemes(s) for s in (pause(item['before']), pause(item['say']) if item['after'] else item['say'], item['after']))
        line = ' '.join(p for p in (pre, own, post) if p)
        strange = set(line) - self.known
        if strange:
            sys.exit(f'The model does not know {strange} in: {line}')
        wave = self.model(self.model.tokenizer.encode(line), speed=SPEED, s_prev=self.style).cpu().numpy()
        ends = self.frames.cumsum(0).int() * FRAME  # ends[i]: where symbol i ends; symbol 0 is the padding
        assert abs(len(wave) - int(ends[-1])) <= FRAME, (len(wave), int(ends[-1]))

        def quietest(space):  # the sample to cut at; the silence comes early, within the last sound before the colon
            a, b = int(ends[space - 3]), int(ends[space])
            level = np.convolve(np.abs(wave[a:b]), np.ones(RATE // 50), 'valid')
            return a + int(level.argmin()) + RATE // 100
        wave = wave[quietest(len(pre) + 1) if pre else 0:quietest(len(line) - len(post)) if post else len(wave)]
        loud = np.flatnonzero(np.abs(wave) > 0.01)
        if not len(loud):
            sys.exit(f'Silence instead of: {item["text"]}')
        wave = wave[max(0, loud[0] - RATE // 25):loud[-1] + RATE // 12].copy()
        fade = np.linspace(0, 1, RATE // 200)
        wave[:len(fade)] *= fade
        wave[-len(fade):] *= fade[::-1]
        if not post:  # a pause before whatever is said next
            wave = np.concatenate([wave, np.zeros(RATE // 4, wave.dtype)])
        return wave


def write_mp3(wave, path):
    part = path.with_suffix('.part')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-',
                    '-af', 'alimiter=limit=0.9:level=false', '-c:a', 'libmp3lame', '-b:a', '32k', '-map_metadata', '-1', '-f', 'mp3', str(part)],
                   input=wave.astype('<f4').tobytes(), check=True)
    part.replace(path)


def main():
    args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args.add_argument('--style', required=True, help='the voice, filatov.pt')
    args = args.parse_args()
    listed = subprocess.run(['node', str(ROOT / 'tools/voice/texts.js')], capture_output=True, text=True)
    if listed.returncode:
        sys.exit(listed.stderr)
    items = json.loads(listed.stdout)
    AUDIO.mkdir(exist_ok=True)
    todo = [i for i in items if not (AUDIO / i['file']).exists()]
    print(f'{len(items)} texts, {len(todo)} to record', flush=True)
    voice = Voice(args.style) if todo else None
    for n, item in enumerate(todo, 1):
        write_mp3(voice.say(item), AUDIO / item['file'])
        if n % 50 == 0:
            print(n, flush=True)
    files = {i['text']: i['file'] for i in items}
    for old in AUDIO.iterdir():
        if old.is_file() and old.suffix in ('.mp3', '.part') and old.name not in files.values():
            old.unlink()
    lines = ''.join(f'  {json.dumps(t, ensure_ascii=False)}: "{f}",\n' for t, f in files.items())
    (ROOT / 'js/voices.js').write_text(
        '// Made by tools/voice/generate.py, do not edit: text -> recording in audio/.\n'
        '(function (root, factory) {\n'
        "  if (typeof module === 'object' && module.exports) module.exports = factory();\n"
        '  else root.ChessVoices = factory();\n'
        "})(typeof self !== 'undefined' ? self : this, function () {\n  'use strict';\n  return {\n"
        + lines.replace('  "', '    "') + '  };\n});\n', encoding='utf-8')
    print(f'{sum(f.stat().st_size for f in AUDIO.iterdir()) / 1e6:.1f} MB in {len(list(AUDIO.iterdir()))} files')


if __name__ == '__main__':
    main()
