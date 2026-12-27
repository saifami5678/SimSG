import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The game: one HTML file, next to the folders map_tiles, city_data and people.
export default defineConfig({
  plugins: [viteSingleFile()],
  assetsInclude: ['**/*.bin'],
  build: { target: 'es2022', chunkSizeWarningLimit: 40000, copyPublicDir: false, outDir: 'dist-play', rolldownOptions: { input: 'play.html' } },
});
