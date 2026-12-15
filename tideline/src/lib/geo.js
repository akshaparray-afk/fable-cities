// Small geodesy helpers: Web-Mercator, bearings, offsets and solar position.

export const D2R = Math.PI / 180;
export const R2D = 180 / Math.PI;

export function mercY(lat) {
  const s = Math.sin(lat * D2R);
  return 0.5 * Math.log((1 + s) / (1 - s)) * R2D; // in "degrees" so x/y share units
}
export function invMercY(y) {
  return (2 * Math.atan(Math.exp(y * D2R)) - Math.PI / 2) * R2D;
}

/** Point `km` kilometres from (lat, lon) along compass bearing `brg`. */
export function offset(lat, lon, brg, km) {
  const d = km / 111.32;
  return [lat + d * Math.cos(brg * D2R), lon + (d * Math.sin(brg * D2R)) / Math.cos(lat * D2R)];
}

/** Smallest signed angle a-b in degrees, in (-180, 180]. */
export function angDiff(a, b) {
  let d = ((a - b) % 360 + 540) % 360 - 180;
  return d === -180 ? 180 : d;
}

export function compass(deg) {
  const pts = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return pts[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

/** Solar elevation and azimuth (degrees) for a UTC time in ms. NOAA approximation. */
export function sunPosition(ms, lat, lon) {
  const d = ms / 86400000 + 2440587.5 - 2451545.0; // days since J2000
  const g = (357.529 + 0.98560028 * d) * D2R;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D2R;
  const e = (23.439 - 0.00000036 * d) * D2R;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const lst = (gmst * 15 + lon) * D2R;
  const ha = lst - ra;
  const la = lat * D2R;
  const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(ha));
  return { elevation: el * R2D, azimuth: (az * R2D + 360) % 360 };
}

/** Slippy-map tile coordinates (fractional) for lat/lon at zoom z. */
export function tileXY(lat, lon, z) {
  const n = 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const s = Math.sin(lat * D2R);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return [x, y];
}

/** Seeded PRNG (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
