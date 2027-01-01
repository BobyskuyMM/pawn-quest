"""Records every fixed text of the game: audio/*.mp3 and js/voices.js. Setup and use: README.md, "Озвучення".

    python -I tools/voice/generate.py --style filatov.pt

Only new and changed texts are recorded; files that no text uses any more are deleted.
"""
import argparse
import hashlib
import json
import pathlib
import re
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
VOWELS = 'aɐeɛiɪoɔuʊ'
STOPS = 'tdkpbɡ'
HISSES = 'xʃszʒfɣɦ'
STEP = RATE // 100  # 10 ms
LEAD = 13 * STEP  # the sound comes this much earlier than the durations say
# Words where the model makes the last vowel longer and higher, so that the stress is heard there although it is marked on the
# first one («ходу»). For every sound from the first vowel on: units of duration (None: as it is), pitch from and to, in Hz.
FIRST = {'ˈxɔdʊ': {'ɔ': (6, 130, 165), 'd': (None, 165, 145), 'ʊ': (3, 135, 108)}}


def phonemes(text):
    from ipa_uk import ipa
    # The typographic apostrophe would make the consonant before it soft.
    return ipa(normalize('NFKC', text.replace('+', STRESS).replace('’', "'"))).strip()


def measure(wave):
    """For every 10 ms: loudness, and how often the signal changes its sign (often in a hiss, seldom in a voiced sound)."""
    import numpy as np
    rows = wave[:len(wave) // STEP * STEP].reshape(-1, STEP)
    return np.sqrt((rows ** 2).mean(1)), (np.diff(np.sign(rows), axis=1) != 0).mean(1)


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
        self.melody = self.model.predictor.F0Ntrain
        self.model.predictor.F0Ntrain = self.tune
        # Symbols that never occurred in training still have their tiny initial vectors.
        size = self.model.plbert.embeddings.word_embeddings.weight.detach().norm(dim=1)
        self.known = {c for c, i in self.model.tokenizer.vocab_dict.items() if size[i] > 0.4}

    def keep(self, module, args, out):
        units = {i: n for i, (n, _, _) in self.first().items() if n}
        for a, b in self.breaths:
            units.update({i: self.breath[0] for i in range(a, b)})
        for i, n in units.items():
            row = out[..., i + 1, :]  # symbol 0 is the padding
            share = n * SPEED - self.torch.arange(row.shape[-1])
            row.copy_(self.torch.logit(share.clamp(1e-4, 1 - 1e-4)))
        frames = (self.torch.sigmoid(out).sum(-1) / SPEED).squeeze().round().clamp(min=1)
        frames[-1] = frames[-1].clamp(max=6)
        self.frames = frames
        return out

    def speak(self):
        self.torch.manual_seed(0)  # the same text always sounds the same
        wave = self.model(self.model.tokenizer.encode(self.line), speed=SPEED, s_prev=self.style).cpu().numpy()
        return wave, self.frames.cumsum(0).int() * FRAME  # ends[i]: where symbol i ends; symbol 0 is the padding

    def voiced(self, wave, ends):
        """The places [from, to) in the line where a word begins with х or ф but the voice sounds through it: «гід», «верзь»."""
        level, hiss = measure(wave)
        bad = []
        for m in re.finditer(r'(?<!\S)ˈ?(fʲ?|xʲ)(?=ˈ?[' + VOWELS + '])', self.line):
            a, b = ((int(ends[i]) - LEAD) // STEP for i in m.span(1))
            heard = slice(max(0, a - (12 if m[1][0] == 'f' else 4)), b + 5)  # ф comes even earlier
            if sum((hiss[heard] > 0.12) & (level[heard] > 0.004)) < 4:
                bad.append(m.span(1))
        return bad

    def onset(self, wave, ends, after):
        """The step where the vowel at character `after` of the line becomes loud."""
        level, hiss = measure(wave)
        voiced = (level > 0.018) & (hiss < 0.12)
        i = (int(ends[after]) + int(ends[after + 1])) // 2 // STEP - LEAD // STEP
        while i < len(voiced) - 1 and not voiced[i]:
            i += 1
        while i and voiced[i - 1]:
            i -= 1
        return i

    def borrow(self):
        """80 ms of a clear ф of this voice, for the places where the model leaves it out."""
        import numpy as np
        self.line, self.breaths = phonemes('Прогна+ли ферзя+.'), []
        wave, ends = self.speak()
        end = self.onset(wave, ends, self.line.index('f') + 1) - 1
        sound = wave[(end - 8) * STEP:end * STEP].copy()
        level, hiss = measure(sound)
        if level.max() > 0.02 or (hiss > 0.12).sum() < 7:
            sys.exit('There is no clear ф to borrow')
        fade = np.linspace(0, 1, 2 * STEP)
        sound[:len(fade)] *= fade
        sound[-STEP:] *= np.linspace(1, 0.3, STEP)
        return sound

    def blow(self, wave, ends):
        """After a pause the model leaves ф out or hardly sounds it. Adds the borrowed one in the silence before the vowel."""
        wave = wave.copy()
        for a, b in self.voiced(wave, ends):
            if self.line[a] != 'f':
                continue
            end = self.onset(wave, ends, b) * STEP
            start = end - len(self.breeze)
            if start >= 0 and measure(wave[start:end])[0].max() < 0.01:
                wave[start:end] += self.breeze
        return wave

    def skip_pause(self, wave, ends):
        """Silences what the model makes of the pause before the first ф: all up to the last voiced sound before the vowel."""
        import numpy as np
        level, hiss = measure(wave)
        vowel = next(i for i, c in enumerate(self.line) if c in VOWELS)
        i = (int(ends[vowel]) + int(ends[vowel + 1])) // 2 // STEP - LEAD // STEP
        voiced = (level > 0.012) & (hiss < 0.12)
        while voiced[i]:
            i -= 1
        while not voiced[i] and i:
            i -= 1
        wave = wave.copy()
        wave[:(i + 1) * STEP] = 0
        return wave

    def first(self):
        """The sounds of the line that FIRST changes: {character: (units, pitch from, pitch to)}."""
        return {m.start() + word.index(c): change for word, sounds in FIRST.items()
                for m in re.finditer(rf'(?<!\S){word}(?![^\s.,:!?])', self.line) for c, change in sounds.items()}

    def tune(self, *args):
        pitch, loudness = self.melody(*args)
        ends = [0, *self.frames.cumsum(0).int().tolist()]
        each = pitch.shape[-1] // ends[-1]  # values per unit of duration
        span = lambda a, b: [max(0, int((end - LEAD / FRAME) * each)) for end in (ends[a + 1], ends[b + 1])]
        for first, after in self.breaths:  # no pitch, no voice
            a, b = span(first, after)
            pitch[..., 0 if first == 0 else max(0, a - self.breath[1] * each):b] = 0
        for i, (_, low, high) in self.first().items():
            a, b = span(i, i + 1)
            pitch[..., a:b] = self.torch.linspace(low, high, b - a)
        return pitch, loudness

    def hush(self, wave, line, ends):
        """Removes the short vowel the model likes to add when a word ends in a consonant before a pause: «хід-а»."""
        import numpy as np
        level, hiss = measure(wave)
        voiced = (level > 0.018) & (hiss < 0.12)
        bits = []  # voiced stretches [from, to), in steps; a hole of one step does not count
        for i in np.flatnonzero(voiced):
            if bits and i - bits[-1][1] <= 1:
                bits[-1][1] = i + 1
            else:
                bits.append([i, i + 1])
        bits = [b for b in bits if b[1] - b[0] > 1]
        when = [(int(e) - LEAD) / STEP for e in ends]  # when[i]: where character i of the line begins
        wave = wave.copy()
        for stop in (m.start() for m in re.finditer(r'[.,:!?]', line)):
            last = len(line[:stop].rstrip('ʲː\u0361')) - 1
            if line[last] not in STOPS + HISSES:
                continue
            vowel = max(i for i in range(last) if line[i] in VOWELS)
            middle = (when[vowel] + when[vowel + 1]) / 2
            own = min(bits, key=lambda b: max(b[0] - middle, middle - b[1], 0))
            following = next((i for i in range(stop, len(line)) if line[i] in VOWELS), None)
            limit = when[following] if following else len(level)
            extra = [b for b in bits if b[0] >= own[1] and b[1] <= limit]
            if sum(b[1] - b[0] for b in extra) < 6:
                continue  # an ordinary release of the consonant
            start, end = extra[0][0], extra[-1][1]
            silence = [i for i in range(end, min(end + 12, len(level))) if level[i] < 0.004]
            if following is None:
                end = len(level)
            elif silence:
                end = silence[0]
            elif line[stop:].lstrip('.,:!? ˈ')[0] not in 'ptkfsʃx':
                continue  # not a pause: the voiced sound belongs to the next word
            # A stop needs its release to be heard; after ц, ч and the hissing sounds nothing may follow.
            a = (start + (3 if line[last] in STOPS else 0)) * STEP
            b = len(wave) if following is None else end * STEP
            fade = np.linspace(1, 0, STEP)
            wave[a:a + STEP] *= fade[:len(wave[a:a + STEP])]
            wave[a + STEP:b] = 0
            self.fixed.append(line[max(0, stop - 9):stop + 1])
        return wave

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
        self.line, self.fixed, self.breaths = line, [], []
        wave, ends = self.speak()
        bad = self.voiced(wave, ends)
        if any(line[a] == 'f' for a, b in bad) and not hasattr(self, 'breeze'):
            self.breeze = self.borrow()
            self.line, self.breaths = line, []
            self.speak()  # self.frames again
        if bad:
            self.fixed += [line[a:b + 3] for a, b in bad]
            if line[0] == 'f':  # «верзь»: at the very beginning ф needs a pause before it
                line = self.line = '. ' + line
                pre = pre and '. ' + pre
                bad = [(a + 2, b + 2) for a, b in bad if a]
            self.breaths = bad
            for self.breath in ((2, 0), (2, 4), (1, 4)):  # units for the х or ф, units without pitch before it
                wave, ends = self.speak()
                wave = self.blow(wave, ends)
                if not self.voiced(wave, ends):
                    break
            else:
                print(f'Listen to the х or ф at the start of a word in: {item["text"]}', flush=True)
            if line[0] == '.':
                wave = self.skip_pause(wave, ends)
        wave = self.hush(wave, line, ends)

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
