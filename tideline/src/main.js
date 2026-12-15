import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource-variable/newsreader/opsz-italic.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import './styles.css';
import { SITES } from './config.js';
import { state, on, loadAll, selectSite, setTime, site, current, now, coordsOf } from './data/store.js';
import { clearCache } from './data/fetchers.js';
import { localSat } from './data/local.js';
import { renderCards, refreshOrbits, updateCards } from './ui/cards.js';
import { initChart, draw as drawChart } from './ui/chart.js';
import { initMap } from './ui/map.js';
import { renderHero, renderDetailHead, renderDrivers, renderCams, renderSeason, renderWeek, renderSources, statusSummary, levelsHtml } from './ui/panels.js';
import { units, fmtSpeed, fmtHeight, fmtDir, fmtDayTime, fmtDay, fmtTime, fmtTemp, dayKey } from './lib/format.js';
import { sunPosition } from './lib/geo.js';

const $ = (id) => document.getElementById(id);
const HOUR = 3600000;
const errors = [];
window.addEventListener('error', (e) => errors.push(String(e.message)));

// ---------- 3D scenes (isolated: a WebGL failure never takes the page down) ----------
let hero = null, twin = null;
async function boot3D() {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) { $('hero-fallback').hidden = false; return; }
  try {
    const { createHero } = await import('./scene/hero.js');
    hero = createHero($('hero'), {
      onSelect: (id) => selectSite(id),
      onHover: ({ lon, lat }) => { $('coords').textContent = `${lat.toFixed(2)}°N  ${Math.abs(lon).toFixed(2)}°W`; },
    });
    hero.satellite.then((ok) => {
      if (!ok) { $('v-sat').disabled = true; $('v-sat').title = 'Satellite imagery is not reachable'; pressSeg('v-chart'); }
    });
  } catch (e) { console.error('[tideline] hero failed', e); $('hero-fallback').hidden = false; }
  try {
    const { createBeach } = await import('./scene/beach.js');
    twin = createBeach($('twin'));
  } catch (e) { console.error('[tideline] beach twin failed', e); }
  syncScenes(false);
}
// Compass rose drawn like a chart's: degree ring, cardinal marks, wind arrow.
function buildRose() {
  const c = 37; let t = '';
  for (let a = 0; a < 360; a += 10) {
    const r0 = a % 90 === 0 ? 27 : a % 30 === 0 ? 30 : 32, rad = (a * Math.PI) / 180;
    t += `<line x1="${(c + Math.sin(rad) * r0).toFixed(2)}" y1="${(c - Math.cos(rad) * r0).toFixed(2)}" x2="${(c + Math.sin(rad) * 35).toFixed(2)}" y2="${(c - Math.cos(rad) * 35).toFixed(2)}" stroke="currentColor" stroke-width="${a % 90 === 0 ? 1.4 : 0.8}"/>`;
  }
  $('rose').innerHTML = `<circle cx="${c}" cy="${c}" r="35" fill="none" stroke="currentColor" stroke-width=".8"/><circle cx="${c}" cy="${c}" r="25" fill="none" stroke="currentColor" stroke-opacity=".35" stroke-width=".7"/>${t}
    <text x="${c}" y="20" text-anchor="middle">N</text>
    <g id="compass-arrow"><path d="M${c} ${c - 17} l5.5 15 h-3.6 v15 h-3.8 v-15 h-3.6z" fill="#a8741a"/></g>`;
}
function pressSeg(id) {
  for (const b of ['v-sat', 'v-chart']) $(b).setAttribute('aria-pressed', String(b === id));
}
$('v-sat').addEventListener('click', () => { hero?.setSatellite(true); pressSeg('v-sat'); });
$('v-chart').addEventListener('click', () => { hero?.setSatellite(false); pressSeg('v-chart'); });
$('v-reset').addEventListener('click', () => hero?.overview());

function syncScenes(fly = false) {
  if (!state.data[state.siteId]) return;
  if (hero) {
    hero.setSites(SITES.filter((s) => state.data[s.id]).map((s) => {
      const h = current(s.id), c = coordsOf(s);
      return { id: s.id, name: s.name, lat: c.lat, lon: c.lon, facing: c.facing, color: h.level.color, ink: h.level.ink, score: h.score, levelName: h.level.name, anchor: s.labelAnchor };
    }));
    hero.setSelected(state.siteId);
    const hs = SITES.map((s) => current(s.id)).filter(Boolean);
    const avgDir = Math.atan2(hs.reduce((a, h) => a + Math.sin(h.windDir * Math.PI / 180) * h.windSpd, 0), hs.reduce((a, h) => a + Math.cos(h.windDir * Math.PI / 180) * h.windSpd, 0)) * 180 / Math.PI;
    const avgSpd = hs.reduce((a, h) => a + h.windSpd, 0) / hs.length;
    hero.setWind((avgDir + 360) % 360, avgSpd);
    hero.setDensity(hs.reduce((a, h) => a + h.A, 0) / hs.length);
    $('compass-arrow').style.transform = `rotate(${(avgDir + 180) % 360}deg)`;
    $('hud-wind').innerHTML = `<b>Wind from ${fmtDir((avgDir + 360) % 360)}, ${fmtSpeed(avgSpd)}</b>Average of the three beaches${state.t ? ', ' + fmtDayTime(now(), 'America/Cancun') : ''}`;
    if (fly) hero.focus(state.siteId);
  }
  if (twin) {
    const s = site(), h = current(), c = state.data[s.id].coords;
    const sun = sunPosition(now(), c.lat, c.lon);
    const r = twin.update({ ...h, facing: c.facing, sun, levelColor: h.level.color });
    $('twin-sub').textContent = `${s.name}, ${state.t ? fmtDayTime(now(), s.tz) : 'now ' + fmtTime(Date.now(), s.tz)}`;
    $('twin-hud').innerHTML = `<span>Waves <b>${fmtHeight(h.wave)}</b></span><span>Wind <b>${fmtDir(h.windDir)} ${fmtSpeed(h.windSpd)}</b></span>
      <span>Sun <b>${sun.elevation > 0 ? Math.round(sun.elevation) + '°' : 'down'}</b></span><span>Weed <b style="color:${h.level.ink}">${r.floating ? r.floating + ' rafts' : 'none'}</b></span>`;
  }
}

// ---------- scrubber ----------
const range = $('time');
function scrubDays() {
  const s = site(), base = Math.floor(Date.now() / HOUR) * HOUR;
  const labels = [];
  for (let i = 0; i < 7; i++) labels.push(`<span>${i ? fmtDay(base + i * 24 * HOUR, s.tz) : 'Now'}</span>`);
  $('scrub-days').innerHTML = labels.join('');
}
function paintScrub() {
  const s = site();
  const off = state.t ? Math.round((state.t - Date.now()) / HOUR) : 0;
  range.value = Math.max(0, off);
  range.style.setProperty('--p', `${(range.value / range.max) * 100}%`);
  $('time-label').textContent = state.t ? `${fmtDayTime(state.t, s.tz)} · +${off} h` : `Now · ${fmtTime(Date.now(), s.tz)}`;
  $('now').hidden = !state.t;
}
range.addEventListener('input', () => setTime(Date.now() + +range.value * HOUR));
$('now').addEventListener('click', () => { stopPlay(); setTime(null); });
let playTimer = 0;
function stopPlay() { clearInterval(playTimer); playTimer = 0; $('play').setAttribute('aria-pressed', 'false'); }
$('play').addEventListener('click', () => {
  if (playTimer) { stopPlay(); return; }
  $('play').setAttribute('aria-pressed', 'true');
  if (+range.value >= +range.max) range.value = 0;
  playTimer = setInterval(() => {
    const v = +range.value + 1;
    if (v > +range.max) { stopPlay(); return; }
    setTime(Date.now() + v * HOUR);
  }, 180);
});

// ---------- tabs ----------
function renderTabs() {
  $('tabs').innerHTML = SITES.map((s) => {
    const h = current(s.id);
    return `<button class="tab" type="button" data-site="${s.id}" aria-current="${state.siteId === s.id}" style="--c:${h ? h.level.color : 'var(--faint)'}"><i></i><b class="full">${s.name}</b><b class="short">${s.short}</b><span>${h ? Math.round(h.score) : ''}</span></button>`;
  }).join('');
}
$('tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-site]'); if (b) selectSite(b.dataset.site, { scroll: false }); });
$('rank').addEventListener('click', (e) => { const b = e.target.closest('[data-site]'); if (b) selectSite(b.dataset.site); });
$('rank').addEventListener('keydown', (e) => { const b = e.target.closest('[data-site]'); if (b && e.key === 'Enter') selectSite(b.dataset.site); });

// ---------- units / refresh / status ----------
function paintUnits() { $('units').textContent = units.imperial ? 'kn · ft · °F' : 'km/h · m · °C'; }
$('units').addEventListener('click', () => { units.set(!units.imperial); paintUnits(); renderAll(); });
$('refresh').addEventListener('click', async () => {
  $('refresh').classList.add('spin');
  clearCache(); await loadAll();
  $('refresh').classList.remove('spin');
});
$('status-pill').addEventListener('click', () => $('method').scrollIntoView({ behavior: 'smooth' }));
function paintStatus() {
  const s = statusSummary();
  $('status-pill').style.setProperty('--st', s.color);
  $('status-pill').textContent = s.text;
  renderSources($('sources'));
}

// ---------- render orchestration ----------
let mapApi = null;
function renderTimeDependent() {
  renderHero(); renderTabs(); updateCards($('cards')); renderDetailHead($('detail-head'));
  renderDrivers($('drivers')); drawChart(); renderWeek($('week')); paintScrub(); syncScenes(false);
}
function renderSiteDependent() {
  renderCams($('cams')); renderSeason($('season')); mapApi?.focus(); scrubDays();
}
function renderAll() { renderTimeDependent(); renderSiteDependent(); paintStatus(); }

on('data', () => { refreshOrbits($('cards')); renderAll(); syncScenes(false); });
on('time', () => renderTimeDependent());
on('site', ({ scroll }) => {
  renderTimeDependent(); renderSiteDependent(); hero?.focus(state.siteId);
  if (scroll) $('detail').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
});
on('status', paintStatus);
window.addEventListener('hashchange', () => { const id = location.hash.slice(1); if (SITES.some((s) => s.id === id) && id !== state.siteId) selectSite(id); });

// ---------- start ----------
buildRose();
$('levels').innerHTML = levelsHtml();
renderCards($('cards'));
paintUnits();
initChart($('chart'));
mapApi = initMap($('map'), {
  layersEl: $('layers'), dayInput: $('img-day'), dateOut: $('img-date'), lapseBtn: $('lapse'),
  worldview: $('worldview'), note: $('map-note'), afaiChk: $('afai-on'), labelsChk: $('labels-on'),
});
boot3D();
loadAll().then(() => { window.__tideline = { ready: true, errors, state }; });
localSat().then((m) => { if (m) refreshOrbits($('cards')); });
setInterval(() => loadAll(), 15 * 60 * 1000);
setInterval(() => { if (!state.t) renderTimeDependent(); }, 60 * 1000);
