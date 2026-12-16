// Original miniature silhouettes in a common 48-unit view box.
const paths: Record<string, string> = {
  lock: 'M12 21h24v20H12ZM16 21v-7a8 8 0 0 1 16 0v7M24 28v6',
  wpn_0_club: 'M6 38 24 19 27 11 36 5 43 11 38 21 30 24 11 43Z M23 21l5 5m-3-9 7 7m-1-16 9 9M9 35l6 5',
  wpn_1_frost_club: 'M7 37 24 20 19 9 27 12 32 3 36 11 46 9 41 18 44 24 30 24 11 42Z M22 22l5 5m-8-2 5 5m2-10 9-7-5 10',
  wpn_2_rift_blade: 'M14 29 28 9 44 4 37 20 20 35Z M14 32 33 17 28 16 43 5M7 26l4-2 13 13-2 4Z M13 31l4 4-9 9-4-4Z',
  wpn_3_solar_greatsword: 'M19 30 27 10 44 4 38 21 21 33Z M21 28 42 6M6 22l11 3 6 6 3 11-7-6-7 7-6-6 7-7Z M14 29l5 5',
  flask: 'M18 5h12v6h-2v7a13 13 0 1 1-8 0v-7h-2Z M18 11h12M12 26q6-4 12 0t12 0M24 28v10m-5-5h10',
  whetstone: 'M5 28 26 10 43 18 22 36Z M5 28v6l17 8 21-18v-6M22 36v6M15 6v12m-6-6h12',
  charm: 'M10 5 24 17 38 5M24 15 38 28 24 43 10 28Z M24 21l5 7-5 8-5-8Z',
  glacial: 'M24 9v30M11 16l26 16M11 32l26-16M19 12l5 5 5-5M19 36l5-5 5 5M12 22l6-2-1-6M36 26l-6 2 1 6M17 34l1-6-6-2M31 14l-1 6 6 2',
  cleave: 'M11 35 24 19 17 20 36 10 24 26 31 25Z',
  phoenix: 'M23 38C5 30 21 21 18 14L23 18 27 8C29 20 43 28 26 38L28 29 24 24 20 30Z',
  chrono: 'M15 12h18M15 36h18M17 12q0 10 7 12-7 2-7 12h14q0-10-7-12 7-2 7-12Z',
  weapons: 'M7 6 15 8 34 30 29 35 8 14ZM23 37l14-14M31 33l10 9M41 6 33 8 14 30l5 5 21-21ZM25 37 11 23M17 33 7 42',
  items: 'M15 18 11 6l10 3 5-4 11 2-6 11c19 20 5 24-7 24S-2 38 15 18ZM13 17h20M24 23l5 7-5 6-5-6Z',
  orbs: 'M24 4 42 24 24 44 6 24Z M24 12l6 12-6 12-6-12Z',
};
export function icon(id: string) {
  const orb = ['glacial', 'cleave', 'phoenix', 'chrono'].includes(id);
  return `<svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
    ${orb ? '<circle cx="24" cy="24" r="20" fill="currentColor" fill-opacity=".16"/>' : ''}
    <path d="${paths[id]}" fill="currentColor" fill-opacity=".19"/></svg>`;
}
