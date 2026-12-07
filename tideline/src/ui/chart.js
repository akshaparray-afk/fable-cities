// Seven-day outlook chart: beaching index as a filled curve coloured by the
// semáforo, onshore wind as a line on its own axis, wave height as bars, night
// shaded. Hover reads any hour; click moves the whole dashboard to it.
import { LEVELS, levelOf } from '../config.js';
import { state, site, now, setTime } from '../data/store.js';
import { fmtSpeed, fmtHeight, fmtDayTime, fmtDay, fmtTime, dayKey, units } from '../lib/format.js';

let el, tip, svg;
let geom = null;

export function initChart(root) {
  el = root;
  svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  tip = document.createElement('div');
  tip.className = 'tip'; tip.hidden = true;
  el.append(svg, tip);
  const chartRO = new ResizeObserver(() => draw());
  chartRO.observe(el);
  el.addEventListener('pointermove', (e) => hover(e));
  el.addEventListener('pointerleave', () => { tip.hidden = true; svg.querySelector('.xh')?.setAttribute('opacity', 0); });
  el.addEventListener('click', (e) => { const h = pick(e); if (h) setTime(h.t); });
}

function pick(e) {
  if (!geom) return null;
  const r = el.getBoundingClientRect();
  const x = e.clientX - r.left;
  if (x < geom.L || x > geom.W - geom.R) return null;
  const t = geom.x2t(x);
  return geom.hours.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
}

function hover(e) {
  const h = pick(e);
  if (!h) return;
  const s = site();
  const x = geom.t2x(h.t);
  tip.hidden = false;
  tip.style.left = `${Math.min(Math.max(x, 90), geom.W - 90)}px`;
  tip.style.top = `${geom.y(h.score) - 12}px`;
  tip.innerHTML = `<b>${fmtDayTime(h.t, s.tz)}</b> · <span style="color:${h.level.color}">${h.level.name} ${Math.round(h.score)}</span><br>
    Wind ${fmtSpeed(h.windSpd)} ${h.onWind >= 0 ? 'onshore' : 'offshore'} · Waves ${fmtHeight(h.wave)}`;
  const xh = svg.querySelector('.xh');
  if (xh) { xh.setAttribute('x1', x); xh.setAttribute('x2', x); xh.setAttribute('opacity', 1); }
}

export function draw() {
  const d = state.data[state.siteId];
  if (!el || !d) return;
  const s = site();
  const W = el.clientWidth, H = el.clientHeight;
  if (!W || !H) return;
  const narrow = W < 520;
  const L = narrow ? 30 : 38, R = narrow ? 34 : 50, T = 26, B = 58;
  const startDay = dayKey(Date.now(), s.tz);
  const hours = d.hours.filter((h) => dayKey(h.t, s.tz) >= startDay).slice(0, 24 * 7);
  if (hours.length < 2) return;
  const t0 = hours[0].t, t1 = hours[hours.length - 1].t;
  const t2x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const x2t = (x) => t0 + ((x - L) / (W - L - R)) * (t1 - t0);
  const pH = H - T - B;
  const y = (v) => T + pH * (1 - v / 100);
  const wMax = Math.max(30, ...hours.map((h) => Math.abs(h.onWind))) * 1.1;
  const yw = (v) => T + pH * (0.5 - v / (2 * wMax));
  const waveMax = Math.max(2, ...hours.map((h) => h.wave || 0));
  geom = { W, H, L, R, t2x, x2t, y, hours };

  let night = '';
  const dl = d.daily.filter((x) => x.sunrise && x.sunset).sort((a, b) => a.sunrise - b.sunrise);
  const nights = dl.map((x, i) => [i ? dl[i - 1].sunset : x.sunrise - 12 * 3600000, x.sunrise]);
  if (dl.length) nights.push([dl[dl.length - 1].sunset, dl[dl.length - 1].sunset + 13 * 3600000]);
  for (const [a, b] of nights) {
    const xa = Math.max(L, t2x(a)), xb = Math.min(W - R, t2x(b));
    if (xb > xa) night += `<rect x="${xa.toFixed(1)}" y="${T}" width="${(xb - xa).toFixed(1)}" height="${pH}" fill="#000" opacity=".24"/>`;
  }
  const stops = [];
  for (let i = 0; i < hours.length; i += 3) {
    stops.push(`<stop offset="${((t2x(hours[i].t) - L) / (W - L - R)).toFixed(4)}" stop-color="${hours[i].level.color}"/>`);
  }
  const line = hours.map((h, i) => `${i ? 'L' : 'M'}${t2x(h.t).toFixed(1)},${y(h.score).toFixed(1)}`).join('');
  const area = `${line}L${t2x(t1)},${y(0)}L${t2x(t0)},${y(0)}Z`;
  const wline = hours.map((h, i) => `${i ? 'L' : 'M'}${t2x(h.t).toFixed(1)},${yw(h.onWind).toFixed(1)}`).join('');
  const bw = Math.max(1, (W - L - R) / hours.length - 0.6);
  const bars = hours.filter((_, i) => i % 2 === 0).map((h) => {
    const bh = ((h.wave || 0) / waveMax) * 26;
    return `<rect x="${(t2x(h.t) - bw).toFixed(1)}" y="${(H - B + 40 - bh).toFixed(1)}" width="${(bw * 2 - 0.6).toFixed(1)}" height="${bh.toFixed(1)}" fill="#6fb7ff" opacity=".3" rx="1"/>`;
  }).join('');
  const grid = [0, 25, 50, 75, 100].map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#ffffff" stroke-opacity="${v ? 0.06 : 0.16}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('');
  const thr = LEVELS.slice(0, -1).map((l) => `<line x1="${L}" x2="${W - R}" y1="${y(l.max)}" y2="${y(l.max)}" stroke="${l.color}" stroke-opacity=".28" stroke-dasharray="2 4"/>`).join('');
  const wTicks = [-1, 0, 1].map((k) => {
    const v = Math.round((k * wMax * 0.8) / 5) * 5;
    const lab = units.imperial ? Math.round(v / 1.852) : v;
    return `<text x="${W - R + 8}" y="${yw(v) + 4}" fill="#e0a43a">${lab > 0 ? '+' : ''}${lab}</text>`;
  }).join('') + `<text x="${W - R + 8}" y="${T - 10}" fill="#e0a43a">${units.imperial ? 'kn' : 'km/h'}</text>`;
  let days = '';
  const seen = new Set();
  for (const h of hours) {
    const k = dayKey(h.t, s.tz);
    if (seen.has(k)) continue;
    seen.add(k);
    const x = t2x(h.t);
    days += `<line x1="${x}" x2="${x}" y1="${T}" y2="${H - B}" stroke="#fff" stroke-opacity=".08"/>`;
    const noon = h.t + 12 * 3600000;
    if (noon < t1) days += `<text x="${t2x(noon)}" y="${T - 10}" text-anchor="middle" fill="#e8f4f1">${k === startDay ? 'Today' : fmtDay(h.t, s.tz)}</text>`;
  }
  const nx = t2x(Math.min(Math.max(Date.now(), t0), t1));
  const sx = t2x(Math.min(Math.max(now(), t0), t1));
  const sel = state.t ? `<line x1="${sx}" x2="${sx}" y1="${T}" y2="${H - B}" stroke="#2ad4c4" stroke-width="2"/><circle cx="${sx}" cy="${y(hours.reduce((a, b) => (Math.abs(b.t - now()) < Math.abs(a.t - now()) ? b : a)).score)}" r="5" fill="#2ad4c4" stroke="#05191d" stroke-width="2"/>` : '';
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `
    <defs><linearGradient id="lvgrad" x1="${L}" y1="0" x2="${W - R}" y2="0" gradientUnits="userSpaceOnUse">${stops.join('')}</linearGradient>
      <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity=".08"/></linearGradient>
      <mask id="fm"><rect x="0" y="0" width="${W}" height="${H}" fill="url(#fade)"/></mask></defs>
    ${night}${grid}${thr}${days}
    <path d="${area}" fill="url(#lvgrad)" mask="url(#fm)"/>
    <path d="${line}" fill="none" stroke="url(#lvgrad)" stroke-width="2.5" stroke-linejoin="round"/>
    <line x1="${L}" x2="${W - R}" y1="${yw(0)}" y2="${yw(0)}" stroke="#e0a43a" stroke-opacity=".25"/>
    <path d="${wline}" fill="none" stroke="#e0a43a" stroke-width="1.6" stroke-opacity=".9"/>
    ${wTicks}${bars}
    <text x="${L}" y="${H - 4}">Waves, peak ${fmtHeight(waveMax)}</text>
    <line x1="${nx}" x2="${nx}" y1="${T}" y2="${H - B}" stroke="#e8f4f1" stroke-opacity=".7" stroke-dasharray="3 3"/>
    <text x="${nx + 5}" y="${T + 14}" fill="#e8f4f1">Now ${fmtTime(Date.now(), s.tz)}</text>
    ${sel}
    <line class="xh" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="#fff" stroke-opacity=".35" opacity="0"/>`;
  const peak = hours.reduce((a, b) => (b.score > a.score ? b : a));
  document.getElementById('chart-title').textContent = peak.score < 12
    ? `${s.name} stays very low all week`
    : `${s.name} peaks ${levelOf(peak.score).name.toLowerCase()} ${fmtDay(peak.t, s.tz)} ${fmtTime(peak.t, s.tz)}`;
}
