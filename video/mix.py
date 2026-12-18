"""Run from video/ with uv run --with numpy python mix.py [--voiceover]."""
import argparse
import subprocess as sp
from pathlib import Path

import numpy as np

parser = argparse.ArgumentParser()
parser.add_argument('--voiceover', action='store_true')
voiceover = parser.parse_args().voiceover
rate = 48000
frames = rate * 45
time = np.arange(frames) / rate


def read(name):
    samples = sp.check_output([
        'ffmpeg', '-loglevel', 'error', '-i', f'out/{name}.mp3',
        '-ar', str(rate), '-ac', '2', '-f', 'f32le', '-'
    ])
    return np.frombuffer(samples, np.float32).reshape(-1, 2)


def place(bus, sound, start, fade=.005):
    i = round(rate * start)
    x = sound[:frames-i].copy()
    ramp = np.linspace(0, 1, round(rate * fade))[:, None]
    x[:len(ramp)] *= ramp
    x[-len(ramp):] *= ramp[::-1]
    bus[i:i+len(x)] += x


fx = np.zeros((frames, 2), np.float32)
music = np.zeros_like(fx)

song = read('music-0')
# Repeat one 150 BPM bar under the feature montage for a downbeat on the logo.
place(music, song[:round(33.6*rate)], 0)
place(music, song[32*rate:], 33.6)
envelope = np.interp(time,
    [0, 3.8, 4, 6.24, 6.5, 11.85, 12.12, 28.9, 29.6, 31.0, 31.6, 40, 41, 44.6, 45],
    [12, 12, -60, -60, 14, 14, -6, -6, -70, -70, -6, -6, -3, 3, -70])
if voiceover:
    envelope = np.interp(time,
        [0, 3.8, 4, 6.24, 6.5, 11.85, 12.12, 23, 23.4, 25.3, 25.6,
         28.9, 29.6, 31.0, 31.6, 33.1, 33.6, 38.8, 39.12, 40, 40.2, 44.6, 45],
        [4, 4, -60, -60, 6, 6, -17, -17, -11, -11, -17,
         -17, -70, -70, -18, -14, -16, -16, -10, -10, -13, -5, -70])
music *= (10 ** (envelope / 20))[:, None]


def cue(name, times, peak, offset=0):
    sound = read(name)
    sound = sound * (peak / np.max(np.abs(sound)))
    for hit in times:
        place(fx, sound, hit-offset, .001)


cue('click-1', [0, .8, 1.6, 2.4, 2.8, 3.2, 3.4, 3.6, 3.8, 18.62, 26.4, 27.2], .24)
cue('click-0', [14.22 + i*.39 for i in range(5)], .13, .045)
cue('swish-0', [4, 6.4, 9.96, 11.2, 19.2, 25, 27.84, 33.6, 35.2, 36.8, 38.4], .16, .22)
cue('swish-3', [40], .25, .36)
cue('mail-3', [30.4], .19)

Path('public').mkdir(exist_ok=True)
if voiceover:
    speech = read('speech-1')
    voice = np.zeros_like(fx)
    # Source pause boundaries and corresponding scene starts, in seconds.
    for a, b, start in [
        (0, 18.66, .025), (18.66, 22.76, 19.1), (22.76, 24.52, 25.43),
        (24.52, 25.78, 27.74), (25.78, 27.91, 30.78), (27.91, 29.19, 33.45),
        (29.19, 30.19, 35.12), (30.19, 32.57, 36.58), (32.57, 36.88, 40.02)
    ]:
        place(voice, speech[round(a*rate):round(b*rate)], start)
    mix = voice * 1.95 + fx + music
    audio, video = 'out/voiceover.wav', 'out/reklama55-voiceover.mp4'
else:
    mix = fx * 1.45 + music
    audio, video = 'public/beat.wav', 'out/reklama55.mp4'
sp.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', str(rate),
        '-ac', '2', '-i', '-', '-af', 'volume=3.7dB,alimiter=limit=0.78:level=false:latency=true',
        '-c:a', 'pcm_s24le', audio], input=mix.astype('f4').tobytes(), check=True)
sp.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', 'out/picture.mp4', '-i', audio,
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart',
        video], check=True)
