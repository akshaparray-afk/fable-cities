// App state and the loader that merges live feeds with fallbacks.
import { SITES, siteCoords } from '../config.js';
import { fetchWeather, fetchMarine, fetchAfai, snapshot } from './fetchers.js';
import { synthWeather } from './synthetic.js';
import { runModel, hourAt } from './model.js';
import { offset } from '../lib/geo.js';

const listeners = new Map();
export function on(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(fn); }
export function emit(ev, data) { for (const fn of listeners.get(ev) || []) { try { fn(data); } catch (e) { console.error(ev, e); } } }

let saved = {};
try { saved = JSON.parse(localStorage.getItem('tideline.state') || '{}'); } catch { /* ignore */ }

export const state = {
  siteId: SITES.some((s) => s.id === location.hash.slice(1)) ? location.hash.slice(1) : (saved.siteId || 'tulum'),
  variants: { hilton: 'allinc', tulum: 'conrad', ...(saved.variants || {}) },
  snapAt: null,       // when the bundled snapshot was fetched, if it is in use
  t: null,            // null = live "now"; otherwise a forecast timestamp (ms)
  data: {},           // siteId -> { coords, hours, daily, days, afai, src }
  status: { wx: 'pending', marine: 'pending', afai: 'pending', imagery: 'pending' },
  loadedAt: null,
};

function persist() {
  try { localStorage.setItem('tideline.state', JSON.stringify({ siteId: state.siteId, variants: state.variants })); } catch { /* ignore */ }
}

export const site = (id = state.siteId) => SITES.find((s) => s.id === id);
export const coordsOf = (s) => siteCoords(s, state.variants[s.id]);
export const now = () => state.t ?? Date.now();
export function current(id = state.siteId) {
  const d = state.data[id];
  return d ? hourAt(d.hours, now()) : null;
}

export function selectSite(id, { scroll = false } = {}) {
  if (!SITES.some((s) => s.id === id)) return;
  state.siteId = id; persist();
  if (location.hash.slice(1) !== id) history.replaceState(null, '', '#' + id);
  emit('site', { id, scroll });
}
export function setTime(ms) {
  const n = Date.now();
  state.t = ms == null || Math.abs(ms - n) < 20 * 60000 ? null : ms;
  emit('time', now());
}
export async function setVariant(siteId, variantId) {
  state.variants[siteId] = variantId; persist();
  await loadSite(site(siteId));
  emit('data', state);
}

async function loadSite(s) {
  const c = coordsOf(s);
  const [slat, slon] = offset(c.lat, c.lon, c.facing, 6);
  const src = {};
  const [wx, mar, af] = await Promise.allSettled([fetchWeather(c.lat, c.lon), fetchMarine(slat, slon), fetchAfai(c.lat, c.lon, c.facing)]);
  const synth = synthWeather(s, c);
  let hours, daily;
  if (wx.status === 'fulfilled') {
    src.wx = wx.value.snap ? 'snap' : 'live'; daily = wx.value.daily;
    hours = wx.value.hours.map((h) => ({ ...h }));
  } else {
    src.wx = 'model'; daily = synth.daily;
    hours = synth.hours.map((h) => ({ t: h.t, windSpd: h.windSpd, windDir: h.windDir, gust: h.gust, temp: h.temp, cloud: h.cloud, precip: h.precip, code: h.code, isDay: h.isDay }));
    console.warn(`[tideline] weather for ${s.id} unavailable, using offline estimate:`, wx.reason?.message);
  }
  const marine = mar.status === 'fulfilled' ? mar.value.hours : null;
  src.marine = marine ? (mar.value.snap ? 'snap' : 'live') : 'model';
  if (!marine) console.warn(`[tideline] marine for ${s.id} unavailable, using offline estimate:`, mar.reason?.message);
  const mh = marine || synth.hours;
  for (const h of hours) {
    const m = hourAt(mh, h.t);
    const fb = hourAt(synth.hours, h.t);
    for (const k of ['wave', 'waveDir', 'wavePer', 'swell', 'curSpd', 'curDir', 'sst', 'sea']) h[k] = m[k] ?? fb[k];
  }
  const afai = af.status === 'fulfilled' ? af.value : null;
  src.afai = afai && afai.valid > 0.1 ? (afai.snap ? 'snap' : 'live') : (afai ? 'cloudy' : 'none');
  if (!afai) console.warn(`[tideline] AFAI for ${s.id} unavailable:`, af.reason?.message);
  const days = runModel(s, c, { hours }, afai);
  state.data[s.id] = { coords: c, sea: [slat, slon], hours, daily, days, afai, src };
}

function rollup(key) {
  const vals = SITES.map((s) => state.data[s.id]?.src?.[key]);
  if (vals.every((v) => v === 'live')) return 'live';
  if (vals.every((v) => v === 'live' || v === 'snap')) return 'snap';
  if (vals.some((v) => v === 'live' || v === 'snap')) return 'partial';
  if (key === 'afai' && vals.some((v) => v === 'cloudy')) return 'cloudy';
  return key === 'afai' ? 'off' : 'model';
}

export async function loadAll() {
  emit('loading', true);
  await Promise.all(SITES.map((s) => loadSite(s).catch((e) => console.error('[tideline] load', s.id, e))));
  state.status.wx = rollup('wx');
  state.status.marine = rollup('marine');
  state.status.afai = rollup('afai');
  const usedSnap = SITES.some((s) => Object.values(state.data[s.id]?.src || {}).includes('snap'));
  state.snapAt = usedSnap ? (await snapshot())?.at ?? null : null;
  state.loadedAt = Date.now();
  emit('loading', false);
  emit('data', state);
}

export function setImagery(ok) {
  if (state.status.imagery === 'live' && !ok) return;
  state.status.imagery = ok ? 'live' : 'off';
  emit('status', state.status);
}
