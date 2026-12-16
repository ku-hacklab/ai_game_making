# assets-src

Source or unused assets kept in the repo but **not shipped** (outside `public/`, so Vite does not copy them into `dist/`).

- `audio/music_original/`: un-trimmed music masters (the guide forbids loading them at runtime)
- `models/`: GLBs not referenced by `src/core/AssetManifest.ts` (village.glb, villager variants, npc_father_rig)

To use one, move it back into `public/models/` and add it to the manifest.
