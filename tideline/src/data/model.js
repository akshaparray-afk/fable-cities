// Tideline beaching index (0–100).
//
//   supply    A ∈ [0,1]  how much sargassum is offshore: satellite AFAI detections
//                        in a 50 km box upstream of the beach when available,
//                        otherwise monthly climatology × year factor.
//   transport T ∈ [0,1]  how hard wind, current and waves push it ashore:
//                        logistic of the onshore components.
//   instant   = 100 · A^0.72 · (0.2 + 0.8·T) · shelter
//   index     = 0.6 · instant + 0.4 · 18-hour exponential memory (wrack persists)
import { CLIMATOLOGY, YEAR_FACTOR, levelOf } from '../config.js';
import { angDiff, clamp, D2R } from '../lib/geo.js';
import { dayKey, localParts } from '../lib/format.js';

const W = { wind: 0.085, cur: 0.9, wave: 0.6, bias: -0.55 };

export function seasonal(region, ms, tz) {
  const { m, d } = localParts(ms, tz);
  const c = CLIMATOLOGY[region];
  const i = m - 1, f = (d - 15) / 30;
  const a = c[i], b = c[(i + (f >= 0 ? 1 : 11)) % 12];
  return clamp(a + (b - a) * Math.abs(f)) ;
}

export function supply(region, ms, tz, afai) {
  const clim = clamp(seasonal(region, ms, tz) * YEAR_FACTOR);
  if (afai && afai.valid > 0.1) {
    const sat = clamp(afai.fraction / 0.08) ** 0.7;
    return { A: clamp(0.65 * sat + 0.35 * clim), clim, sat, from: 'satellite' };
  }
  return { A: clim, clim, sat: null, from: 'climatology' };
}

export function drivers(h, facing) {
  const onWind = (h.windSpd ?? 0) * Math.cos(angDiff(h.windDir ?? 0, facing) * D2R);
  const onCur = (h.curSpd ?? 0) * Math.cos(angDiff(h.curDir ?? 0, facing + 180) * D2R);
  const waveOn = (h.wave ?? 0) * Math.max(0, Math.cos(angDiff(h.waveDir ?? facing, facing) * D2R));
  const parts = { wind: W.wind * onWind, cur: W.cur * onCur, wave: W.wave * waveOn };
  const x = parts.wind + parts.cur + parts.wave + W.bias;
  const T = 1 / (1 + Math.exp(-1.6 * x));
  return { onWind, onCur, waveOn, parts, T };
}

/** Annotates hours with drivers and index; returns daily summaries. */
export function runModel(site, coords, series, afai) {
  const shelter = coords.shelter ?? 1;
  const tz = site.tz;
  let ema = null, prevT = null;
  for (const h of series.hours) {
    const s = supply(site.region, h.t, tz, afai);
    const d = drivers(h, coords.facing);
    const instant = 100 * s.A ** 0.72 * (0.2 + 0.8 * d.T) * shelter;
    if (ema == null) ema = instant;
    else { const k = 1 - Math.exp(-(h.t - prevT) / (18 * 3600000)); ema += (instant - ema) * k; }
    prevT = h.t;
    h.A = s.A; h.supplyFrom = s.from; h.clim = s.clim; h.sat = s.sat;
    Object.assign(h, d);
    h.instant = instant;
    h.score = clamp(0.6 * instant + 0.4 * ema, 0, 100);
    h.level = levelOf(h.score);
  }
  // Daily summaries over daylight beach hours (07–18 local).
  const days = new Map();
  for (const h of series.hours) {
    const k = dayKey(h.t, tz);
    const lh = localParts(h.t, tz).h;
    if (!days.has(k)) days.set(k, { key: k, t: h.t, hours: [], all: [] });
    const D = days.get(k);
    D.all.push(h);
    if (lh >= 7 && lh <= 18) D.hours.push(h);
  }
  const out = [];
  for (const D of days.values()) {
    const hs = D.hours.length ? D.hours : D.all;
    const max = Math.max(...hs.map((h) => h.score));
    const mean = hs.reduce((s, h) => s + h.score, 0) / hs.length;
    const noon = hs[Math.floor(hs.length / 2)];
    out.push({ key: D.key, t: noon.t, max, mean, level: levelOf(max), noon, n: hs.length });
  }
  return out;
}

/** Hour record closest to time ms. */
export function hourAt(hours, ms) {
  let best = hours[0], bd = Infinity;
  for (const h of hours) { const d = Math.abs(h.t - ms); if (d < bd) { bd = d; best = h; } }
  return best;
}

export function wmoText(code) {
  if (code == null) return '';
  if (code === 0) return 'Clear';
  if (code <= 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code <= 48) return 'Fog';
  if (code <= 57) return 'Drizzle';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Showers';
  return 'Thunderstorms';
}
