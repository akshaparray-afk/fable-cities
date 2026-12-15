// Site cards: today's satellite pass behind each card, the live index gauge,
// the conditions that matter for weed and a seven-day strip.
import { SITES, LEVELS } from '../config.js';
import { state, coordsOf, current, now, selectSite } from '../data/store.js';
import { fmtSpeed, fmtHeight, fmtTemp, fmtDir, fmtDay, dayKey, esc, utcDate, fmtDate } from '../lib/format.js';
import { tileXY, mercY } from '../lib/geo.js';
import coast from '../data/coast.json';
import { localNow, locKey } from '../data/local.js';

export function imageryDate(offsetDays = 0) {
  const n = new Date();
  const back = n.getUTCHours() < 19 ? 1 : 0; // NASA's daily mosaic fills in by ~19 UTC
  return Date.now() - (back - offsetDays) * 86400000;
}

function orbitTiles(c) {
  const z = 8;
  const [tx, ty] = tileXY(c.lat, c.lon, z);
  const ox = Math.floor(tx) - 1, oy = Math.floor(ty) - 1;
  const px = (tx - ox) * 256, py = (ty - oy) * 256;
  const date = utcDate(imageryDate());
  let html = `<div class="tiles" style="transform:translate(${-px}px,${-py}px)">`;
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
    const x = ox + i, y = oy + j;
    const gibs = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/${date}/GoogleMapsCompatible_Level9/${z}/${y}/${x}.jpg`;
    const esri = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
    html += `<img alt="" loading="lazy" style="left:${i * 256}px;top:${j * 256}px" src="${gibs}" data-fb="${esri}">`;
  }
  return html + '</div>';
}

// The same framing drawn as a small chart from the coastline data. It sits under
// the satellite tiles and shows through when imagery cannot load.
function chartSvg(c) {
  const k = (256 * 2 ** 8) / 360, W = 560, H = 220, my0 = mercY(c.lat);
  const span = W / 2 / k + 0.3;
  const px = (lo) => (W / 2 + (lo - c.lon) * k).toFixed(1);
  const py = (la) => (H / 2 - (mercY(la) - my0) * k).toFixed(1);
  let d = '';
  for (const r of coast.rings) {
    if (!r.some(([lo, la]) => Math.abs(lo - c.lon) < span && Math.abs(la - c.lat) < span)) continue;
    d += 'M' + r.map(([lo, la]) => `${px(lo)},${py(la)}`).join('L') + 'Z';
  }
  let grid = '';
  for (let lo = Math.ceil((c.lon - span) * 2) / 2; lo < c.lon + span; lo += 0.5) grid += `<line x1="${px(lo)}" x2="${px(lo)}" y1="0" y2="${H}"/>`;
  for (let la = Math.ceil((c.lat - 1) * 2) / 2; la < c.lat + 1; la += 0.5) grid += `<line x1="0" x2="${W}" y1="${py(la)}" y2="${py(la)}"/>`;
  return `<svg class="chart-bg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect width="${W}" height="${H}" fill="#f4f9f8"/><g stroke="#2b5a74" stroke-opacity=".18" stroke-width=".8">${grid}</g>
    <path d="${d}" fill="none" stroke="#d6ece8" stroke-width="22" stroke-linejoin="round"/>
    <path d="${d}" fill="none" stroke="#b9ded8" stroke-width="8" stroke-linejoin="round"/>
    <path d="${d}" fill="#efe4c6" stroke="#0c2a33" stroke-width="1.1" stroke-linejoin="round"/></svg>`;
}

function arrowSvg(rot, cls) {
  return `<svg class="arrow ${cls}" viewBox="0 0 16 16" style="transform:rotate(${rot}deg)" aria-hidden="true"><path d="M8 1.5l4.5 9H9.2V14.5H6.8V10.5H3.5z" fill="currentColor"/></svg>`;
}

export function renderCards(root) {
  root.innerHTML = SITES.map((s) => `
    <article class="card" data-site="${s.id}" tabindex="0" role="button" aria-label="Show ${esc(s.name)} details">
      <header class="card-top"><h3>${esc(s.name)}</h3><p data-k="place"></p></header>
      <div class="orbit" data-orbit></div>
      <div class="card-body">
        <div class="card-score"><b data-k="score">–</b><div><span class="lv" data-k="lv"></span><span class="es" data-k="es"></span></div></div>
        <div class="scale" data-k="scale" aria-hidden="true">${LEVELS.map((l) => `<i style="--c:${l.color}"></i>`).join('')}<em></em></div>
        <div class="scale-num" aria-hidden="true"><span>0</span><span>Beaching index</span><span>100</span></div>
        <dl class="metrics" data-k="metrics"></dl>
        <div class="strip" data-k="strip"></div>
        <p class="card-advice" data-k="advice"></p>
      </div>
    </article>`).join('');
  root.querySelectorAll('.card').forEach((el) => {
    const go = () => selectSite(el.dataset.site, { scroll: true });
    el.addEventListener('click', go);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
}

export function refreshOrbits(root) {
  for (const s of SITES) {
    const c = coordsOf(s);
    const o = root.querySelector(`[data-site="${s.id}"] [data-orbit]`);
    const local = localNow()?.locs[locKey(s)]?.card;
    const key = local ? local.file : `${c.lat},${c.lon},${utcDate(imageryDate())}`;
    if (o.dataset.key === key) continue;
    o.dataset.key = key;
    o.innerHTML = chartSvg(c) + (local
      ? `<div class="tiles one"><img alt="" src="${esc(local.file)}"></div><span class="pin"></span><span class="cap">${esc(local.by)}, ${fmtDate(Date.parse(local.date), 'UTC')}</span>`
      : orbitTiles(c) + `<span class="pin"></span><span class="cap">NOAA-20 VIIRS true colour, ${fmtDate(imageryDate(), 'UTC')}</span>`);
    o.style.setProperty('--c', s.hue);
    o.querySelectorAll('img').forEach((im) => {
      im.addEventListener('load', () => im.classList.add('ok'), { once: true });
      im.addEventListener('error', () => {
        if (im.dataset.fb) { im.src = im.dataset.fb; im.dataset.fb = ''; o.querySelector('.cap').textContent = 'Esri World Imagery'; }
        else { im.remove(); if (!o.querySelector('img')) o.querySelector('.cap').textContent = 'Chart view; satellite imagery unreachable'; }
      });
    });
  }
}

export function updateCards(root) {
  const t = now();
  for (const s of SITES) {
    const el = root.querySelector(`[data-site="${s.id}"]`);
    const d = state.data[s.id];
    const h = current(s.id);
    if (!d || !h) continue;
    const c = d.coords, lv = h.level;
    el.style.setProperty('--c', lv.color);
    el.setAttribute('aria-current', String(state.siteId === s.id));
    el.querySelector('[data-k=place]').textContent = s.variants ? c.label.replace('Hilton Cancún', '').replace(/^[,\s]+/, '') || s.place : s.place;
    el.style.setProperty('--ci', lv.ink);
    el.querySelector('[data-k=lv]').textContent = lv.name;
    el.querySelector('[data-k=es]').textContent = `${lv.es} · ${state.t ? 'at the selected hour' : 'right now'}`;
    el.querySelector('[data-k=score]').textContent = Math.round(h.score);
    const sc = el.querySelector('[data-k=scale]');
    sc.querySelectorAll('i').forEach((i, k) => i.classList.toggle('on', LEVELS[k] === lv));
    sc.style.setProperty('--x', `${Math.min(100, Math.max(0, h.score))}%`);
    const on = h.onWind > 2, off = h.onWind < -2;
    el.querySelector('[data-k=metrics]').innerHTML = `
      <div><dt>Wind from ${fmtDir(h.windDir)}</dt><dd class="${on ? 'on-shore' : off ? 'off-shore' : ''}">${arrowSvg(h.windDir + 180, '')}${fmtSpeed(h.windSpd)}<small>${on ? 'onshore' : off ? 'offshore' : 'cross-shore'}</small></dd></div>
      <div><dt>Waves</dt><dd>${fmtHeight(h.wave)}<small>${h.wavePer ? Math.round(h.wavePer) + ' s' : ''}</small></dd></div>
      <div><dt>Current</dt><dd>${fmtSpeed(h.curSpd, 1)}<small>${h.onCur > 0.3 ? 'shoreward' : h.onCur < -0.3 ? 'seaward' : 'alongshore'}</small></dd></div>
      <div><dt>Sea · air</dt><dd>${fmtTemp(h.sst)}<small>${fmtTemp(h.temp)}</small></dd></div>`;
    const today = dayKey(Date.now(), s.tz), sel = dayKey(t, s.tz);
    const days = d.days.filter((x) => x.key >= today).slice(0, 7);
    const best = days.reduce((a, b) => (b.max < a.max ? b : a), days[0]);
    el.querySelector('[data-k=strip]').innerHTML = days.map((x) => `
      <div class="${x.key === sel ? 'today' : ''} ${x === best ? 'bestd' : ''}" title="${fmtDay(x.t, s.tz)}: ${x.level.name}, peak ${Math.round(x.max)}">
        <i style="--c:${x.level.color};--h:${Math.max(8, x.max)}%"></i>${x.key === today ? 'Today' : fmtDay(x.t, s.tz)}</div>`).join('');
    el.querySelector('[data-k=advice]').textContent = lv.advice;
  }
}
