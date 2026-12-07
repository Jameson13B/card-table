import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Writes .br and .gz copies of text assets next to each build file. The Hono
 * server sends them (serveStatic `precompressed`), since nothing in front of it
 * compresses responses.
 */
function precompress(): Plugin {
  let outDir = 'dist';
  return {
    name: 'precompress',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    async closeBundle() {
      const files = await readdir(outDir, { recursive: true });
      for (const file of files) {
        if (!/\.(js|css|html|svg|json|txt)$/.test(file)) continue;
        const path = join(outDir, file);
        const data = await readFile(path);
        if (data.length < 1024) continue;
        await writeFile(`${path}.br`, brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }));
        await writeFile(`${path}.gz`, gzipSync(data, { level: 9 }));
      }
    },
  };
}

/** Dev only: /admin opens the inventory admin page (admin.html). Builds never include it. */
function adminRoute(): Plugin {
  return {
    name: 'admin-route',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url && /^\/admin\/?(\?.*)?$/.test(req.url)) req.url = '/admin.html';
        next();
      });
    },
  };
}

// In dev, the Hono API runs on :8787 and the admin API on :8788 (see `npm run dev`); Vite proxies to both.
export default defineConfig({
  plugins: [react(), precompress(), adminRoute()],
  server: {
    host: true,
    proxy: { '/api': 'http://localhost:8787', '/admin-api': 'http://127.0.0.1:8788' },
  },
});
