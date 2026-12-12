// "From orbit": Leaflet map of the selected beach with NASA GIBS daily passes
// (true colour and a near-infrared false colour in which floating algae show
// bright), 30 m Sentinel-2/Landsat (HLS), Esri high-resolution imagery, and
// NOAA/USF 7-day sargassum detections. A date slider replays the last 2 weeks.
// A copy that cannot load remote tiles shows the images bundled with it instead.
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import coast from '../data/coast.json';
import { fetchAfaiGrid } from '../data/fetchers.js';
import { localSat, locKey } from '../data/local.js';
import { state, site, setImagery } from '../data/store.js';
import { imageryDate } from './cards.js';
import { utcDate, fmtDayDate, esc } from '../lib/format.js';
import { offset } from '../lib/geo.js';

const GIBS = (layer, matrix, ext) => (date) =>
  `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layer}/default/${date}/${matrix}/{z}/{y}/{x}.${ext}`;

const LAYERS = [
  { id: 'hires', label: 'Hi-res', zoom: 14, max: 19, dated: false,
    url: () => 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attr: 'Imagery © Esri, Maxar, Earthstar Geographics', note: 'Esri mosaic, best available scene (not dated). Use it to see the beach itself.' },
  { id: 'true', label: 'Daily', zoom: 9, max: 8, dated: true,
    url: GIBS('VIIRS_NOAA20_CorrectedReflectance_TrueColor', 'GoogleMapsCompatible_Level9', 'jpg'),
    attr: 'NASA GIBS · NOAA-20 VIIRS', note: 'NOAA-20 VIIRS true colour, one pass a day around 13:30 local. Large rafts show as brown streaks.' },
  { id: 'nir', label: 'Infrared', zoom: 9, max: 8, dated: true,
    url: GIBS('VIIRS_NOAA20_CorrectedReflectance_BandsM11-I2-I1', 'GoogleMapsCompatible_Level9', 'jpg'),
    attr: 'NASA GIBS · VIIRS M11-I2-I1', note: 'False colour (SWIR, NIR, red). Floating vegetation reflects near-infrared, so sargassum lines glow green against dark water.' },
  { id: 'hls', label: '30 m', zoom: 12, max: 12, dated: true,
    url: GIBS('HLS_S30_Nadir_BRDF_Adjusted_Reflectance', 'GoogleMapsCompatible_Level12', 'jpg'),
    attr: 'NASA GIBS · HLS Sentinel-2', note: 'Harmonized Landsat–Sentinel-2 at 30 m. A pass every 2 to 3 days, so step through dates to find a clear one. Mats show as brown lines in the surf.' },
];

// Bundled imagery: one picture per location and layer, stitched at build time.
const BUNDLED = [
  { id: 'true', label: 'Daily', zoom: 9, note: 'The clearest daily VIIRS pass of the past week, around 13:30 local. Ochre cells are NOAA/USF floating-algae detections over the past 7 days.' },
  { id: 'hls', label: '30 m', zoom: 12, note: 'Harmonized Landsat–Sentinel-2 at 30 m, the clearest pass of the last 40 days. Weed mats show as brown lines in the surf.' },
  { id: 'nir', label: 'Infrared', zoom: 9, note: 'False colour (SWIR, NIR, red). Floating vegetation reflects near-infrared, so sargassum lines glow green against dark water.' },
];

let map, base, labels, afaiLayer, coastLayer, marker, arrow, box, current = 'hires', dayOff = 0, lapseTimer = 0;
let ok = 0, fail = 0, bundled = null, ui = null, afaiKey = '', settled = false;

export function initMap(el, opts) {
  ui = opts;
  const { layersEl, dayInput, lapseBtn, note, afaiChk, labelsChk } = opts;
  map = L.map(el, { zoomControl: true, attributionControl: true, worldCopyJump: false, minZoom: 5, maxZoom: 18, zoomSnap: 0.5 });
  map.attributionControl.setPrefix(false);
  map.createPane('chart').style.zIndex = 300;   // offline coastline, under any imagery
  map.createPane('imagery').style.zIndex = 350; // bundled pictures
  map.createPane('afai').style.zIndex = 390;    // sargassum detections
  coastLayer = L.geoJSON({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: coast.rings.map((r) => [[...r, r[0]]]) } }, {
    style: { color: '#0c2a33', weight: 1.2, opacity: 0.9, fillColor: '#efe4c6', fillOpacity: 1 }, interactive: false, pane: 'chart',
  });
  labels = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, opacity: 0.85, pane: 'overlayPane' });

  layersEl.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    setLayer(b.dataset.l, true);
  });
  dayInput.addEventListener('input', () => { dayOff = +dayInput.value; if (!LAYERS.find((l) => l.id === current).dated) setLayer('true', true); else refreshBase(); paintDate(); });
  lapseBtn.addEventListener('click', () => {
    if (lapseTimer) { stopLapse(); return; }
    if (!LAYERS.find((l) => l.id === current).dated) setLayer('true', true);
    lapseBtn.setAttribute('aria-pressed', 'true');
    dayOff = -14; dayInput.value = dayOff; refreshBase(); paintDate();
    lapseTimer = setInterval(() => {
      dayOff = dayOff >= 0 ? -14 : dayOff + 1;
      dayInput.value = dayOff; refreshBase(); paintDate();
    }, 1100);
  });
  const stopLapse = () => { clearInterval(lapseTimer); lapseTimer = 0; lapseBtn.setAttribute('aria-pressed', 'false'); };
  afaiChk.addEventListener('change', () => (afaiChk.checked ? afaiLayer?.addTo(map) : afaiLayer?.remove()));
  labelsChk.addEventListener('change', () => (labelsChk.checked ? labels.addTo(map) : labels.remove()));

  map.setView([20.2, -87.4], 12);
  coastLayer.addTo(map);
  map.on('zoomend', () => afaiLayer?.setOpacity(afaiOpacity()));
  localSat().then((m) => {
    bundled = m; settled = true;
    if (bundled) {
      current = 'true';
      dayInput.style.display = 'none'; lapseBtn.style.display = 'none';
      labelsChk.closest('label').style.display = 'none';
    } else labels.addTo(map);
    layersEl.innerHTML = (bundled ? BUNDLED : LAYERS).map((l) => `<button type="button" data-l="${l.id}" aria-pressed="${l.id === current}">${l.label}</button>`).join('');
    setLayer(current, false);
    api.focus();
  });
  note.hidden = true;
  api.paintDate = paintDate;
  return api;
}

function bundledEntry() {
  return bundled?.locs[locKey(site())] || null;
}

function paintDate() {
  const { dateOut, worldview, dayInput } = ui;
  const s = site(), c = state.data[s.id]?.coords;
  let ms = imageryDate(dayOff);
  if (bundled) {
    const lay = bundledEntry()?.[current];
    dateOut.textContent = lay ? `${lay.by} · ${fmtDayDate(Date.parse(lay.date), 'UTC')}` : 'No clear pass';
    if (lay) ms = Date.parse(lay.date);
  } else {
    const lay = LAYERS.find((l) => l.id === current);
    dateOut.textContent = lay.dated ? fmtDayDate(ms, 'UTC') : 'Undated mosaic';
    dayInput.style.setProperty('--p', `${((dayOff + 14) / 14) * 100}%`);
  }
  if (c) {
    const d = 0.6;
    worldview.href = `https://worldview.earthdata.nasa.gov/?v=${(c.lon - d * 1.6).toFixed(2)},${(c.lat - d).toFixed(2)},${(c.lon + d * 1.6).toFixed(2)},${(c.lat + d).toFixed(2)}` +
      `&l=Coastlines_15m,VIIRS_NOAA20_CorrectedReflectance_BandsM11-I2-I1,VIIRS_NOAA20_CorrectedReflectance_TrueColor(hidden)&t=${utcDate(ms)}`;
  }
}
function refreshBase() {
  if (bundled) return;
  const lay = LAYERS.find((l) => l.id === current);
  if (base) base.setUrl(lay.url(utcDate(imageryDate(dayOff))));
}
function setLayer(id, userAction) {
  const { layersEl, note } = ui;
  current = id;
  layersEl.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.l === id)));
  if (base) base.remove();
  base = null;
  if (bundled) {
    const spec = BUNDLED.find((l) => l.id === id);
    const lay = bundledEntry()?.[id];
    note.hidden = false;
    if (lay) {
      base = L.imageOverlay(lay.file, lay.bounds, { pane: 'imagery', attribution: `NASA GIBS · ${esc(lay.by)}` }).addTo(map);
      base.on('load', () => setImagery(true));
      note.textContent = spec.note;
    } else note.textContent = 'No clear satellite pass over this beach was found for this layer.';
    if (userAction) map.setZoom(spec.zoom);
    paintDate();
    return;
  }
  const lay = LAYERS.find((l) => l.id === id);
  ok = 0; fail = 0;
  base = L.tileLayer(lay.url(utcDate(imageryDate(dayOff))), { maxNativeZoom: lay.max, maxZoom: 18, attribution: lay.attr, crossOrigin: false });
  base.on('tileload', () => { ok++; if (ok === 1) { setImagery(true); coastLayer.remove(); } });
  base.on('tileerror', () => { fail++; if (fail > 3 && ok === 0) { setImagery(false); coastLayer.addTo(map); note.hidden = false; note.textContent = 'Imagery tiles are not loading. Showing the offline coastline.'; } });
  base.addTo(map); base.bringToBack();
  note.hidden = !lay.note; note.textContent = lay.note;
  if (userAction) map.setZoom(Math.min(map.getZoom() > lay.zoom + 1 ? lay.zoom : Math.max(map.getZoom(), lay.zoom - 2), lay.zoom + 2));
  paintDate();
}

// NOAA/USF 7-day floating-algae detections: cells over the algae threshold, in ochre.
async function showAfai(c) {
  const { afaiChk, note } = ui;
  const key = bundled ? `b:${locKey(site())}` : `${c.lat.toFixed(2)},${c.lon.toFixed(2)}`;
  if (key === afaiKey) return;
  afaiKey = key;
  afaiLayer?.remove(); afaiLayer = null;
  let url, bounds;
  if (bundled) {
    const a = bundledEntry()?.afai;
    if (!a) return;
    url = a.file; bounds = a.bounds;
  } else {
    try {
      const pic = await fetchAfaiGrid(c.lat, c.lon);
      if (key !== afaiKey) return;
      const cv = document.createElement('canvas');
      cv.width = pic.width; cv.height = pic.height;
      cv.getContext('2d').putImageData(new ImageData(pic.data, pic.width, pic.height), 0, 0);
      url = cv.toDataURL('image/png'); bounds = pic.bounds;
    } catch {
      if (key === afaiKey) { note.hidden = false; note.textContent = 'Satellite sargassum detections are not reachable right now.'; }
      return;
    }
  }
  afaiLayer = L.imageOverlay(url, bounds, { pane: 'afai', className: 'afai-img', opacity: afaiOpacity(), attribution: 'Sargassum AFAI © NOAA AOML / USF' });
  if (afaiChk.checked) afaiLayer.addTo(map);
}
// Detections are 1.5 km cells: strong over the regional view, faint over the 30 m beach view.
function afaiOpacity() {
  const z = map.getZoom();
  return z <= 9.5 ? 0.85 : z >= 12 ? 0.3 : 0.85 - ((z - 9.5) / 2.5) * 0.55;
}

const api = {
  focus() {
    const s = site(), d = state.data[s.id];
    if (!map || !d || !settled) return;
    const c = d.coords;
    const zoom = bundled ? BUNDLED.find((l) => l.id === current).zoom : LAYERS.find((l) => l.id === current).zoom;
    map.setView([c.lat, c.lon], zoom, { animate: false });
    if (bundled) setLayer(current, false);
    showAfai(c);
    marker?.remove(); arrow?.remove(); box?.remove();
    marker = L.circleMarker([c.lat, c.lon], { radius: 7, color: '#fff', weight: 2.5, fillColor: '#b0306e', fillOpacity: 1 })
      .bindTooltip(s.variants ? c.short || c.label : s.name, { permanent: true, direction: 'left', offset: [-10, 0], className: 'site-tip' }).addTo(map);
    const tip = offset(c.lat, c.lon, c.facing, 4);
    arrow = L.polyline([[c.lat, c.lon], tip], { color: '#b0306e', weight: 2, dashArray: '4 6', opacity: 0.9 }).addTo(map);
    const [blat, blon] = offset(c.lat, c.lon, c.facing, 28);
    const h = 0.24;
    box = L.rectangle([[blat - h, blon - h], [blat + h, blon + h]], { color: '#c9922e', weight: 1.5, dashArray: '6 6', fill: false, opacity: 0.95 })
      .bindTooltip('Satellite sampling box (upwind)', { sticky: true, className: 'site-tip' }).addTo(map);
    setTimeout(() => map.invalidateSize(), 50);
    api.paintDate?.();
  },
};
