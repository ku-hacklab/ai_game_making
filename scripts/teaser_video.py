"""Assemble the teaser video from the frames written by src/dev/Teaser.ts.

recordings/teaser/<shot>/NNNNN.jpg (60 fps) are joined in shot order, and the
audio is media/teaser/teaser_audio_preview.mp3 (scripts/teaser_audio.py) plus
the game sound effects each gameplay shot logged while it was recorded
(<shot>_sfx/00000.jpg is that JSON log), the title-card boom, and the timeline.

Run from the repo root:  python3 scripts/teaser_video.py
Output: media/teaser/emberbound_teaser.mp4
"""
import json
import os
import shutil
import subprocess

REC = 'recordings/teaser/'
SFX = 'public/audio/sfx/'
OUT = 'media/teaser/emberbound_teaser.mp4'
SHOTS = [('s01_embers', 0), ('s02_village', 8), ('s03_stone', 16), ('s04_prologue', 24), ('s10_title', 60),
         ('s12_map', 70), ('s13_combat', 78), ('s14_frostfang', 86), ('s15_mantis', 92),
         ('s16_phoenix', 98), ('s17_ignis', 104), ('s18_ending', 114)]
GAMEPLAY = {'s13_combat', 's14_frostfang', 's15_mantis', 's16_phoenix', 's17_ignis'}
EXTRA = [('cleave_collapse.mp3', 63.95, 0), ('ignis_beam.mp3', 64.0, -6)]


def run(args):
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', *args], check=True)


def video():
    seq = REC + 'seq/'
    shutil.rmtree(seq, ignore_errors=True)
    os.makedirs(seq)
    n = 0
    for name, _ in SHOTS:
        for fr in sorted(os.listdir(REC + name)):
            os.link(f'{REC}{name}/{fr}', f'{seq}{n:06d}.jpg')
            n += 1
    run(['-framerate', '60', '-i', seq + '%06d.jpg', '-vf', 'format=yuv420p',
         '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', REC + 'video.mp4'])
    print(n, 'frames')


def audio():
    files = {os.path.splitext(f)[0]: f for f in os.listdir(SFX)}
    items = [(f'{SFX}{f}', t, g) for f, t, g in EXTRA]
    for name, start in SHOTS:
        if name not in GAMEPLAY:
            continue
        log = json.load(open(f'{REC}{name}_sfx/00000.jpg'))
        last = {}
        for e in log:
            stem = e['name']
            if stem not in files or e['t'] - last.get(stem, -9) < 0.12:
                continue
            last[stem] = e['t']
            items.append((SFX + files[stem], e['t'], -9))
    args = ['-i', 'media/teaser/teaser_audio_preview.mp3']
    fc = ['[0:a]aresample=44100,aformat=channel_layouts=stereo[a0]']
    for i, (f, t, g) in enumerate(items, 1):
        args += ['-i', f]
        ms = int(t * 1000)
        fc.append(f'[{i}:a]aresample=44100,aformat=channel_layouts=stereo,volume={g}dB,adelay={ms}|{ms}[a{i}]')
    fc.append(''.join(f'[a{i}]' for i in range(len(items) + 1))
              + f'amix=inputs={len(items) + 1}:normalize=0,alimiter=limit=0.95,atrim=0:135[out]')
    run([*args, '-filter_complex', ';'.join(fc), '-map', '[out]', '-ar', '44100', REC + 'audio.wav'])
    print(len(items), 'extra sounds mixed')


if __name__ == '__main__':
    video()
    audio()
    run(['-i', REC + 'video.mp4', '-i', REC + 'audio.wav', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k',
         '-shortest', '-movflags', '+faststart', OUT])
    print('wrote', OUT)
