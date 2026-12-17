import { SFX_FILE, type AudioEngine } from '../audio/AudioEngine';

const KEY = 'ember.dev.synthSfx';
const LABEL: Record<string, string> = {
  hit_wood: 'Hit (club)', hit_blade: 'Hit (blade)', hit_heavy: 'Hit (combo finisher)',
  parry_perfect: 'Perfect parry', dodge: 'Dodge', flask: 'Flask / loot pickup',
  ice_cast: 'Ice cast [1]', ice_shatter: 'Ice shatter', cleave_focus_start: 'Cleave focus [2]',
  cleave_line: 'Cleave cut', cleave_rip: 'Cleave collapse', cleave_sheathe: 'Cleave sheathe',
  phoenix_cast: 'Phoenix inferno [3]', steam_blast: 'Steam blast', wing_unfold: 'Wings open',
  aerial_dash: 'Air dash', soul_absorb: 'Soul steal', parents_grace: 'Parents grace',
  ui_rank_up: 'UI rank up / level', ui_confirm: 'UI confirm', ui_save: 'UI save / chest', ui_click: 'UI click',
};

/**
 * DEV-only sound board (F10): play each cue as the recording or as the procedural synth, and tick
 * the ones that should use the synth in game. Picks persist in localStorage.
 */
export function installSfxBoard(audio: AudioEngine): void {
  const saved: string[] = JSON.parse(localStorage.getItem(KEY) ?? '[]');
  for (const n of saved) audio.synthOnly.add(n);

  const box = document.createElement('div');
  box.style.cssText =
    'position:fixed;top:12px;right:12px;z-index:99999;max-height:86vh;overflow:auto;background:rgba(12,10,8,.94);' +
    'color:#f3e6c8;font:13px/1.35 system-ui,sans-serif;padding:10px 12px;border:1px solid #7a5a2a;border-radius:8px;display:none;min-width:360px';
  const out = document.createElement('pre');
  out.style.cssText = 'white-space:pre-wrap;margin:8px 0 0;color:#9fe3ff;font-size:11px';
  const refresh = (): void => {
    localStorage.setItem(KEY, JSON.stringify([...audio.synthOnly]));
    out.textContent = 'synth in game: ' + ([...audio.synthOnly].join(', ') || '(none)');
  };
  box.innerHTML = '<b>SFX board (F10)</b> — ▶ file = recording, ▶ synth = procedural. Tick = use synth in game.<br>';
  const play = (name: string, synth: boolean): void => {
    const had = audio.synthOnly.has(name);
    if (synth) audio.synthOnly.add(name);
    else audio.synthOnly.delete(name);
    audio.playSfx(name, 1, 1);
    if (had) audio.synthOnly.add(name);
    else audio.synthOnly.delete(name);
  };
  for (const name of Object.keys(SFX_FILE)) {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:6px;align-items:center;margin:3px 0';
    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = audio.synthOnly.has(name);
    chk.onchange = () => {
      if (chk.checked) audio.synthOnly.add(name);
      else audio.synthOnly.delete(name);
      refresh();
    };
    const lab = document.createElement('span');
    lab.style.cssText = 'flex:1';
    lab.textContent = `${LABEL[name] ?? name}  (${SFX_FILE[name]})`;
    const bFile = document.createElement('button');
    bFile.textContent = '▶ file';
    bFile.onclick = () => play(name, false);
    const bSynth = document.createElement('button');
    bSynth.textContent = '▶ synth';
    bSynth.onclick = () => play(name, true);
    row.append(chk, lab, bFile, bSynth);
    box.append(row);
  }
  box.append(out);
  refresh();
  document.body.append(box);
  addEventListener('keydown', (e) => {
    if (e.code !== 'F10') return;
    e.preventDefault();
    const show = box.style.display === 'none';
    box.style.display = show ? 'block' : 'none';
    if (show) document.exitPointerLock?.();
  });
}
