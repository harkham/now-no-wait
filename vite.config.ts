import { defineConfig } from 'vite';
import { GAME_NAME } from './shared/constants';

export default defineConfig({
  // index.html : %GAME_NAME% est remplacé par le nom du jeu.
  plugins: [{ name: 'game-name', transformIndexHtml: (html) => html.replaceAll('%GAME_NAME%', GAME_NAME) }],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/ws': { target: 'ws://localhost:3000', ws: true },
      '/api': { target: 'http://localhost:3000' },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
  },
});
