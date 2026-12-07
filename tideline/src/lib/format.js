// Units and time formatting. All internal values are metric (km/h, m, °C).
import { compass } from './geo.js';

let imperial = false;
try { imperial = localStorage.getItem('tideline.units') === 'imperial'; } catch { /* storage unavailable */ }

export const units = {
  get imperial() { return imperial; },
  set(v) { imperial = !!v; try { localStorage.setItem('tideline.units', v ? 'imperial' : 'metric'); } catch { /* ignore */ } },
};

const nb = (s) => s.replace(/ /g, ' ');

export function fmtSpeed(kmh, digits = 0) {
  if (kmh == null || Number.isNaN(kmh)) return '–';
  return imperial ? nb(`${(kmh / 1.852).toFixed(digits)} kn`) : nb(`${kmh.toFixed(digits)} km/h`);
}
export function fmtHeight(m, digits = 1) {
  if (m == null || Number.isNaN(m)) return '–';
  return imperial ? nb(`${(m * 3.2808).toFixed(digits)} ft`) : nb(`${m.toFixed(digits)} m`);
}
export function fmtTemp(c) {
  if (c == null || Number.isNaN(c)) return '–';
  return imperial ? `${Math.round(c * 9 / 5 + 32)}°F` : `${Math.round(c)}°C`;
}
export function fmtDir(deg) {
  return deg == null || Number.isNaN(deg) ? '–' : compass(deg);
}

const cache = new Map();
function dtf(tz, opts) {
  const k = tz + JSON.stringify(opts);
  if (!cache.has(k)) cache.set(k, new Intl.DateTimeFormat('en-GB', { timeZone: tz, ...opts }));
  return cache.get(k);
}
export const fmtTime = (ms, tz) => dtf(tz, { hour: '2-digit', minute: '2-digit', hour12: false }).format(ms);
export const fmtDay = (ms, tz) => dtf(tz, { weekday: 'short' }).format(ms);
export const fmtDayDate = (ms, tz) => dtf(tz, { weekday: 'short', day: 'numeric', month: 'short' }).format(ms);
export const fmtDayTime = (ms, tz) => dtf(tz, { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(ms);
export const fmtDate = (ms, tz) => dtf(tz, { day: 'numeric', month: 'short', year: 'numeric' }).format(ms);

/** Local calendar parts for a timestamp in a time zone. */
export function localParts(ms, tz) {
  const p = dtf(tz, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(ms);
  const g = (t) => +p.find((x) => x.type === t).value;
  return { y: g('year'), m: g('month'), d: g('day'), h: g('hour') % 24 };
}
export function dayKey(ms, tz) {
  const { y, m, d } = localParts(ms, tz);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
export function ago(ms) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** UTC date string YYYY-MM-DD for GIBS (imagery dates are UTC days). */
export function utcDate(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}
