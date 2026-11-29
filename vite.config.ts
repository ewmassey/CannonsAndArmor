import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Served from https://<user>.github.io/CannonsAndArmor/ on GitHub Pages.
  base: process.env.VITE_BASE ?? '/CannonsAndArmor/',
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 2000,
  },
  test: {
    include: ['tests/sim/**/*.test.ts'],
  },
});
