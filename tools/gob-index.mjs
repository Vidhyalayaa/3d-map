// Builds a GeoTIFF URL index: tile URL → UTM zone + bbox, by reading only TIFF headers.
//   node tools/gob-index.mjs [--urls ./data/<region>-urls.txt] [--out ./data/<region>-index.json]
import { fromUrl } from 'geotiff';
import { readFileSync, writeFileSync } from 'node:fs';
const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) args[argv[i].slice(2)] = argv[i + 1];
const urlsPath = args.urls ?? './data/gob-vnm-2023-urls.txt';
const outPath = args.out ?? './data/gob-vnm-2023-index.json';
const urls = readFileSync(new URL(urlsPath, import.meta.url), 'utf8').split('\n').filter(Boolean);
const out = [];
let i = 0, done = 0;
async function worker() {
  while (i < urls.length) {
    const url = urls[i++];
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const img = await (await fromUrl(url)).getImage();
        const epsg = img.getGeoKeys().ProjectedCSTypeGeoKey;
        out.push({ url, epsg, bbox: img.getBoundingBox() });
        break;
      } catch (e) { if (attempt === 2) console.error('fail', url, e.message); }
    }
    if (++done % 200 === 0) console.error(done, '/', urls.length);
  }
}
await Promise.all(Array.from({ length: 24 }, worker));
out.sort((a, b) => a.url.localeCompare(b.url));
writeFileSync(new URL(outPath, import.meta.url), JSON.stringify(out));
console.log('indexed', out.length);
