import subprocess, sys
"""Cut the teaser narration (Gemini TTS, one file per voice) into one WAV per line.
Usage: python3 scripts/cut_teaser_vo.py <folder with mother.wav and father.wav> media/teaser/voice"""
src = sys.argv[1]; out = sys.argv[2]
M = [  # (id, start, end) speech bounds from silencedetect -32 dB
 ('m01', 0.00, 6.25), ('m02', 7.06, 12.50), ('m03', 13.78, 17.10), ('m04', 17.96, 23.38),
 ('m05', 24.42, 27.12), ('m06', 28.24, 30.82), ('m07', 31.49, 33.08), ('m08', 34.06, 38.10),
 ('m09', 39.34, 44.16), ('m10', 45.10, 50.11), ('m10a', 45.10, 45.57), ('m10b', 46.11, 46.68),
 ('m10c', 47.28, 47.84), ('m10d', 48.54, 50.11), ('m11', 51.27, 53.63), ('m12', 54.71, 57.99)]
F = [('f01', 0.00, 4.63), ('f02', 6.62, 10.26), ('f03', 12.07, 16.34), ('f04', 17.92, 24.11)]
def cut(path, rows, gain, total):
    for id_, a, b in rows:
        s = max(0, a - 0.12); e = min(total, b + 0.30); d = e - s
        af = f"volume={gain}dB,afade=t=in:d=0.01,afade=t=out:st={max(0, d-0.08):.3f}:d=0.08"
        subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-ss',f'{s:.3f}','-t',f'{d:.3f}','-i',path,
                        '-af',af,'-ar','24000','-ac','1',f'{out}/vo_teaser_{id_}.wav'], check=True)
        print(id_, f'{d:.2f}s')
cut(src + '/mother.wav', M, 0, 57.99)
cut(src + '/father.wav', F, 1.5, 24.11)
