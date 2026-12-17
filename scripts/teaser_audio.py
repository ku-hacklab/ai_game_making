"""Teaser audio: cut every music/ambience cue with its crossfade handles, then mix a rough preview.

Usage: python3 scripts/teaser_audio.py
Writes media/teaser/cues/*.mp3 and media/teaser/teaser_audio_preview.mp3 (see docs/teaser.md).

Crossfade rule: the incoming cue starts PRE seconds early and fades in so its first hit lands on the
cut at full volume; the outgoing cue runs on past the cut and fades out under the incoming one.
"""
import subprocess

MUS = 'public/audio/music/'
TMUS = 'media/teaser/music/'
AMB = 'public/audio/amb/'
SFX = 'public/audio/sfx/'
VO = 'media/teaser/voice/vo_teaser_'
CUES = 'media/teaser/cues/'
PRE = 0.6  # boss pre-roll before the hit

# (name, source, source start s, timeline start s, length s, fade in, fade out, gain dB)
CUE_LIST = [
    ('t1_legend', TMUS + 'teaser_legend.mp3', 0.0, 0.0, 36.0, 0.05, 4.0, -7),
    ('t2_ashes', TMUS + 'teaser_ashes.mp3', 0.0, 49.5, 11.0, 1.5, 2.5, -7),
    ('t3_battle', TMUS + 'teaser_battle.mp3', 0.0, 70.0, 17.0, 0.05, 1.0, -6),
    ('boss1_frostfang', MUS + 'm06_maw_of_winter.mp3', 15.0 - PRE, 86.0 - PRE, PRE + 6 + 1.0, PRE, 1.0, -5),
    ('boss2_mantis', MUS + 'm07_four_cuts_to_silence.mp3', 30.75 - PRE, 92.0 - PRE, PRE + 6 + 1.0, PRE, 1.0, -5),
    ('boss3_phoenix', MUS + 'm08_pyre_of_rebirth.mp3', 25.5 - PRE, 98.0 - PRE, PRE + 6 + 1.0, PRE, 1.0, -5),
    ('boss4_ignis', MUS + 'm10a_ember_throne.mp3', 21.25 - PRE, 104.0 - PRE, PRE + 10, PRE, 0.4, -5),
    ('t4a_rebirth_soft', TMUS + 'teaser_rebirth.mp3', 0.0, 114.0, 10.5, 1.5, 2.0, -7),
    ('t4b_rebirth_finale', TMUS + 'teaser_rebirth.mp3', 95.5, 122.5, 12.8, 1.5, 3.0, -6),
    ('amb_village', AMB + 'amb_village.mp3', 0.0, 7.5, 16.5, 1.5, 2.0, -14),
    ('amb_town', AMB + 'amb_town.mp3', 0.0, 23.0, 13.0, 1.5, 2.0, -14),
    ('amb_cataclysm', AMB + 'amb_cataclysm.mp3', 0.0, 36.5, 13.5, 1.0, 1.5, -12),
    ('amb_ashes', AMB + 'amb_ashes.mp3', 0.0, 50.0, 10.0, 1.5, 2.0, -14),
]

# In-game SFX and narration on the timeline: (file, start s, gain dB)
ONE_SHOTS = [
    (SFX + 'ignis_roar.mp3', 45.3, -2), (SFX + 'cleave_collapse.mp3', 49.2, -3),
    (SFX + 'frost_roar.mp3', 86.0, -4), (SFX + 'mantis_cry.mp3', 92.0, -4),
    (SFX + 'phoenix_cry.mp3', 98.0, -4), (SFX + 'ignis_roar.mp3', 104.0, -3),
    (SFX + 'time_rewind.mp3', 123.2, -4),
    (VO + 'm01.wav', 0.5, 0), (VO + 'm02.wav', 8.5, 0), (VO + 'm03.wav', 16.5, 0), (VO + 'm04.wav', 24.5, 0),
    (VO + 'm05.wav', 31.5, 0), (VO + 'm06.wav', 36.6, 0), (VO + 'f01.wav', 40.3, 0), (VO + 'm07.wav', 47.0, 0),
    (VO + 'm08.wav', 50.6, 0), (VO + 'f02.wav', 55.4, 0), (VO + 'm09.wav', 70.6, 0), (VO + 'f03.wav', 78.6, 0),
    (VO + 'm10a.wav', 86.6, 0), (VO + 'm10b.wav', 92.6, 0), (VO + 'm10c.wav', 98.6, 0), (VO + 'm10d.wav', 105.2, 0),
    (VO + 'f04.wav', 114.4, 0), (VO + 'm11.wav', 121.0, 0), (VO + 'm12.wav', 129.6, 0),
]


def run(args):
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', *args], check=True)


def cut_cues():
    for name, src, ss, _t, dur, fi, fo, _g in CUE_LIST:
        af = f'afade=t=in:d={fi},afade=t=out:st={dur - fo:.3f}:d={fo}'
        run(['-ss', f'{ss:.3f}', '-t', f'{dur:.3f}', '-i', src, '-af', af, '-ar', '44100', '-ac', '2',
             '-b:a', '192k', f'{CUES}cue_{name}.mp3'])
        print(f'cue_{name}: {dur:.1f}s at {_t:.1f}s')


def preview():
    items = [(f'{CUES}cue_{c[0]}.mp3', c[3], c[7]) for c in CUE_LIST] + ONE_SHOTS
    args, fc = [], []
    for i, (f, t, g) in enumerate(items):
        args += ['-i', f]
        ms = int(t * 1000)
        fc.append(f'[{i}:a]aresample=44100,aformat=channel_layouts=stereo,volume={g}dB,adelay={ms}|{ms}[a{i}]')
    fc.append(''.join(f'[a{i}]' for i in range(len(items)))
              + f'amix=inputs={len(items)}:normalize=0,atrim=0:136,loudnorm=I=-16:TP=-1.5[out]')
    run([*args, '-filter_complex', ';'.join(fc), '-map', '[out]', '-ar', '44100', '-b:a', '192k',
         'media/teaser/teaser_audio_preview.mp3'])
    print('preview written')


if __name__ == '__main__':
    cut_cues()
    preview()
