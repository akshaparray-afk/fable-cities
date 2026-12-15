// Extracts Natural Earth land polygons (public domain, via world-atlas) for the
// Caribbean study area, clips them to a bounding box, simplifies them and writes
// src/data/coast.json — a compact array of rings in [lon, lat] used by the 3D
// hero (land mask) and as the offline fallback layer of the satellite map.
import { readFileSync, writeFileSync } from 'node:fs';
import { feature } from 'topojson-client';

const BBOX = { w: -98, e: -58, s: 8, n: 31 };
const TOL = 0.006; // degrees, Douglas–Peucker tolerance (~650 m)

const topo = JSON.parse(readFileSync(new URL('../node_modules/world-atlas/land-10m.json', import.meta.url)));
const land = feature(topo, topo.objects.land);

function clip(ring) {
  // Sutherland–Hodgman against the four bbox edges
  const edges = [
    (p) => p[0] >= BBOX.w, (p) => p[0] <= BBOX.e, (p) => p[1] >= BBOX.s, (p) => p[1] <= BBOX.n,
  ];
  const isect = [
    (a, b) => { const t = (BBOX.w - a[0]) / (b[0] - a[0]); return [BBOX.w, a[1] + t * (b[1] - a[1])]; },
    (a, b) => { const t = (BBOX.e - a[0]) / (b[0] - a[0]); return [BBOX.e, a[1] + t * (b[1] - a[1])]; },
    (a, b) => { const t = (BBOX.s - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), BBOX.s]; },
    (a, b) => { const t = (BBOX.n - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), BBOX.n]; },
  ];
  let out = ring;
  for (let k = 0; k < 4; k++) {
    const inp = out; out = [];
    if (!inp.length) break;
    for (let i = 0; i < inp.length; i++) {
      const cur = inp[i], prev = inp[(i + inp.length - 1) % inp.length];
      const ci = edges[k](cur), pi = edges[k](prev);
      if (ci) { if (!pi) out.push(isect[k](prev, cur)); out.push(cur); }
      else if (pi) out.push(isect[k](prev, cur));
    }
  }
  return out;
}

function dp(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let max = 0, idx = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1e-12;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len;
      if (d > max) { max = d; idx = i; }
    }
    if (max > tol && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const rings = [];
for (const f of land.features) {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const poly of polys) {
    const outer = poly[0];
    let minx = 180, maxx = -180, miny = 90, maxy = -90;
    for (const [x, y] of outer) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }
    if (maxx < BBOX.w || minx > BBOX.e || maxy < BBOX.s || miny > BBOX.n) continue;
    const area = (maxx - minx) * (maxy - miny);
    if (area < 0.0004) continue; // drop specks (< ~2 km across)
    let r = clip(outer.slice(0, -1));
    if (r.length < 3) continue;
    r = dp(r, TOL);
    if (r.length < 3) continue;
    rings.push(r.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]));
  }
}
const out = { bbox: [BBOX.w, BBOX.s, BBOX.e, BBOX.n], source: 'Natural Earth 1:10m land (public domain) via world-atlas', rings };
writeFileSync(new URL('../src/data/coast.json', import.meta.url), JSON.stringify(out));
console.log('rings', rings.length, 'points', rings.reduce((s, r) => s + r.length, 0), 'bytes', JSON.stringify(out).length);
