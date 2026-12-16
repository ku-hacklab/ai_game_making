import { defineConfig } from 'vite';

// base './' so the build works from any path (itch.io iframe)
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
