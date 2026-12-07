// Site cards: today's satellite pass behind each card, the live index gauge,
// the conditions that matter for weed and a seven-day strip.
import { SITES } from '../config.js';
import { state, coordsOf, current, now, selectSite } from '../data/store.js';
import { fmtSpeed, fmtHeight, fmtTemp, fmtDir, fmtDay, dayKey, esc, utcDate, fmtDate } from '../lib/format.js';
import { tileXY } from '../lib/geo.js';

const ARC = 270, RADIUS = 46, CIRC = 2 * Math.PI * RADIUS, LEN = (CIRC * ARC) / 360;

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
    const gibs = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/${date}/GoogleMapsCompatible_Level9/${z}/${y}/${x}.jpg`;
    const esri = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
    html += `<img alt="" loading="lazy" style="left:${i * 256}px;top:${j * 256}px" src="${gibs}" data-fb="${esri}">`;
  }
  return html + '</div>';
}

function arrowSvg(rot, cls) {
  return `<svg class="arrow ${cls}" viewBox="0 0 16 16" style="transform:rotate(${rot}deg)" aria-hidden="true"><path d="M8 1.5l4.5 9H9.2V14.5H6.8V10.5H3.5z" fill="currentColor"/></svg>`;
}

export function renderCards(root) {
  root.innerHTML = SITES.map((s) => `
    <article class="card" data-site="${s.id}" tabindex="0" role="button" aria-label="Show ${esc(s.name)} details">
      <div class="orbit" data-orbit></div>
      <div class="card-body">
        <div class="card-top">
          <div><h3>${esc(s.name)}</h3><p data-k="place"></p></div>
          <span class="chip" data-k="chip"></span>
        </div>
        <div class="card-mid">
          <div class="gauge">
            <svg viewBox="0 0 112 112" aria-hidden="true">
              <circle class="trk" cx="56" cy="56" r="${RADIUS}" fill="none" stroke-width="9" stroke-linecap="round" stroke-dasharray="${LEN} ${CIRC}"/>
              <circle class="val" data-k="arc" cx="56" cy="56" r="${RADIUS}" fill="none" stroke-width="9" stroke-linecap="round" stroke-dasharray="${LEN} ${CIRC}" stroke-dashoffset="${LEN}"/>
            </svg>
            <div class="g-num"><b data-k="score">–</b><span>of 100</span></div>
          </div>
          <dl class="metrics" data-k="metrics"></dl>
        </div>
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
    const key = `${c.lat},${c.lon},${utcDate(imageryDate())}`;
    if (o.dataset.key === key) continue;
    o.dataset.key = key;
    o.innerHTML = orbitTiles(c) + `<span class="pin"></span><span class="cap">NASA VIIRS · ${fmtDate(imageryDate(), 'UTC')}</span>`;
    o.style.setProperty('--c', s.hue);
    o.querySelectorAll('img').forEach((im) => {
      im.addEventListener('load', () => im.classList.add('ok'), { once: true });
      im.addEventListener('error', () => {
        if (im.dataset.fb) { im.src = im.dataset.fb; im.dataset.fb = ''; o.querySelector('.cap').textContent = 'Esri World Imagery'; }
        else { im.remove(); if (!o.querySelector('img')) o.querySelector('.cap').textContent = 'Satellite imagery unreachable'; }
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
    el.querySelector('[data-k=chip]').innerHTML = `<i></i>${lv.name} · ${lv.es}`;
    el.querySelector('[data-k=score]').textContent = Math.round(h.score);
    el.querySelector('[data-k=arc]').setAttribute('stroke-dashoffset', String(LEN * (1 - h.score / 100)));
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
