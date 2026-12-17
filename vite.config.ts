import { defineConfig, type Plugin } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Dev server only: the teaser recorder (src/dev/Teaser.ts) POSTs each rendered frame here.
 * Frames land in recordings/teaser/<shot>/NNNNN.jpg (git-ignored).
 */
function teaserSink(): Plugin {
  return {
    name: 'teaser-sink',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__teaser/frame', (req, res) => {
        const q = new URL(req.url ?? '', 'http://x').searchParams;
        const shot = q.get('shot') ?? '';
        const n = q.get('n') ?? '';
        if (req.method !== 'POST' || !/^[\w-]+$/.test(shot) || !/^\d+$/.test(n)) {
          res.statusCode = 400;
          res.end('bad request');
          return;
        }
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          const dir = resolve(__dirname, 'recordings/teaser', shot);
          mkdirSync(dir, { recursive: true });
          writeFileSync(resolve(dir, n.padStart(5, '0') + '.jpg'), Buffer.concat(chunks));
          res.end('ok');
        });
      });
    },
  };
}

// base './' so the build works from any path (itch.io iframe)
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        // Split the engine from game code so it caches separately and the entry chunk stays small.
        manualChunks: (id) => (id.includes('node_modules/three') ? 'three' : undefined),
      },
    },
  },
  plugins: [teaserSink()],
});
