// World-streaming perf probe (PERF PLAN, docs/PERFORMANCE-PLAN.md).
// Usage: npx vite --port 5391 &  then  node bench/world.cjs [port] [quality] [walk|top] [outDir]
// Needs a real GPU (uses ANGLE Metal on macOS) and network access to Overture tiles.
// Streams the Kanchanpur world one tile at a time behind a network gate and
// records renderer.info, scene composition, frame time, CPU-in-loop and long
// tasks per resident-tile count. Writes result-<quality>-<view>.json and CPU
// profiles (.cpuprofile, open in Chrome DevTools) to outDir.
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const PORT = process.argv[2] || '5391';
const QUALITY = process.argv[3] || 'high';
const VIEW = process.argv[4] || 'walk';
const OUT_DIR = process.argv[5] || path.join(os.tmpdir(), 'tiny-map-world-bench');
fs.mkdirSync(OUT_DIR, { recursive: true });
const OUT = path.join(OUT_DIR, `result-${QUALITY}-${VIEW}.json`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

(async () => {
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-precise-memory-info',
      '--disable-gpu-vsync', '--disable-frame-rate-limit', '--js-flags=--expose-gc'],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  // ---- network gate for streamed tile data (Overture PMTiles) ----
  let gateOpen = false; const held = []; const netLog = { overture: 0, overtureFail: 0, heights: 0, heightsFail: 0, other: 0 };
  await context.route(/tiles\.overturemaps\.org/, (route) => { if (gateOpen) route.continue().catch(() => {}); else held.push(route); });
  const openGate = () => { gateOpen = true; while (held.length) held.shift().continue().catch(() => {}); };
  const closeGate = () => { gateOpen = false; };
  context.on('requestfinished', (r) => { const u = r.url(); if (u.includes('overturemaps')) netLog.overture++; else if (u.includes('heights')) netLog.heights++; });
  context.on('requestfailed', (r) => { const u = r.url(); if (u.includes('overturemaps')) netLog.overtureFail++; else if (u.includes('heights')) netLog.heightsFail++; });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
  await page.addInitScript(() => {
    window.__lt = [];
    try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push([e.startTime, e.duration]))).observe({ type: 'longtask', buffered: true }); } catch {}
  });
  const url = `http://localhost:${PORT}/openstreetmap/?quality=${QUALITY}#world=kanchanpur&at=28.96400,80.17800`;
  log('goto', url);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__city && document.getElementById('world-status')?.dataset.loaded >= '1', null, { timeout: 120000 });
  const gpu = await page.evaluate(() => { const gl = window.__city.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); });
  log('GPU', gpu);
  // dismiss the start menu (Game mode) so the game is not paused
  await sleep(3000);
  const clicked = await page.evaluate(() => { const b = document.querySelector('[data-act="game-mode"]'); if (b) { b.click(); return true; } return false; });
  log('game-mode clicked', clicked);
  if (VIEW === 'top') await page.evaluate(() => { const c = window.__city; c.exploration.exit?.(); c.topView(); });
  const cdp = await context.newCDPSession(page); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  async function profile(name, fn) { await cdp.send('Profiler.start'); await fn(); const { profile } = await cdp.send('Profiler.stop'); fs.writeFileSync(path.join(OUT_DIR, `prof-${QUALITY}-${VIEW}-${name}.cpuprofile`), JSON.stringify(profile)); }
  // install CPU-per-frame probe (wraps CityScene.loop; rAF re-reads this.loop each frame)
  await page.evaluate(() => {
    const c = window.__city; const orig = c.loop; window.__cpu = [];
    c.loop = (t) => { const s = performance.now(); orig(t); window.__cpu.push(performance.now() - s); };
  });

  const status = () => page.evaluate(() => ({ loaded: +document.getElementById('world-status').dataset.loaded, pending: +document.getElementById('world-status').dataset.pending, chunks: window.__city.worldChunks.size, mode: window.__city.exploration.mode, paused: window.__city.gamePaused }));

  async function snap(label, extra = {}) {
    await sleep(2500); // settle
    const r = await page.evaluate(async () => {
      const c = window.__city, R = c.renderer;
      if (window.gc) window.gc();
      c.setPerformanceMonitorEnabled(true);
      // frame timing ~3 s
      window.__cpu = [];
      const deltas = []; let last = performance.now(); const end = last + 3000;
      await new Promise((res) => { const f = (t) => { const n = performance.now(); deltas.push(n - last); last = n; if (n < end) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
      const full = { ...c.performanceStats };
      c.setPerformanceMonitorEnabled(false);
      const cpu = window.__cpu.slice();
      const mainPass = c.measureRender();
      let objects = 0, meshes = 0, visibleMeshes = 0, inst = 0, instances = 0, points = 0, lines = 0, sceneTris = 0, castShadow = 0, frustumOff = 0;
      const mats = new Set(), geos = new Set(), texs = new Set();
      c.scene.traverse((o) => {
        objects++;
        if (o.isMesh || o.isPoints || o.isLine) {
          if (o.isMesh) meshes++; if (o.isPoints) points++; if (o.isLine) lines++;
          if (o.isInstancedMesh) { inst++; instances += o.count; }
          let vis = true; for (let p = o; p; p = p.parent) if (!p.visible) { vis = false; break; }
          if (vis) { visibleMeshes++; if (o.castShadow) castShadow++; if (o.frustumCulled === false) frustumOff++; }
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m) { mats.add(m.uuid); for (const k in m) { const v = m[k]; if (v && v.isTexture) texs.add(v.uuid); } } });
          if (o.geometry) { geos.add(o.geometry.uuid); if (o.isMesh && vis) { const g = o.geometry; const n = g.index ? g.index.count : (g.attributes.position?.count || 0); sceneTris += (n / 3) * (o.isInstancedMesh ? o.count : 1); } }
        }
      });
      const s = [...deltas].sort((a, b) => a - b); const cs = [...cpu].sort((a, b) => a - b);
      const avg = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
      return {
        chunks: c.worldChunks.size, mode: c.exploration.mode, quality: c.getQuality(), pixelRatio: R.getPixelRatio(),
        fullFrame: full, mainPass, programs: R.info.programs.length,
        memGeometries: R.info.memory.geometries, memTextures: R.info.memory.textures,
        heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1),
        objects, meshes, visibleMeshes, inst, instances, points, lines, castShadow, frustumOff,
        uniqueMaterials: mats.size, uniqueGeometries: geos.size, uniqueTexturesInMats: texs.size,
        sceneTrisVisibleM: +(sceneTris / 1e6).toFixed(2),
        frames: deltas.length, frameAvgMs: +avg(deltas).toFixed(2), frameP95Ms: +s[Math.floor(s.length * 0.95)].toFixed(2), frameMaxMs: +s[s.length - 1].toFixed(1),
        cpuAvgMs: +avg(cpu).toFixed(2), cpuP95Ms: cs.length ? +cs[Math.floor(cs.length * 0.95)].toFixed(2) : null, sceneFps: +c.fps.toFixed(1),
      };
    });
    const st = await status(); const out = { label, resident: st.loaded, pending: st.pending, ...extra, ...r };
    log(label, JSON.stringify(out));
    return out;
  }

  const results = { gpu, quality: QUALITY, snapshots: [], attaches: [], errors, netLog };
  // wait until the seed is idle; streaming is held at the gate
  await sleep(4000);
  log('status', JSON.stringify(await status()), 'held requests', held.length);
  results.snapshots.push(await snap('1 tile (seed)', await status()));
  // Chunks present at the seed; the leak check below evicts everything else back to these.
  const seedIds = await page.evaluate(() => [...window.__city.worldChunks.keys()]);

  async function loadOne(timeoutMs = 90000) {
    const before = (await status()).loaded;
    const t0 = await page.evaluate(() => performance.now());
    openGate();
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const s = await status();
      if (s.loaded > before) break;
      if (s.pending === 0) { log('nothing pending'); break; }
      await sleep(100);
    }
    closeGate();
    const t1 = await page.evaluate(() => performance.now());
    const lt = await page.evaluate(([a, b]) => window.__lt.filter(([s]) => s >= a && s <= b).map(([, d]) => Math.round(d)), [t0, t1 + 1500]);
    const s = await status();
    const rec = { loadedAfter: s.loaded, wallMs: Math.round(t1 - t0), longTasks: lt, longTaskTotalMs: lt.reduce((a, b) => a + b, 0), longTaskMaxMs: Math.max(0, ...lt) };
    log('attach', JSON.stringify(rec));
    results.attaches.push(rec);
    return s.loaded > before;
  }

  // load up to the 3x3 neighbourhood, snapshot each count
  for (let i = 0; i < 10; i++) {
    const s = await status();
    if (s.pending === 0) break;
    let ok; if (i === 0) await profile('first-attach', async () => { ok = await loadOne(); }); else ok = await loadOne();
    if (!ok) { log('load did not complete'); break; }
    results.snapshots.push(await snap(`${(await status()).loaded} tiles`, await status()));
    fs.writeFileSync(OUT, JSON.stringify(results, null, 2));
  }

  // move the player one tile (800 m) east to stream a new column (retained old column -> up to 12)
  for (const dx of [800, 1600]) {
    const moved = await page.evaluate((dx) => {
      const c = window.__city; const p = c.worldCoordinate(80.178, 28.964);
      if (c.exploration.mode === 'map') { c.controls.target.set(p.x + dx, 0, p.z); c.camera.position.set(p.x + dx, 1120, p.z + 0.01); c.controls.update(); }
      else c.exploration.start('walk', c.worldData ?? c.data, c.worldRoadPaths, undefined, { x: p.x + dx, z: p.z });
      return c.playerLocation;
    }, dx);
    log('moved to', JSON.stringify(moved));
    await sleep(1500);
    for (let i = 0; i < 6; i++) {
      const s = await status();
      if (s.pending === 0) break;
      const ok = await loadOne();
      if (!ok) break;
      results.snapshots.push(await snap(`${(await status()).loaded} tiles (moved +${dx}m E)`, await status()));
      fs.writeFileSync(OUT, JSON.stringify(results, null, 2));
    }
    if ((await status()).loaded >= 12) break;
  }
  openGate();

  // quality comparison at the max resident count
  for (const q of ['low', 'medium', 'high', 'ultra']) {
    await page.evaluate((q) => window.__city.setQuality(q), q);
    results.snapshots.push(await snap(`quality=${q} @ ${(await status()).loaded} tiles`, await status()));
  }
  await page.evaluate(() => window.__city.setQuality('high'));
  await profile('steady-12', () => sleep(4000));
  // top-down overview at max tiles (map-like view)
  await page.evaluate(() => { window.__city.setQuality('high'); window.__city.exploration.exit?.(); window.__city.topView(); });
  await sleep(3000);
  results.snapshots.push(await snap(`topView high @ ${(await status()).loaded} tiles`, await status()));

  // ---- leak regression (fix/unified-disposal): evict every streamed tile back to the
  //      seed and confirm GPU resources return to the 1-tile baseline. renderer.info.memory
  //      is three.js's live geometry/texture count — the authoritative signal that
  //      removeWorldChunk/disposeSubtree actually freed what it removed. The gate is closed
  //      first so the streamer cannot re-add tiles mid-measurement. ----
  closeGate();
  const base = results.snapshots[0]; // '1 tile (seed)'
  const evicted = await page.evaluate((seedIds) => {
    const c = window.__city;
    let n = 0;
    for (const id of [...c.worldChunks.keys()]) if (!seedIds.includes(id)) { c.removeWorldChunk(id); n++; }
    return n;
  }, seedIds);
  log('evicted tiles', evicted);
  const after = await snap('after evict to seed', { evicted });
  const within = (a, b, tol) => a <= Math.ceil(b * (1 + tol)) + 2; // +2 absorbs fixed scene churn
  const leak = {
    evicted,
    baseline: { geometries: base.memGeometries, textures: base.memTextures, heapMB: base.heapMB, chunks: base.resident },
    after: { geometries: after.memGeometries, textures: after.memTextures, heapMB: after.heapMB, chunks: after.resident },
    geometriesOk: within(after.memGeometries, base.memGeometries, 0.15),
    texturesOk: within(after.memTextures, base.memTextures, 0.15),
  };
  leak.pass = leak.geometriesOk && leak.texturesOk;
  results.leakCheck = leak;
  log('leakCheck', JSON.stringify(leak));
  if (!leak.pass) results.errors.push(`LEAK: GPU resources did not return to baseline after evicting ${evicted} tiles (geometries ${base.memGeometries}->${after.memGeometries}, textures ${base.memTextures}->${after.memTextures})`);

  results.netLog = netLog;
  fs.writeFileSync(OUT, JSON.stringify(results, null, 2));
  log('done; errors:', errors.length, 'leak:', results.leakCheck?.pass, JSON.stringify(netLog));
  await browser.close();
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
