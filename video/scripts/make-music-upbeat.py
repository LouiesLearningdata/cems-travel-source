"""Upbeat procedural track for the Swiss video (original, royalty-free): 122 bpm, four-on-the-floor kick,
claps on 2 and 4, 16th hats, driving bass, off-beat chord stabs with sidechain pump, 16th pluck arpeggio.
Writes video/remotion/public/music.wav."""
import wave, numpy as np

import sys
SR, BPM = 44100, 122
DUR = float(sys.argv[1]) if len(sys.argv) > 1 else 116.0
OUT = sys.argv[2] if len(sys.argv) > 2 else "video/remotion/public/music.wav"
INTRO = int(sys.argv[3]) if len(sys.argv) > 3 else 4
N = int(SR * DUR)
beat = 60 / BPM; bar = 4 * beat; s16 = beat / 4
out = np.zeros((N, 2))
rng = np.random.default_rng(7)

def hz(m): return 440.0 * 2 ** ((m - 69) / 12)
def add(sig, t0, gain=1.0, pan=0.5):
    i = int(t0 * SR)
    if i >= N: return
    n = min(len(sig), N - i)
    out[i:i + n, 0] += sig[:n] * gain * (1 - pan) * 2 ** 0.5
    out[i:i + n, 1] += sig[:n] * gain * pan * 2 ** 0.5

def kick():
    t = np.arange(int(0.32 * SR)) / SR
    f = 45 + 110 * np.exp(-t * 28)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * np.exp(-t * 9) + 0.25 * np.sin(ph * 2) * np.exp(-t * 30)
def clap():
    t = np.arange(int(0.22 * SR)) / SR
    nz = rng.standard_normal(len(t)); nz = np.diff(nz, prepend=0)
    env = np.exp(-t * 18) * (1 + 0.6 * (np.sin(2 * np.pi * 90 * t) > 0) * (t < 0.03))
    return nz * env * 0.5 + 0.25 * np.sin(2 * np.pi * 190 * t) * np.exp(-t * 25)
def hat(open_=False):
    t = np.arange(int((0.18 if open_ else 0.05) * SR)) / SR
    nz = rng.standard_normal(len(t)); nz = np.diff(np.diff(nz, prepend=0), prepend=0)
    return nz * np.exp(-t * (14 if open_ else 70)) * 0.25
def saw(f, dur, bright=6):
    t = np.arange(int(dur * SR)) / SR
    return sum(np.sin(2 * np.pi * f * k * t) / k for k in range(1, bright + 1)), t

# A – E – F#m – D (uplifting pop loop), one bar each
roots = [45, 40, 42, 38]
chords = [[57, 61, 64, 69], [56, 59, 64, 68], [57, 61, 66, 69], [57, 62, 66, 69]]
arp = [[69, 73, 76, 81], [68, 71, 76, 80], [69, 73, 78, 81], [69, 74, 78, 81]]

kick_s, clap_s, hat_c, hat_o = kick(), clap(), hat(), hat(True)
nbars = int(DUR / bar) + 1
kick_times = []
for b in range(nbars):
    t0 = b * bar; ci = b % 4
    intro = b < INTRO            # hats + arp only
    build = INTRO <= b < INTRO + (4 if INTRO > 1 else 1)       # add kick + bass
    outro = t0 > DUR - (6 if DUR > 60 else 3)
    for q in range(4):
        tq = t0 + q * beat
        if not intro and not outro:
            add(kick_s, tq, 0.9); kick_times.append(tq)
            if q in (1, 3) and not build: add(clap_s, tq, 0.55, 0.45)
        # hats on every 16th, accent off-beats; open hat on the "and" of 4
        for k in range(4):
            if intro and k % 2: continue
            g = 0.5 if k == 2 else 0.28
            add(hat_o if (q == 3 and k == 2 and not intro) else hat_c, tq + k * s16, g, 0.62 if k % 2 else 0.38)
    # bass: driving 8ths with octave pop on the off-beat
    if not intro and not outro:
        for e in range(8):
            m = roots[ci] + (12 if e % 2 else 0)
            sig, t = saw(hz(m), s16 * 1.8, 5)
            add(sig * np.exp(-t * 7) * 0.22, t0 + e * 2 * s16, 1, 0.5)
    # chord stabs on the off-beats (from bar 8)
    if b >= (8 if INTRO > 1 else 2) and not outro:
        for q in range(4):
            tq = t0 + q * beat + beat / 2
            for j, m in enumerate(chords[ci]):
                sig, t = saw(hz(m), 0.22, 4)
                add(sig * np.exp(-t * 14) * 0.05, tq, 1, 0.3 + 0.13 * j)
    # 16th pluck arpeggio throughout
    if not outro or t0 < DUR - 3:
        for k in range(16):
            m = arp[ci][[0, 1, 2, 3, 2, 1, 2, 3][k % 8]] + (12 if (b % 8 >= 4 and k % 4 == 3) else 0)
            t = np.arange(int(0.25 * SR)) / SR
            f = hz(m)
            sig = (np.sin(2 * np.pi * f * t) + 0.4 * np.sin(4 * np.pi * f * t)) * np.exp(-t * 16)
            add(sig * (0.07 if intro else 0.055), t0 + k * s16, 1, 0.5 + 0.25 * np.sin(k))

# Warm pad underneath, ducked by the kick (sidechain pump)
pad = np.zeros(N); tt = np.arange(N) / SR
for b in range(nbars):
    i0, i1 = int(b * bar * SR), min(int((b + 1) * bar * SR), N)
    if i0 >= N: break
    seg = tt[i0:i1]
    for m in chords[b % 4]:
        pad[i0:i1] += np.sin(2 * np.pi * hz(m - 12) * seg) * 0.018
duck = np.ones(N)
for kt in kick_times:
    i = int(kt * SR); n = min(int(0.3 * SR), N - i)
    if n > 0: duck[i:i + n] = np.minimum(duck[i:i + n], 0.25 + 0.75 * np.linspace(0, 1, n) ** 0.6)
pad *= duck
out[:, 0] += pad; out[:, 1] += pad

# Short stereo slap for space, then master
d = int(0.18 * SR); out[d:, 0] += out[:-d, 1] * 0.18; out[d:, 1] += out[:-d, 0] * 0.18
fade = np.ones(N); fi, fo = int(0.3 * SR), int((4 if DUR > 60 else 1.5) * SR)
fade[:fi] = np.linspace(0, 1, fi); fade[-fo:] = np.linspace(1, 0, fo)
out *= fade[:, None]
out = np.tanh(out * 1.6) / np.tanh(1.6)            # gentle saturation / glue
out /= np.max(np.abs(out)) / 0.89
with wave.open(OUT, 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((out * 32767).astype(np.int16).tobytes())
print('music.wav', DUR, 's @', BPM, 'bpm')
