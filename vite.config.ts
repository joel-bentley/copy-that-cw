/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { pwa } from './pwa/plugin.ts';

// Served from GitHub Pages at https://joel-bentley.github.io/copy-that-cw/
export default defineConfig({
  base: '/copy-that-cw/',
  plugins: [react(), pwa()],
  test: {
    include: ['src/**/*.test.ts', 'pwa/**/*.test.ts'],
  },
});
