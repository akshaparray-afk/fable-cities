// Fetches the real current forecasts, satellite sargassum detections and NASA
// imagery into a build folder, so a copy of Tideline served where it cannot
// reach those servers (a sandboxed preview) still shows real, dated data.
//
//   NODE_USE_ENV_PROXY=1 node scripts/snapshot.mjs dist-artifact
//
// Writes <out>/snapshot.json (every API response the app asks for, keyed by
// URL) and <out>/sat/ (stitched NASA GIBS images plus sat/manifest.json).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { SITES, HERO_BOX, siteCoords } from '../src/config.js';
import { offset, tileXY } from '../src/lib/geo.js';
import { afaiPicture } from '../src/data/fetchers.js';

const out = process.argv[2] || 'dist-artifact';
const only = process.argv.includes('--data-only') ? 'data' : process.argv.includes('--sat-only') ? 'sat' : 'all';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY = 86400000;
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);

// Every location the app can show: each site, or each variant of a site.
const LOCS = SITES.flatMap((s) => (s.variants ? s.variants.map((v) => ({ key: `${s.id}-${v.id}`, site: s, c: v })) : [{ key: s.id, site: s, c: siteCoords(s) }]));

// ---------------------------------------------------------------- data ----
async function snapshotData() {
  const { fetchAfai, weatherUrl, marineUrl } = await import('../src/data/fetchers.js');
  let prev = {};
  try { prev = JSON.parse(await readFile(join(out, 'snapshot.json'), 'utf8')).urls || {}; } catch { /* first run */ }
  const urls = {};
  // Open-Meteo answers several points in one request (an array, in order), which
  // keeps us under its rate limit. Each answer is stored under the single-point
  // URL the app itself will ask for.
  const batch = async (kind, urlOf, pts) => {
    const single = pts.map(([la, lo]) => urlOf(la, lo));
    const multi = urlOf(0, 0).replace('latitude=0.000&longitude=0.000',
      `latitude=${pts.map((p) => p[0].toFixed(3)).join(',')}&longitude=${pts.map((p) => p[1].toFixed(3)).join(',')}`);
    for (let i = 0; i < 5; i++) {
      try {
        const res = await fetch(multi);
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
        const j = await res.json();
        const arr = Array.isArray(j) ? j : [j];
        single.forEach((u, k) => { urls[u] = arr[k]; });
        console.log(`data ${kind}: ${arr.length} points`);
        return;
      } catch (e) { console.warn(`  ${kind}: ${e.message}, retrying`); await sleep(15000 * (i + 1)); }
    }
    single.forEach((u) => { if (prev[u]) { urls[u] = prev[u]; console.warn(`  ${kind}: kept the previous answer for ${u.slice(0, 80)}…`); } });
  };
  await batch('weather', weatherUrl, LOCS.map(({ c }) => [c.lat, c.lon]));
  await batch('marine', marineUrl, LOCS.map(({ c }) => offset(c.lat, c.lon, c.facing, 6)));

  // NOAA ERDDAP: record what the app's own AFAI request fetches.
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const res = await realFetch(url, opts);
    if (res.ok) { try { urls[url] = await res.clone().json(); } catch { /* not JSON */ } }
    return res;
  };
  for (const { key, c } of LOCS) {
    let af = null;
    for (let i = 0; i < 3 && !af; i++) { try { af = await fetchAfai(c.lat, c.lon, c.facing); } catch (e) { console.warn(`  ${key} afai: ${e.message}`); await sleep(3000); } }
    console.log(`data ${key}: satellite ${af ? `${(af.valid * 100).toFixed(0)}% clear, ${af.hits} cells flagged, to ${af.date}` : 'unavailable'}`);
  }
  globalThis.fetch = realFetch;
  const snap = { at: Date.now(), urls };
  await writeFile(join(out, 'snapshot.json'), JSON.stringify(snap));
  console.log(`snapshot.json: ${Object.keys(urls).length} responses, ${(JSON.stringify(snap).length / 1024).toFixed(0)} KB`);
}

// ------------------------------------------------------------- imagery ----
const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';
const tileCache = new Map();
async function tile(url) {
  if (tileCache.has(url)) return tileCache.get(url);
  const p = (async () => {
    for (let i = 0; i < 3; i++) {
      try {
        const res = await fetch(url);
        if (res.status === 404 || res.status === 400) return null;
        if (!res.ok) throw new Error(String(res.status));
        const buf = Buffer.from(await res.arrayBuffer());
        return buf.length > 400 ? buf : null; // GIBS answers "no data" with a 334-byte empty PNG
      } catch { await sleep(1500 * (i + 1)); }
    }
    return null;
  })();
  tileCache.set(url, p);
  return p;
}
async function pool(items, n, fn) {
  const res = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; res[k] = await fn(items[k], k); } }));
  return res;
}

const latOfY = (py, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * py) / (256 * 2 ** z)))) * 180) / Math.PI;
const lonOfX = (px, z) => (px / (256 * 2 ** z)) * 360 - 180;

/** Stitch GIBS tiles covering global pixel window (x0, y0, w, h) at zoom z. */
async function mosaic(urlOf, z, x0, y0, w, h) {
  const tx0 = Math.floor(x0 / 256), ty0 = Math.floor(y0 / 256);
  const tx1 = Math.floor((x0 + w - 1) / 256), ty1 = Math.floor((y0 + h - 1) / 256);
  const jobs = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) jobs.push({ tx, ty });
  const bufs = await pool(jobs, 8, ({ tx, ty }) => tile(urlOf(z, tx, ty)));
  const comps = [];
  for (let k = 0; k < jobs.length; k++) {
    if (!bufs[k]) continue;
    const png = await sharp(bufs[k]).resize(256, 256).png().toBuffer();
    comps.push({ input: png, left: (jobs[k].tx - tx0) * 256, top: (jobs[k].ty - ty0) * 256 });
  }
  const W = (tx1 - tx0 + 1) * 256, H = (ty1 - ty0 + 1) * 256;
  const img = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(comps).png().toBuffer();
  const raw = await sharp(img).extract({ left: Math.round(x0 - tx0 * 256), top: Math.round(y0 - ty0 * 256), width: w, height: h }).png().toBuffer();
  return { png: raw, found: comps.length, total: jobs.length };
}

/** Share of a picture that is cloud or missing (0 = perfectly clear). */
async function murk(png, { cx = 0.5, cy = 0.5, r = 0.5 } = {}) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let n = 0, bad = 0;
  const x0 = Math.floor(info.width * (cx - r)), x1 = Math.ceil(info.width * (cx + r));
  const y0 = Math.floor(info.height * (cy - r)), y1 = Math.ceil(info.height * (cy + r));
  for (let y = Math.max(0, y0); y < Math.min(info.height, y1); y += 2) for (let x = Math.max(0, x0); x < Math.min(info.width, x1); x += 2) {
    const i = (y * info.width + x) * 4;
    const R = data[i], G = data[i + 1], B = data[i + 2], A = data[i + 3];
    n++;
    if (A < 20 || R + G + B < 12) { bad++; continue; }
    const mn = Math.min(R, G, B), mx = Math.max(R, G, B);
    if (mn > 150 && mx - mn < 50) bad++;
  }
  return n ? bad / n : 1;
}

const VIIRS = [
  { id: 'NOAA20', label: 'NOAA-20 VIIRS' },
  { id: 'NOAA21', label: 'NOAA-21 VIIRS' },
  { id: 'SNPP', label: 'Suomi NPP VIIRS' },
];
const viirsUrl = (sat, kind, date) => (z, x, y) =>
  `${GIBS}/VIIRS_${sat}_CorrectedReflectance_${kind}/default/${date}/GoogleMapsCompatible_Level9/${z}/${y}/${x}.jpg`;
const HLS = [
  { id: 'HLS_S30_Nadir_BRDF_Adjusted_Reflectance', label: 'Sentinel-2 (HLS, 30 m)' },
  { id: 'HLS_L30_Nadir_BRDF_Adjusted_Reflectance', label: 'Landsat (HLS, 30 m)' },
];
const hlsUrl = (layer, date) => (z, x, y) => `${GIBS}/${layer}/default/${date}/GoogleMapsCompatible_Level12/${z}/${y}/${x}.jpg`;

function windowAround(lat, lon, z, w, h) {
  const [tx, ty] = tileXY(lat, lon, z);
  const x0 = Math.round(tx * 256 - w / 2), y0 = Math.round(ty * 256 - h / 2);
  return { x0, y0, w, h, bounds: [[latOfY(y0 + h, z), lonOfX(x0, z)], [latOfY(y0, z), lonOfX(x0 + w, z)]] };
}

/** The clearest recent pass over a point, searching satellites × dates by a probe window. */
async function clearest(cands, z, lat, lon, probe) {
  const win = windowAround(lat, lon, z, probe, probe);
  const scored = await pool(cands, 3, async (cd) => {
    const m = await mosaic(cd.url, z, win.x0, win.y0, win.w, win.h);
    if (!m.found) return { ...cd, score: 9 };
    const core = await murk(m.png, { r: 0.22 }), all = await murk(m.png);
    return { ...cd, core, all, score: core * 0.7 + all * 0.3 + cd.age * 0.012 };
  });
  scored.sort((a, b) => a.score - b.score);
  return scored[0]?.score < 0.9 ? scored[0] : null;
}

async function jpeg(png, file, q = 82) {
  const buf = await sharp(png).flatten({ background: '#0b2531' }).jpeg({ quality: q, mozjpeg: true }).toBuffer();
  await writeFile(join(out, 'sat', file), buf);
  return buf.length;
}

async function snapshotImagery() {
  await mkdir(join(out, 'sat'), { recursive: true });
  const manifest = { at: Date.now(), hero: {}, locs: {} };

  // Hero drape: NASA Blue Marble Next Generation, cropped to the 3D scene's box.
  const bm = (z, x, y) => `${GIBS}/BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/${z}/${y}/${x}.jpeg`;
  for (const z of [6, 7]) {
    const [x0, y0] = tileXY(HERO_BOX.n, HERO_BOX.w, z), [x1, y1] = tileXY(HERO_BOX.s, HERO_BOX.e, z);
    const m = await mosaic(bm, z, Math.round(x0 * 256), Math.round(y0 * 256), Math.round((x1 - x0) * 256), Math.round((y1 - y0) * 256));
    const size = await jpeg(m.png, `hero-${z}.jpg`, z === 6 ? 84 : 80);
    manifest.hero[z] = `sat/hero-${z}.jpg`;
    console.log(`hero z${z}: ${m.found}/${m.total} tiles, ${(size / 1024).toFixed(0)} KB`);
  }

  const now = Date.now();
  for (const { key, c } of LOCS) {
    const entry = { lat: c.lat, lon: c.lon };
    // Daily VIIRS pass (true colour + SWIR/NIR false colour), clearest of the past week.
    const vc = [];
    for (let back = 0; back <= 6; back++) for (const s of VIIRS) {
      const date = ymd(now - back * DAY);
      vc.push({ sat: s, date, age: back, url: viirsUrl(s.id, 'TrueColor', date) });
    }
    const v = await clearest(vc, 9, c.lat, c.lon, 384);
    if (v) {
      const win = windowAround(c.lat, c.lon, 9, 1024, 1024);
      const t = await mosaic(v.url, 9, win.x0, win.y0, 1024, 1024);
      const n = await mosaic(viirsUrl(v.sat.id, 'BandsM11-I2-I1', v.date), 9, win.x0, win.y0, 1024, 1024);
      const card = windowAround(c.lat, c.lon, 9, 1120, 440);
      const cm = await mosaic(v.url, 9, card.x0, card.y0, 1120, 440);
      await jpeg(t.png, `${key}-true.jpg`); await jpeg(n.png, `${key}-nir.jpg`); await jpeg(cm.png, `${key}-card.jpg`, 80);
      entry.true = { file: `sat/${key}-true.jpg`, date: v.date, by: v.sat.label, bounds: win.bounds };
      entry.nir = { file: `sat/${key}-nir.jpg`, date: v.date, by: v.sat.label, bounds: win.bounds };
      entry.card = { file: `sat/${key}-card.jpg`, date: v.date, by: v.sat.label };
      console.log(`${key} daily: ${v.sat.label} ${v.date} (core ${(v.core * 100).toFixed(0)}% cloud/missing)`);

      // NOAA/USF 7-day floating-algae detections around the beach, drawn as the app draws them.
      try {
        const half = 0.75, url = 'https://cwcgom.aoml.noaa.gov/erddap/griddap/noaa_aoml_atlantic_oceanwatch_AFAI_7D.json?AFAI[(last)]' +
          `[(${(c.lat - half).toFixed(2)}):(${(c.lat + half).toFixed(2)})][(${(c.lon - half).toFixed(2)}):(${(c.lon + half).toFixed(2)})]`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(String(res.status));
        const pic = afaiPicture((await res.json()).table, 'AFAI');
        const png = await sharp(Buffer.from(pic.data.buffer), { raw: { width: pic.width, height: pic.height, channels: 4 } }).png().toBuffer();
        await writeFile(join(out, 'sat', `${key}-afai.png`), png);
        entry.afai = { file: `sat/${key}-afai.png`, bounds: pic.bounds, date: pic.date, hits: pic.hits };
        console.log(`${key} afai overlay: ${pic.width}×${pic.height}, ${pic.hits} cells flagged, to ${pic.date}`);
      } catch (e2) { console.warn(`  ${key} afai overlay: ${e2.message}`); }
    } else console.warn(`${key} daily: no usable pass this week`);

    // 30 m Harmonized Landsat–Sentinel-2: clearest pass of the past 40 days.
    const hc = [];
    for (let back = 1; back <= 40; back++) for (const L of HLS) {
      const date = ymd(now - back * DAY);
      hc.push({ sat: L, date, age: back / 6, url: hlsUrl(L.id, date) });
    }
    const hp = await clearest(hc, 12, c.lat, c.lon, 256);
    if (hp) {
      const win = windowAround(c.lat, c.lon, 12, 1280, 1280);
      const m = await mosaic(hp.url, 12, win.x0, win.y0, 1280, 1280);
      const size = await jpeg(m.png, `${key}-hls.jpg`, 84);
      entry.hls = { file: `sat/${key}-hls.jpg`, date: hp.date, by: hp.sat.label, bounds: win.bounds };
      console.log(`${key} 30 m: ${hp.sat.label} ${hp.date} (core ${(hp.core * 100).toFixed(0)}% cloud/missing), ${(size / 1024).toFixed(0)} KB`);
    } else console.warn(`${key} 30 m: no usable pass`);
    manifest.locs[key] = entry;
  }
  await writeFile(join(out, 'sat', 'manifest.json'), JSON.stringify(manifest, null, 1));
  console.log('sat/manifest.json written');
}

await mkdir(out, { recursive: true });
if (only !== 'sat') await snapshotData();
if (only !== 'data') await snapshotImagery();
