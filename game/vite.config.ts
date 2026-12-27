import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One self-contained HTML file, so the map opens with a double click and needs no server.
export default defineConfig({
  plugins: [viteSingleFile()],
  assetsInclude: ['**/*.bin'],
  build: { target: 'es2022', chunkSizeWarningLimit: 40000, copyPublicDir: false },
});
