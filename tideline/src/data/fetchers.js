// Live data: Open-Meteo weather + marine forecasts and NOAA/USF satellite
// sargassum detections (AFAI) from the AOML ERDDAP server. Every call has a
// timeout and a short localStorage cache; callers fall back to modelled data.
import { offset } from '../lib/geo.js';

const TTL = 20 * 60 * 1000;

// A copy served where the APIs are unreachable (a sandboxed preview) ships
// snapshot.json: every response the app asks for, fetched when it was built.
// Normal builds have none. Data from it is flagged so the page can say so.
let snapP = null;
export function snapshot() {
  if (!snapP) {
    snapP = fetch('./snapshot.json').then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.urls ? j : null)).catch(() => null);
  }
  return snapP;
}

async function getJSON(url, opts) {
  // Only a copy that cannot reach the APIs ships a snapshot, so use it first there.
  const snap = await snapshot();
  const json = snap?.urls[url];
  if (json) return { json, at: snap.at, cached: false, snap: true };
  return getLive(url, opts);
}

async function getLive(url, { timeout = 14000, ttl = TTL } = {}) {
  const key = 'tideline.c.' + url;
  try {
    const hit = JSON.parse(localStorage.getItem(key) || 'null');
    if (hit && Date.now() - hit.at < ttl) return { json: hit.json, at: hit.at, cached: true };
  } catch { /* storage unavailable or corrupt */ }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const json = await res.json();
    const at = Date.now();
    try { localStorage.setItem(key, JSON.stringify({ at, json })); } catch { /* quota */ }
    return { json, at, cached: false };
  } finally {
    clearTimeout(timer);
  }
}

export function clearCache() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('tideline.c.')) localStorage.removeItem(k);
  } catch { /* ignore */ }
}

const WX_HOURLY = 'temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,precipitation_probability,weather_code,is_day';
const MARINE_HOURLY = 'wave_height,wave_direction,wave_period,swell_wave_height,ocean_current_velocity,ocean_current_direction,sea_surface_temperature,sea_level_height_msl';

export const weatherUrl = (lat, lon) => `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}` +
  `&hourly=${WX_HOURLY}&daily=sunrise,sunset,uv_index_max&timezone=auto&timeformat=unixtime&past_days=2&forecast_days=7&wind_speed_unit=kmh`;
export const marineUrl = (lat, lon) => `https://marine-api.open-meteo.com/v1/marine?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}` +
  `&hourly=${MARINE_HOURLY}&timezone=auto&timeformat=unixtime&past_days=2&forecast_days=7`;

export async function fetchWeather(lat, lon) {
  const { json, at, snap } = await getJSON(weatherUrl(lat, lon));
  const h = json.hourly;
  if (!h || !h.time) throw new Error('weather: no hourly data');
  return {
    at, snap,
    hours: h.time.map((t, i) => ({
      t: t * 1000,
      windSpd: h.wind_speed_10m[i], windDir: h.wind_direction_10m[i], gust: h.wind_gusts_10m[i],
      temp: h.temperature_2m[i], cloud: h.cloud_cover[i], precip: h.precipitation_probability?.[i] ?? null,
      code: h.weather_code[i], isDay: h.is_day[i],
    })),
    daily: (json.daily?.time || []).map((t, i) => ({
      t: t * 1000, sunrise: json.daily.sunrise[i] * 1000, sunset: json.daily.sunset[i] * 1000, uv: json.daily.uv_index_max?.[i],
    })),
  };
}

export async function fetchMarine(lat, lon) {
  const { json, at, snap } = await getJSON(marineUrl(lat, lon));
  const h = json.hourly;
  if (!h || !h.time) throw new Error('marine: no hourly data');
  const valid = h.wave_height.filter((v) => v != null).length;
  if (valid < h.time.length * 0.5) throw new Error('marine: grid cell is land');
  return {
    at, snap,
    hours: h.time.map((t, i) => ({
      t: t * 1000,
      wave: h.wave_height[i], waveDir: h.wave_direction[i], wavePer: h.wave_period[i], swell: h.swell_wave_height?.[i],
      curSpd: h.ocean_current_velocity?.[i], curDir: h.ocean_current_direction?.[i],
      sst: h.sea_surface_temperature?.[i], sea: h.sea_level_height_msl?.[i],
    })),
  };
}

// --- NOAA AOML ERDDAP: 7-day cumulative AFAI (USF) ------------------------

const ERDDAP = 'https://cwcgom.aoml.noaa.gov/erddap';
const AFAI_ID = 'noaa_aoml_atlantic_oceanwatch_AFAI_7D';
let afaiMeta = null;

async function afaiInfo() {
  if (afaiMeta) return afaiMeta;
  const { json } = await getJSON(`${ERDDAP}/info/${AFAI_ID}/index.json`, { ttl: 6 * 3600 * 1000 });
  const cols = json.table.columnNames;
  const rows = json.table.rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])));
  const dims = rows.filter((r) => r['Row Type'] === 'dimension').map((r) => r['Variable Name']);
  const vars = rows.filter((r) => r['Row Type'] === 'variable').map((r) => r['Variable Name']);
  const variable = vars.find((v) => /afai/i.test(v)) || vars[0];
  const end = rows.find((r) => r['Attribute Name'] === 'time_coverage_end')?.Value || null;
  afaiMeta = { dims, variable, end };
  return afaiMeta;
}

/**
 * Fraction of clear-sky ocean pixels flagged as floating algae in a box
 * upstream (offshore) of the beach. Returns null when unavailable.
 */
export async function fetchAfai(lat, lon, facing) {
  const meta = await afaiInfo();
  const [clat, clon] = offset(lat, lon, facing, 28);
  const half = 0.24;
  const la = [clat - half, clat + half], lo = [clon - half, clon + half];
  const sel = (latOrder) => meta.dims.map((d) => {
    if (/time/i.test(d)) return '[(last)]';
    if (/lat/i.test(d)) return `[(${latOrder[0].toFixed(3)}):(${latOrder[1].toFixed(3)})]`;
    if (/lon/i.test(d)) return `[(${lo[0].toFixed(3)}):(${lo[1].toFixed(3)})]`;
    return '[0]';
  }).join('');
  let res;
  try {
    res = await getJSON(`${ERDDAP}/griddap/${AFAI_ID}.json?${meta.variable}${sel(la)}`, { ttl: 3 * 3600 * 1000 });
  } catch {
    res = await getJSON(`${ERDDAP}/griddap/${AFAI_ID}.json?${meta.variable}${sel([la[1], la[0]])}`, { ttl: 3 * 3600 * 1000 });
  }
  const t = res.json.table;
  const vi = t.columnNames.indexOf(meta.variable);
  const ti = t.columnNames.indexOf('time');
  const vals = t.rows.map((r) => r[vi]).filter((v) => v != null && Number.isFinite(v));
  if (!t.rows.length) return null;
  const abs = vals.map(Math.abs).sort((a, b) => a - b);
  const p90 = abs[Math.floor(abs.length * 0.9)] || 0;
  const thr = p90 > 0.05 ? 1.79 : 0.000179; // product in reflectance or ×10⁴ units
  const hits = vals.filter((v) => v > thr).length;
  return {
    fraction: vals.length ? hits / vals.length : 0,
    valid: vals.length / t.rows.length,
    pixels: t.rows.length,
    hits,
    snap: !!res.snap,
    date: ti >= 0 ? t.rows[0][ti] : meta.end,
    box: { s: la[0], n: la[1], w: lo[0], e: lo[1] },
  };
}

/**
 * The 7-day AFAI grid over a box around a point, for the map overlay:
 * cells flagged as floating algae, as an RGBA picture in plate carrée.
 */
export async function fetchAfaiGrid(lat, lon, half = 0.75) {
  const meta = await afaiInfo();
  const la = [lat - half, lat + half], lo = [lon - half, lon + half];
  const sel = (a) => meta.dims.map((d) => {
    if (/time/i.test(d)) return '[(last)]';
    if (/lat/i.test(d)) return `[(${a[0].toFixed(2)}):(${a[1].toFixed(2)})]`;
    if (/lon/i.test(d)) return `[(${lo[0].toFixed(2)}):(${lo[1].toFixed(2)})]`;
    return '[0]';
  }).join('');
  let res;
  try { res = await getJSON(`${ERDDAP}/griddap/${AFAI_ID}.json?${meta.variable}${sel(la)}`, { ttl: 3 * 3600 * 1000 }); }
  catch { res = await getJSON(`${ERDDAP}/griddap/${AFAI_ID}.json?${meta.variable}${sel([la[1], la[0]])}`, { ttl: 3 * 3600 * 1000 }); }
  return afaiPicture(res.json.table, meta.variable);
}

/** Pure: ERDDAP table -> { width, height, data (RGBA), bounds, date, hits }. Shared with the build script. */
export function afaiPicture(t, variable = 'AFAI') {
  const vi = t.columnNames.indexOf(variable), ti = t.columnNames.indexOf('time');
  const lai = t.columnNames.findIndex((c) => /lat/i.test(c)), loi = t.columnNames.findIndex((c) => /lon/i.test(c));
  const lats = [...new Set(t.rows.map((r) => r[lai]))].sort((a, b) => b - a);
  const lons = [...new Set(t.rows.map((r) => r[loi]))].sort((a, b) => a - b);
  const W = lons.length, H = lats.length;
  const li = new Map(lats.map((v, i) => [v, i])), oi = new Map(lons.map((v, i) => [v, i]));
  const vals = t.rows.map((r) => r[vi]).filter((v) => v != null && Number.isFinite(v));
  const abs = vals.map(Math.abs).sort((a, b) => a - b);
  const p90 = abs[Math.floor(abs.length * 0.9)] || 0;
  const thr = p90 > 0.05 ? 1.79 : 0.000179;
  const data = new Uint8ClampedArray(W * H * 4);
  let hits = 0;
  for (const r of t.rows) {
    const v = r[vi];
    const k = (li.get(r[lai]) * W + oi.get(r[loi])) * 4;
    if (v == null || !Number.isFinite(v) || v <= thr) continue; // clear water, cloud or land

    hits++;
    const a = Math.min(1, 0.55 + (0.45 * (v - thr)) / (thr * 4));
    data.set([214, 140, 34, Math.round(a * 255)], k);
  }
  const dy = H > 1 ? Math.abs(lats[0] - lats[1]) / 2 : 0, dx = W > 1 ? Math.abs(lons[1] - lons[0]) / 2 : 0;
  return {
    width: W, height: H, data, hits, snap: false,
    bounds: [[lats[H - 1] - dy, lons[0] - dx], [lats[0] + dy, lons[W - 1] + dx]],
    date: ti >= 0 ? t.rows[0][ti] : null,
  };
}
