// "From orbit": Leaflet map of the selected beach with NASA GIBS daily passes
// (true colour and a near-infrared false colour in which floating algae show
// bright), 30 m Sentinel-2/Landsat (HLS), Esri high-resolution imagery, and
// NOAA/USF 7-day sargassum detections. A date slider replays the last 2 weeks.
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import coast from '../data/coast.json';
import { AFAI_WMS, AFAI_LAYER } from '../data/fetchers.js';
import { state, site, setImagery } from '../data/store.js';
import { imageryDate } from './cards.js';
import { utcDate, fmtDayDate } from '../lib/format.js';
import { offset } from '../lib/geo.js';

const GIBS = (layer, matrix, ext) => (date) =>
  `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layer}/default/${date}/${matrix}/{z}/{y}/{x}.${ext}`;

const LAYERS = [
  { id: 'hires', label: 'Hi-res', zoom: 14, max: 19, dated: false,
    url: () => 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attr: 'Imagery © Esri, Maxar, Earthstar Geographics', note: 'Esri mosaic, best available scene (not dated). Use it to see the beach itself.' },
  { id: 'true', label: 'Daily', zoom: 9, max: 8, dated: true,
    url: GIBS('VIIRS_SNPP_CorrectedReflectance_TrueColor', 'GoogleMapsCompatible_Level9', 'jpg'),
    attr: 'NASA GIBS · Suomi NPP VIIRS', note: 'Suomi NPP VIIRS true colour, one pass a day around 13:30 local. Large rafts show as brown streaks.' },
  { id: 'nir', label: 'Infrared', zoom: 9, max: 8, dated: true,
    url: GIBS('VIIRS_SNPP_CorrectedReflectance_BandsM11-I2-I1', 'GoogleMapsCompatible_Level9', 'jpg'),
    attr: 'NASA GIBS · VIIRS M11-I2-I1', note: 'False colour (SWIR, NIR, red). Floating vegetation reflects near-infrared, so sargassum lines glow green against dark water.' },
  { id: 'hls', label: '30 m', zoom: 12, max: 12, dated: true,
    url: GIBS('HLS_S30_Nadir_BRDF_Adjusted_Reflectance', 'GoogleMapsCompatible_Level12', 'jpg'),
    attr: 'NASA GIBS · HLS Sentinel-2', note: 'Harmonized Landsat–Sentinel-2 at 30 m. A pass every 2 to 3 days, so step through dates to find a clear one. Mats show as brown lines in the surf.' },
];

let map, base, labels, afai, coastLayer, marker, arrow, box, current = 'hires', dayOff = 0, lapseTimer = 0;
let ok = 0, fail = 0;

export function initMap(el, { layersEl, dayInput, dateOut, lapseBtn, worldview, note, afaiChk, labelsChk }) {
  map = L.map(el, { zoomControl: true, attributionControl: true, worldCopyJump: false, minZoom: 5, maxZoom: 18, zoomSnap: 0.5 });
  map.attributionControl.setPrefix(false);
  coastLayer = L.geoJSON({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: coast.rings.map((r) => [[...r, r[0]]]) } }, {
    style: { color: '#0c2a33', weight: 1.2, opacity: 0.9, fillColor: '#efe4c6', fillOpacity: 1 }, interactive: false,
  });
  labels = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, opacity: 0.85, pane: 'overlayPane' });
  afai = L.tileLayer.wms(AFAI_WMS, { layers: AFAI_LAYER, format: 'image/png', transparent: true, version: '1.3.0', crs: L.CRS.EPSG4326, opacity: 0.8, attribution: 'Sargassum AFAI © NOAA AOML / USF', maxZoom: 18 });
  afai.on('tileerror', () => { note.hidden = false; note.textContent = 'Satellite sargassum detections are not reachable right now.'; });

  layersEl.innerHTML = LAYERS.map((l) => `<button type="button" data-l="${l.id}" aria-pressed="${l.id === current}">${l.label}</button>`).join('');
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
  afaiChk.addEventListener('change', () => (afaiChk.checked ? afai.addTo(map) : afai.remove()));
  labelsChk.addEventListener('change', () => (labelsChk.checked ? labels.addTo(map) : labels.remove()));

  function paintDate() {
    const ms = imageryDate(dayOff);
    const lay = LAYERS.find((l) => l.id === current);
    dateOut.textContent = lay.dated ? fmtDayDate(ms, 'UTC') : 'Undated mosaic';
    dayInput.style.setProperty('--p', `${((dayOff + 14) / 14) * 100}%`);
    const s = site(), c = state.data[s.id]?.coords;
    if (c) {
      const d = 0.6;
      worldview.href = `https://worldview.earthdata.nasa.gov/?v=${(c.lon - d * 1.6).toFixed(2)},${(c.lat - d).toFixed(2)},${(c.lon + d * 1.6).toFixed(2)},${(c.lat + d).toFixed(2)}` +
        `&l=Coastlines_15m,VIIRS_SNPP_CorrectedReflectance_BandsM11-I2-I1,VIIRS_SNPP_CorrectedReflectance_TrueColor(hidden)&t=${utcDate(ms)}`;
    }
  }
  function refreshBase() {
    const lay = LAYERS.find((l) => l.id === current);
    const url = lay.url(utcDate(imageryDate(dayOff)));
    if (base) base.setUrl(url);
  }
  function setLayer(id, userAction) {
    current = id;
    const lay = LAYERS.find((l) => l.id === id);
    layersEl.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.l === id)));
    if (base) base.remove();
    ok = 0; fail = 0;
    base = L.tileLayer(lay.url(utcDate(imageryDate(dayOff))), { maxNativeZoom: lay.max, maxZoom: 18, attribution: lay.attr, crossOrigin: false });
    base.on('tileload', () => { ok++; if (ok === 1) { setImagery(true); coastLayer.remove(); } });
    base.on('tileerror', () => { fail++; if (fail > 3 && ok === 0) { setImagery(false); coastLayer.addTo(map); coastLayer.bringToBack(); note.hidden = false; note.textContent = 'Imagery tiles are not loading. Showing the offline coastline.'; } });
    base.addTo(map); base.bringToBack();
    note.hidden = !lay.note; note.textContent = lay.note;
    if (userAction) map.setZoom(Math.min(map.getZoom() > lay.zoom + 1 ? lay.zoom : Math.max(map.getZoom(), lay.zoom - 2), lay.zoom + 2));
    paintDate();
  }
  map.setView([20.2, -87.4], 12);
  coastLayer.addTo(map);
  labels.addTo(map);
  afai.addTo(map);
  setLayer(current, false);
  api.paintDate = paintDate;
  return api;
}

const api = {
  focus() {
    const s = site(), d = state.data[s.id];
    if (!map || !d) return;
    const c = d.coords;
    const lay = LAYERS.find((l) => l.id === current);
    map.setView([c.lat, c.lon], lay.zoom, { animate: false });
    marker?.remove(); arrow?.remove(); box?.remove();
    marker = L.circleMarker([c.lat, c.lon], { radius: 7, color: '#fff', weight: 2.5, fillColor: '#b0306e', fillOpacity: 1 })
      .bindTooltip(s.name, { permanent: true, direction: 'right', offset: [10, 0], className: 'site-tip' }).addTo(map);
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
