/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Served from GitHub Pages at https://joel-bentley.github.io/copy-that-cw/
export default defineConfig({
  base: '/copy-that-cw/',
  plugins: [react()],
  test: {
    include: ['src/**/*.test.ts'],
  },
});
