import { defineConfig, loadEnv } from 'vite';
import { dwgPlugin } from './dwg-plugin.ts';
import { fbxPlugin } from './fbx-plugin.ts';

// The kernel is plain TypeScript in the workspace, so Vite compiles it directly: no build step for packages.
export default defineConfig(({ mode }) => ({
  // './' makes the built app work from any folder of the site (https://site/holoforge/ or https://site/), not only from the root.
  base: './',
  plugins: [dwgPlugin(), fbxPlugin()],
  // In development the browser talks to Vite (localhost:5173) and Vite forwards /api/... to the PHP API, so the page and the API
  // share one address (no CORS, cookies work). Point HF_API at the folder that holds api-php's index.php:
  //   XAMPP (Windows):  set HF_API=http://localhost/holoforge3/apps/api-php   (then: npm run dev)
  //   no PHP at all:    leave it unset; the dev stand-in (npm run dev:api, port 8787) answers instead.
  server: { port: 5173, open: false, proxy: { '/api': { target: loadEnv(mode, import.meta.dirname, '').HF_API || 'http://127.0.0.1:8787', changeOrigin: true } } },
  build: { target: 'es2022', sourcemap: false },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
} as import('vite').UserConfig));
