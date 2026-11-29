import { defineConfig, type Plugin } from 'vite';

/**
 * Dev-only endpoint computing Google Open Buildings 2.5D height grids for any bbox in Việt Nam
 * (the GCS bucket has no CORS, so the browser cannot read it directly). Issue #3.
 * GET /api/heights?bbox=south,west,north,east → uint16 decimetres, metadata in X-Grid-Meta.
 */
function heightsApi(): Plugin {
  return {
    name: 'tinymap-heights-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/heights', async (req, res) => {
        try {
          const q = new URL(req.url ?? '', 'http://x').searchParams.get('bbox') ?? '';
          const [south, west, north, east] = q.split(',').map(Number);
          if (![south, west, north, east].every(Number.isFinite) || (east - west) * (north - south) > 0.0009) {
            res.statusCode = 400;
            return res.end('bad bbox');
          }
          // @ts-expect-error plain JS module shared with the CLI
          const { extractHeightGrid } = await import('./tools/lib/gob.mjs');
          const r = await extractHeightGrid({ south, west, north, east }, 2);
          if (!r) {
            res.statusCode = 404;
            return res.end('no coverage');
          }
          res.setHeader('Content-Type', 'application/octet-stream');
          res.setHeader('X-Grid-Meta', JSON.stringify(r.meta));
          res.setHeader('Access-Control-Expose-Headers', 'X-Grid-Meta');
          res.end(Buffer.from(r.grid.buffer));
        } catch (e) {
          res.statusCode = 500;
          res.end(String(e));
        }
      });
    },
  };
}

/** Lists the built app files for the service worker to cache on install (offline use, #18). */
function precacheManifest(): Plugin {
  return {
    name: 'tinymap-precache',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = ['./', 'openstreetmap/', ...Object.keys(bundle).filter((f) => !f.endsWith('.map'))].concat(['wards/hcm.json', 'wards/hn.json']);
      this.emitFile({ type: 'asset', fileName: 'precache.json', source: JSON.stringify(files) });
    },
  };
}

/**
 * Pre-compress build output with Brotli so a production host can serve
 * .br files directly (with immutable cache headers on the hashed assets).
 * Vite's own dev/preview servers do not negotiate .br — this is purely
 * production-serving prep for a real static host or CDN.
 */
function brotliPrecompress(): Plugin {
  return {
    name: 'tinymap-brotli',
    apply: 'build',
    async closeBundle() {
      const { brotliCompressSync, constants } = await import('node:zlib');
      const { readdirSync, readFileSync, writeFileSync, statSync } = await import('node:fs');
      const { join } = await import('node:path');
      const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
      for (const file of walk('dist')) {
        if (!/\.(js|css|html|json|svg)$/.test(file) || file.endsWith('precache.json')) continue;
        if (statSync(file).size < 1024) continue;
        const out = brotliCompressSync(readFileSync(file), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
        writeFileSync(`${file}.br`, out);
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [heightsApi(), precacheManifest(), brotliPrecompress()],
  // Pre-bundle the heavy dependencies once instead of paying
  // per-module transform and serving costs on every cold start.
  optimizeDeps: { include: ['three', 'maplibre-gl', '3d-tiles-renderer', 'pmtiles'] },
  server: {
    watch: {
      // Build output, documentation screenshots and archives
      // are not source: the watcher gains nothing from them.
      ignored: ['**/dist/**', '**/docs/**/*.png', '**/*.zip'],
    },
    warmup: {
      // Transform the entry files at server start so the first
      // page load does not pay for them on demand.
      clientFiles: ['./openstreetmap/index.html', './index.html'],
    },
  },
  build: {
    chunkSizeWarningLimit: 2000,
    // Google Photorealistic 3D at the root, the OpenStreetMap builder at /openstreetmap/ (v0.0.5).
    rolldownOptions: {
      input: { google: 'index.html', osm: 'openstreetmap/index.html' },
      output: {
        // Split the big vendor libraries into their own chunks
        // so the browser downloads and parses them in parallel
        // instead of one ~2.7 MB block before first paint, and so
        // they stay cached across app-code changes. (Rolldown's
        // codeSplitting is the supported form; manualChunks is
        // the deprecated Rollup shim.)
        codeSplitting: {
          groups: [
            { name: 'maplibre', test: /node_modules[\\/]maplibre-gl[\\/]/ },
            { name: 'three', test: /node_modules[\\/]three[\\/]/ },
            { name: 'tiles', test: /node_modules[\\/](3d-tiles-renderer|pmtiles)[\\/]/ },
          ],
        },
      },
    },
  },
});
