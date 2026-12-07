// Offline estimate of the hourly conditions at a beach, used only when the live
// forecast services cannot be reached. It reproduces the season's typical
// regime (trade winds, a winter "norte" front in the Mexican Caribbean, the
// Yucatán Current) with deterministic day-to-day variation. Always labelled.
import { rng, sunPosition, D2R } from '../lib/geo.js';

const HOUR = 3600000;

export function synthWeather(site, c, now = Date.now()) {
  const start = Math.floor(now / HOUR) * HOUR - 48 * HOUR;
  const seed = Math.floor(now / 86400000) * 31 + site.id.length * 977 + Math.round(c.lat * 100);
  const r = rng(seed);
  const mx = site.region === 'mx';
  const month = new Date(now).getUTCMonth();
  const winter = month >= 10 || month <= 2;
  const frontAt = start + (60 + r() * 70) * HOUR; // a cold front ~1–4 days out
  const ph = [r() * 6.28, r() * 6.28, r() * 6.28];
  const hours = [];
  const tzOff = mx ? -5 : -4;
  for (let i = 0; i < 24 * 9; i++) {
    const t = start + i * HOUR;
    const lh = (((t / HOUR + tzOff) % 24) + 24) % 24;
    const syn = Math.sin(i / 37 + ph[0]) * 0.6 + Math.sin(i / 17 + ph[1]) * 0.4;
    let dir = (mx ? 85 : 78) + syn * 18;
    let spd = (mx ? 17 : 22) + syn * 5 + 4 * Math.sin(((lh - 9) / 24) * 2 * Math.PI);
    if (mx && winter) {
      const dt = (t - frontAt) / HOUR;
      const f = Math.exp(-((dt - 14) ** 2) / 380);
      if (dt > -6) { dir = dir * (1 - f) + 8 * f; spd += 14 * f; }
    }
    const el = sunPosition(t, c.lat, c.lon).elevation;
    hours.push({
      t, windSpd: Math.max(3, spd), windDir: (dir + 360) % 360, gust: Math.max(6, spd * 1.45),
      temp: 25 + 3.2 * Math.sin(((lh - 9) / 24) * 2 * Math.PI) + (winter ? -0.8 : 1.5),
      cloud: Math.round(Math.max(5, Math.min(95, 35 + 30 * Math.sin(i / 11 + ph[2])))),
      precip: Math.round(Math.max(0, 25 * Math.sin(i / 13 + ph[1]))), code: 2, isDay: el > 0 ? 1 : 0,
      wave: (mx ? 1.0 : 1.4) + syn * 0.35 + (mx ? 0.35 : 0) * Math.max(0, Math.sin(i / 40)),
      waveDir: (dir + 6) % 360, wavePer: mx ? 6.5 : 8,
      curSpd: (mx ? (c.shelter < 0.9 ? 1.4 : 3.1) : 1.1) * (1 + 0.25 * Math.sin(i / 23 + ph[2])),
      curDir: mx ? 18 + 8 * Math.sin(i / 29) : 285, sst: mx ? (winter ? 26.9 : 29.6) : (winter ? 27.4 : 29.1),
      sea: 0.12 * Math.sin((t / HOUR) * 2 * Math.PI / 12.42) + 0.05 * Math.sin((t / HOUR) * 2 * Math.PI / 23.93),
    });
  }
  return { hours, daily: synthDaily(c, start) };
}

export function synthDaily(c, start) {
  const out = [];
  const day0 = Math.floor(start / 86400000) * 86400000;
  for (let d = 0; d < 10; d++) {
    const base = day0 + d * 86400000;
    let sunrise = null, sunset = null, prev = null;
    for (let m = 0; m <= 1440; m += 5) {
      const t = base + m * 60000;
      const el = sunPosition(t, c.lat, c.lon).elevation + 0.833;
      if (prev != null) {
        if (prev < 0 && el >= 0) sunrise = t;
        if (prev >= 0 && el < 0) sunset = t;
      }
      prev = el;
    }
    out.push({ t: base, sunrise, sunset, uv: 8 + Math.cos(c.lat * D2R) });
  }
  return out;
}
