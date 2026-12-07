// Seven-day outlook: the beaching index as a curve over semáforo-tinted fill,
// with onshore wind and wave height in their own strips on the same time axis.
// Night shaded. Hover reads any hour; click moves the whole dashboard to it.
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
  tip.innerHTML = `<b>${fmtDayTime(h.t, s.tz)}</b><br><span style="color:${h.level.ink}">${h.level.name}, index ${Math.round(h.score)}</span><br>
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
  const narrow = W < 560;
  // Three strips on one time axis: index (main), onshore wind, waves. Each keeps its own scale.
  const L = narrow ? 28 : 34, R = narrow ? 10 : 84, T = 26;
  const gap = 26, windH = narrow ? 60 : 70, waveH = 38;
  const iH = H - T - gap * 2 - windH - waveH - 4;
  const yW0 = T + iH + gap, yV0 = yW0 + windH + gap;
  const startDay = dayKey(Date.now(), s.tz);
  const hours = d.hours.filter((h) => dayKey(h.t, s.tz) >= startDay).slice(0, 24 * 7);
  if (hours.length < 2) return;
  const t0 = hours[0].t, t1 = hours[hours.length - 1].t;
  const t2x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const x2t = (x) => t0 + ((x - L) / (W - L - R)) * (t1 - t0);
  const y = (v) => T + iH * (1 - v / 100);
  const wMax = Math.max(30, ...hours.map((h) => Math.abs(h.onWind))) * 1.05;
  const yw = (v) => yW0 + windH * (0.5 - v / (2 * wMax));
  const waveMax = Math.max(2, ...hours.map((h) => h.wave || 0));
  geom = { W, H, L, R, t2x, x2t, y, hours };
  const P = (x) => x.toFixed(1);
  const INK = '#0c2a33', RULE = '#d8e1e1', MAG = '#b0306e';

  let night = '';
  const dl = d.daily.filter((x) => x.sunrise && x.sunset).sort((a, b) => a.sunrise - b.sunrise);
  const nights = dl.map((x, i) => [i ? dl[i - 1].sunset : x.sunrise - 12 * 3600000, x.sunrise]);
  if (dl.length) nights.push([dl[dl.length - 1].sunset, dl[dl.length - 1].sunset + 13 * 3600000]);
  for (const [a, b] of nights) {
    const xa = Math.max(L, t2x(a)), xb = Math.min(W - R, t2x(b));
    if (xb > xa) night += `<rect x="${P(xa)}" y="${T}" width="${P(xb - xa)}" height="${yV0 + waveH - T}" fill="${INK}" opacity=".045"/>`;
  }
  const stops = [];
  for (let i = 0; i < hours.length; i += 3) stops.push(`<stop offset="${((t2x(hours[i].t) - L) / (W - L - R)).toFixed(4)}" stop-color="${hours[i].level.color}"/>`);
  const line = hours.map((h, i) => `${i ? 'L' : 'M'}${P(t2x(h.t))},${P(y(h.score))}`).join('');
  const area = `${line}L${P(t2x(t1))},${P(y(0))}L${P(t2x(t0))},${P(y(0))}Z`;

  // index strip: thresholds named on the right, a light axis on the left
  const thr = LEVELS.slice(0, -1).map((l) => `<line x1="${L}" x2="${W - R}" y1="${P(y(l.max))}" y2="${P(y(l.max))}" stroke="${RULE}" stroke-dasharray="3 3"/>`).join('');
  const bands = narrow ? '' : LEVELS.map((l, i) => {
    const lo = i ? LEVELS[i - 1].max : 0, hi = Math.min(100, l.max);
    return `<text x="${W - R + 10}" y="${P((y(lo) + y(hi)) / 2 + 4)}" fill="${l.ink}" font-weight="500">${l.name}</text>`;
  }).join('');
  const yTicks = [0, 50, 100].map((v) => `<text x="${L - 7}" y="${P(y(v) + 4)}" text-anchor="end">${v}</text>`).join('');

  // wind strip: onshore above the line in ochre, offshore below in blue
  const wpts = hours.map((h) => [t2x(h.t), yw(h.onWind)]);
  const wline = wpts.map(([x, v], i) => `${i ? 'L' : 'M'}${P(x)},${P(v)}`).join('');
  const wz = yw(0);
  const warea = `${wline}L${P(t2x(t1))},${P(wz)}L${P(t2x(t0))},${P(wz)}Z`;
  const wTick = Math.max(10, Math.round((wMax * 0.7) / 10) * 10);
  const wl = (v) => (units.imperial ? Math.round(v / 1.852) : v);
  const windAxis = `<text x="${L - 7}" y="${P(yw(wTick) + 4)}" text-anchor="end">${wl(wTick)}</text><text x="${L - 7}" y="${P(wz + 4)}" text-anchor="end">0</text><text x="${L - 7}" y="${P(yw(-wTick) + 4)}" text-anchor="end">${wl(wTick)}</text>`;

  // waves strip
  const bw = Math.max(1, (W - L - R) / hours.length);
  const bars = hours.filter((_, i) => i % 2 === 0).map((h) => {
    const bh = ((h.wave || 0) / waveMax) * (waveH - 6);
    return `<rect x="${P(t2x(h.t))}" y="${P(yV0 + waveH - bh)}" width="${P(Math.max(1, bw * 2 - 1))}" height="${P(bh)}" fill="#5d8aa3" opacity=".55"/>`;
  }).join('');

  let days = '';
  const seen = new Set();
  for (const h of hours) {
    const k = dayKey(h.t, s.tz);
    if (seen.has(k)) continue;
    seen.add(k);
    const x = t2x(h.t);
    days += `<line x1="${P(x)}" x2="${P(x)}" y1="${T - 4}" y2="${yV0 + waveH}" stroke="${RULE}"/>`;
    const noon = h.t + 12 * 3600000;
    if (noon < t1) days += `<text x="${P(t2x(noon))}" y="${T - 10}" text-anchor="middle" fill="${INK}" font-weight="500">${k === startDay ? 'Today' : narrow ? fmtDay(h.t, s.tz).slice(0, 2) : fmtDay(h.t, s.tz)}</text>`;
  }
  const nx = t2x(Math.min(Math.max(Date.now(), t0), t1));
  const sx = t2x(Math.min(Math.max(now(), t0), t1));
  const selH = hours.reduce((a, b) => (Math.abs(b.t - now()) < Math.abs(a.t - now()) ? b : a));
  const sel = state.t ? `<line x1="${P(sx)}" x2="${P(sx)}" y1="${T}" y2="${yV0 + waveH}" stroke="${INK}" stroke-width="1.5"/><circle cx="${P(sx)}" cy="${P(y(selH.score))}" r="4.5" fill="#fff" stroke="${INK}" stroke-width="2"/>` : '';
  const ahead = hours.filter((h) => h.t >= Date.now() - 3600000);
  const peak = (ahead.length ? ahead : hours).reduce((a, b) => (b.score > a.score ? b : a));
  const px = t2x(peak.t), py = y(peak.score);
  const peakLab = `<circle cx="${P(px)}" cy="${P(py)}" r="3.5" fill="${INK}"/><text x="${P(Math.min(Math.max(px, L + 40), W - R - 40))}" y="${P(py - 10)}" text-anchor="middle" fill="${INK}" font-weight="600">Peak ${Math.round(peak.score)}</text>`;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `
    <defs><linearGradient id="lvgrad" x1="${L}" y1="0" x2="${W - R}" y2="0" gradientUnits="userSpaceOnUse">${stops.join('')}</linearGradient></defs>
    ${night}${days}${thr}
    <line x1="${L}" x2="${W - R}" y1="${P(y(0))}" y2="${P(y(0))}" stroke="${INK}"/>
    <path d="${area}" fill="url(#lvgrad)" opacity=".42"/>
    <path d="${line}" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>
    ${yTicks}${bands}${peakLab}
    <clipPath id="wpos"><rect x="${L}" y="${yW0}" width="${W - L - R}" height="${P(wz - yW0)}"/></clipPath>
    <clipPath id="wneg"><rect x="${L}" y="${P(wz)}" width="${W - L - R}" height="${P(yW0 + windH - wz)}"/></clipPath>
    <path d="${warea}" fill="#a8741a" opacity=".4" clip-path="url(#wpos)"/>
    <path d="${warea}" fill="#2b84b6" opacity=".3" clip-path="url(#wneg)"/>
    <line x1="${L}" x2="${W - R}" y1="${P(wz)}" y2="${P(wz)}" stroke="${INK}" stroke-opacity=".6"/>
    <path d="${wline}" fill="none" stroke="${INK}" stroke-width="1.1" stroke-opacity=".75"/>
    ${windAxis}
    <text x="${L}" y="${yW0 - 7}" fill="${INK}" font-weight="500">Wind toward the beach, ${units.imperial ? 'kn' : 'km/h'}</text>
    <text x="${L + 6}" y="${yW0 + windH - 4}">Offshore</text>
    <clipPath id="plotclip"><rect x="${L}" y="0" width="${W - L - R}" height="${H}"/></clipPath>
    <g clip-path="url(#plotclip)">${bars}</g>
    <line x1="${L}" x2="${W - R}" y1="${yV0 + waveH + 0.5}" y2="${yV0 + waveH + 0.5}" stroke="${INK}" stroke-opacity=".6"/>
    <text x="${L}" y="${yV0 - 7}" fill="${INK}" font-weight="500">Waves, peak ${fmtHeight(waveMax)}</text>
    <line x1="${P(nx)}" x2="${P(nx)}" y1="${T}" y2="${yV0 + waveH}" stroke="${MAG}" stroke-width="1.5"/>
    <text x="${P(nx + 6)}" y="${T + 14}" fill="${MAG}" font-weight="600">Now</text>
    ${sel}
    <line class="xh" x1="0" x2="0" y1="${T}" y2="${yV0 + waveH}" stroke="${INK}" stroke-opacity=".45" opacity="0"/>`;
  document.getElementById('chart-title').textContent = peak.score < 12
    ? `${s.name} stays very low all week`
    : `${s.name} peaks ${levelOf(peak.score).name.toLowerCase()} ${dayKey(peak.t, s.tz) === startDay ? 'today' : fmtDay(peak.t, s.tz)} at ${fmtTime(peak.t, s.tz)}`;
}
