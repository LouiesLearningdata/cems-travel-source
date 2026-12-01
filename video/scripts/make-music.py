"""Procedural ambient track for the Swiss video (original, royalty-free). Writes video/remotion/public/music.wav."""
import wave, numpy as np

SR, DUR = 44100, 156.0
t = np.arange(int(SR * DUR)) / SR
out = np.zeros((len(t), 2))

def hz(m): return 440.0 * 2 ** ((m - 69) / 12)
# D major-ish progression, 4 s per chord: Dmaj9 – Bm7 – Gmaj7 – A6sus
chords = [[50, 57, 61, 64, 66], [47, 54, 57, 62, 66], [43, 50, 54, 59, 62], [45, 52, 57, 59, 64]]
CH = 4.0

def env(n, a, r):
    e = np.ones(n); a, r = int(a * SR), int(r * SR)
    e[:a] = np.linspace(0, 1, a); e[-r:] *= np.linspace(1, 0, r); return e

# Pads
for k in range(int(DUR / CH)):
    s, n = int(k * CH * SR), int((CH + 1.5) * SR)
    n = min(n, len(t) - s); tt = np.arange(n) / SR
    pad = np.zeros(n)
    for m in chords[k % 4]:
        f = hz(m)
        for det in (-0.12, 0.12):
            pad += np.sin(2 * np.pi * (f + det) * tt) * 0.5 + 0.12 * np.sin(2 * np.pi * 2 * (f + det) * tt)
    pad *= env(n, 1.4, 1.6) * 0.022
    out[s:s + n, 0] += pad; out[s:s + n, 1] += pad

# Plucked arpeggio from 6 s, eighth notes at 90 bpm
step = 60 / 90 / 2
pattern = [0, 2, 4, 3, 1, 3, 4, 2]
i = 0; time = 6.0
while time < DUR - 4:
    k = int(time / CH) % 4
    notes = [m + 12 for m in chords[k]]
    m = notes[pattern[i % 8] % len(notes)]
    f = hz(m); n = int(1.6 * SR); s = int(time * SR); n = min(n, len(t) - s); tt = np.arange(n) / SR
    tone = (np.sin(2 * np.pi * f * tt) + 0.35 * np.sin(2 * np.pi * 2 * f * tt) + 0.1 * np.sin(2 * np.pi * 3 * f * tt)) * np.exp(-tt * 3.2)
    tone[: int(0.004 * SR)] *= np.linspace(0, 1, int(0.004 * SR))
    vel = 0.05 * (0.8 + 0.2 * np.sin(i * 1.7))
    pan = 0.5 + 0.3 * np.sin(i * 0.9)
    out[s:s + n, 0] += tone * vel * (1 - pan); out[s:s + n, 1] += tone * vel * pan
    i += 1; time += step

# Soft low pulse on each chord change from 22 s (gives the middle some momentum)
for k in range(int(22 / CH), int((DUR - 6) / CH)):
    s = int(k * CH * SR); n = int(2.5 * SR); tt = np.arange(n) / SR
    f = hz(chords[k % 4][0] - 12)
    b = np.sin(2 * np.pi * f * tt) * np.exp(-tt * 1.6) * 0.06
    out[s:s + n, 0] += b; out[s:s + n, 1] += b

# Simple stereo feedback delay as room
for d, g in ((0.31, 0.32), (0.47, 0.22), (0.73, 0.14)):
    n = int(d * SR); out[n:, 0] += out[:-n, 1] * g; out[n:, 1] += out[:-n, 0] * g

fade = np.ones(len(t)); fi, fo = int(2.5 * SR), int(5 * SR)
fade[:fi] = np.linspace(0, 1, fi); fade[-fo:] = np.linspace(1, 0, fo)
out *= fade[:, None]
out /= np.max(np.abs(out)) / 0.8
pcm = (out * 32767).astype(np.int16)
with wave.open('video/remotion/public/music.wav', 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
print('music.wav', DUR, 's')
