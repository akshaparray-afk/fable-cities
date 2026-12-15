// Static configuration: the three monitored beaches, the sargassum alert scale,
// seasonal climatology and the live-camera directory.
//
// Coordinates are approximate beach positions (±1 km). `facing` is the compass
// bearing a swimmer looks at when facing the sea; it decides which winds and
// currents are onshore. `sea` is a point a few km offshore where the marine
// model has an ocean grid cell (nearshore cells are often land in the models).
// `shelter` (0–1) damps arrivals where a fringing reef breaks up incoming mats.

export const SITES = [
  {
    id: 'hilton',
    name: 'Hilton Cancún',
    short: 'Hilton',
    place: 'Cancún, Quintana Roo · México',
    region: 'mx',
    tz: 'America/Cancun',
    pick: 'Which Hilton?',
    variants: [
      {
        id: 'allinc',
        label: 'Hilton Cancún, an All-Inclusive Resort', short: 'Hilton All-Inclusive',
        note: 'South of the airport on the Puerto Morelos coast, inside the reef lagoon',
        lat: 20.963, lon: -86.826, facing: 103, shelter: 0.85,
      },
      {
        id: 'marcaribe',
        label: 'Hilton Cancún Mar Caribe', short: 'Hilton Mar Caribe',
        note: 'Hotel Zone, Blvd. Kukulcán km 17, open Caribbean side',
        lat: 21.071, lon: -86.775, facing: 98, shelter: 1,
      },
    ],
    hue: '#0f6577',
    labelAnchor: [0.5, 1],
  },
  {
    id: 'punta-cana',
    name: 'Punta Cana',
    short: 'Cana',
    place: 'Bávaro · La Altagracia · República Dominicana',
    region: 'dr',
    tz: 'America/Santo_Domingo',
    lat: 18.686, lon: -68.412, facing: 58, shelter: 0.9,
    note: 'Bávaro / El Cortecito, the main hotel strip. Faces the Atlantic trade winds.',
    hue: '#5d4b8c',
    labelAnchor: [0.78, 1],
  },
  {
    id: 'tulum',
    name: 'Tulum',
    short: 'Tulum',
    place: 'Quintana Roo · México',
    region: 'mx',
    tz: 'America/Cancun',
    pick: 'Which beach?',
    variants: [
      {
        id: 'conrad',
        label: 'Conrad Tulum Riviera Maya', short: 'Conrad Tulum',
        note: 'Chemuyil, between Akumal and Xel-Há, next to Hilton Tulum Riviera Maya. Small bay behind the fringing reef',
        lat: 20.341, lon: -87.343, facing: 117, shelter: 0.9,
      },
      {
        id: 'paraiso',
        label: 'Playa Paraíso, Tulum town', short: 'Playa Paraíso',
        note: 'Playa Paraíso to the ruins. Open coast with no barrier reef lagoon',
        lat: 20.198, lon: -87.434, facing: 108, shelter: 1,
      },
    ],
    hue: '#a0582a',
    labelAnchor: [0.5, -0.32],
  },
];

// Official-style "semáforo de sargazo" used by the Red de Monitoreo del Sargazo
// de Quintana Roo, mapped onto Tideline's 0–100 beaching index.
export const LEVELS = [
  { key: 'vlow', name: 'Very low', es: 'Muy bajo', max: 12, color: '#2b84b6', ink: '#1d6390', advice: 'Clear water, clean sand. Swim anywhere.' },
  { key: 'low', name: 'Low', es: 'Bajo', max: 30, color: '#4b9c4e', ink: '#2f7533', advice: 'Scattered strands. Raked away early each morning.' },
  { key: 'mod', name: 'Moderate', es: 'Moderado', max: 50, color: '#dcb21e', ink: '#7d6200', advice: 'Patches in the shallows and a wrack line on the sand.' },
  { key: 'abun', name: 'Abundant', es: 'Abundante', max: 70, color: '#d95f29', ink: '#a8441a', advice: 'Brown water near shore and steady arrivals. Pick a sheltered beach.' },
  { key: 'exc', name: 'Excessive', es: 'Excesivo', max: 101, color: '#9b1e45', ink: '#9b1e45', advice: 'Heavy mats and decomposition smell (H₂S). Swimming not advised.' },
];

export function levelOf(score) {
  return LEVELS.find((l) => score < l.max) || LEVELS[LEVELS.length - 1];
}

// Relative monthly sargassum availability (0–1) near each coast, read from
// USF Sargassum Watch monthly bulletins and Quintana Roo beaching reports
// 2018–2025. Approximate. Used when no satellite detection is available.
export const CLIMATOLOGY = {
  mx: [0.07, 0.09, 0.18, 0.36, 0.62, 0.86, 0.95, 0.83, 0.6, 0.36, 0.17, 0.09],
  dr: [0.11, 0.14, 0.28, 0.48, 0.68, 0.79, 0.75, 0.6, 0.45, 0.3, 0.2, 0.13],
};

// Year-on-year multiplier on the climatology. 2025 set the record for the Great
// Atlantic Sargassum Belt and 2026 has run above average, so default to 1.15.
export const YEAR_FACTOR = 1.15;

// Live webcam directory. Most beach-cam operators do not allow embedding, so
// these open in a new tab; viewers can pin any YouTube live stream inline.
export const CAMS = {
  hilton: [
    { name: 'Punta Nizuc reef beach', by: 'Baltic Live Cam', url: 'https://balticlivecam.com/cameras/mexico/cancun/punta-nizuc', km: 8 },
    { name: 'Cancún tourist beach', by: 'SkylineWebcams', url: 'https://www.skylinewebcams.com/webcam/mexico/quintana-roo/solidaridad/cancun-quintana-roo.html', km: 12 },
    { name: 'The Royal Sands, Hotel Zone', by: 'SkylineWebcams', url: 'https://www.skylinewebcams.com/webcam/mexico/quintana-roo/solidaridad/cancun-the-royal-sands.html', km: 11 },
    { name: 'Cancún live cams', by: 'Go Visit Cancún', url: 'https://www.govisitcancun.com/livecams/', km: 0 },
  ],
  'punta-cana': [
    { name: 'Punta Cana beach', by: 'SkylineWebcams', url: 'https://www.skylinewebcams.com/webcam/dominican-republic/la-altagracia/higuey/punta-cana.html', km: 0 },
    { name: 'Bávaro wind & beach cams', by: 'Windfinder', url: 'https://en.windfinder.com/webcams/bavaro', km: 0 },
    { name: 'El Cortecito beach', by: 'webcams.org.ru', url: 'https://www.webcams.org.ru/eng-live-playa-el-cortecito.html', km: 0 },
  ],
  tulum: [
    { name: 'Tulum beach & ruins', by: 'SkylineWebcams', url: 'https://www.skylinewebcams.com/webcam/mexico/quintana-roo/tulum/tulum-beach.html', km: 1 },
    { name: 'Playa Pocna', by: 'SkylineWebcams', url: 'https://www.skylinewebcams.com/webcam/mexico/quintana-roo/tulum/playa-pocna.html', km: 4 },
    { name: 'Akumal Bay', by: 'SkylineWebcams', url: 'https://www.skylinewebcams.com/webcam/mexico/quintana-roo/tulum/akumal-bay.html', km: 25 },
    { name: 'Tulum wind & beach cams', by: 'Windfinder', url: 'https://en.windfinder.com/webcams/tulum', km: 0 },
  ],
};

export const SOURCES = [
  { id: 'wx', name: 'Wind & weather', by: 'Open-Meteo (ECMWF/GFS blend)', url: 'https://open-meteo.com/' },
  { id: 'marine', name: 'Waves, currents, sea temperature', by: 'Open-Meteo Marine (MFWAM, Mercator SMOC)', url: 'https://open-meteo.com/en/docs/marine-weather-api' },
  { id: 'afai', name: 'Satellite sargassum (AFAI, 7-day)', by: 'NOAA AOML CoastWatch · USF Optical Oceanography Lab', url: 'https://cwcgom.aoml.noaa.gov/erddap/griddap/noaa_aoml_atlantic_oceanwatch_AFAI_7D.html' },
  { id: 'gibs', name: 'Daily satellite imagery', by: 'NASA GIBS (VIIRS, MODIS, HLS)', url: 'https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api' },
  { id: 'esri', name: 'High-resolution imagery', by: 'Esri World Imagery (Maxar, Airbus, USDA)', url: 'https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9' },
];

// The 3D hero covers this box (Web-Mercator projected inside the scene).
export const HERO_BOX = { w: -97, e: -59, s: 9, n: 30 };

export function siteCoords(site, variantId) {
  if (!site.variants) return site;
  const v = site.variants.find((x) => x.id === variantId) || site.variants[0];
  return v;
}
