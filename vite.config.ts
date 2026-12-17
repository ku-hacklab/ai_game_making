import { defineConfig } from 'vite';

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
});
