# Tideline: sargassum watch

A live dashboard that tracks sargassum (seaweed) at three Caribbean beaches:
**Hilton Cancún**, **Punta Cana** (Bávaro) and **Tulum**.

It answers one question per beach, every hour for the next seven days: *will there be weed on the sand?*

## What's on the page

| Section | What it shows |
|:--|:--|
| **Headline + ranking** | Which beach is clearest today, which one to watch, and each beach's best day this week. |
| **3D Caribbean chart** (Three.js) | Relief map of the western Caribbean with thousands of sargassum rafts drifting on a model of the real surface currents (Caribbean, Yucatán, Loop and Antilles currents) plus live wind drift. Rafts that hit the coast turn amber. Beacons show each beach's index. Drag to orbit, scroll to zoom, click a beacon to fly in. Esri satellite imagery is draped when it loads ("Satellite"/"Chart" toggle). |
| **Forecast scrubber** | Move through the next 168 hours, or press play. Every card, chart and both 3D scenes follow it. |
| **Site cards** | Yesterday's NASA VIIRS pass behind each card, the index gauge, wind (onshore/offshore for that beach), waves, current, sea and air temperature, and a seven-day strip. |
| **From orbit** (Leaflet) | Esri hi-res imagery, NASA GIBS daily true colour, VIIRS infrared false colour (floating algae glow green), 30 m Harmonized Landsat–Sentinel-2, and NOAA/USF 7-day sargassum detections. A 14-day time-lapse slider, a "satellite sampling box" overlay and a NASA Worldview deep link. |
| **Beach twin** (Three.js) | A 3D beach redrawn from the forecast hour: sea state and swash from the wave forecast, tide from sea level, the sun at its true position, palms and a lifeguard flag in the wind, floating windrows and a wrack line sized by the index, and a semáforo sign. |
| **Seven-day outlook** | Hourly index coloured by level, onshore wind, wave height and night shading. Click to jump there. |
| **What's driving it** | Weed offshore, wind/current/swell toward the beach, and the resulting push. |
| **Live cams** | Webcam pages near each beach, plus "pin a YouTube live stream" (plays inline, remembered on the device). |
| **Season** and **Plan the week** | The typical month-by-month curve for that coast, and a 7-day × 3-beach planner. |

The Hilton card has a selector for the two Hilton resorts in Cancún (the All-Inclusive on the Puerto
Morelos coast, and Mar Caribe in the Hotel Zone).

## Run it

```bash
cd tideline
npm install
npm run dev        # http://127.0.0.1:5190
npm run build      # static site in dist/, deploy anywhere (GitHub Pages, Netlify, S3…)
```

All data is fetched directly by the browser from public, key-free services, so the built `dist/`
folder works on any static host.

## Data sources

| Feed | Source | Refresh |
|:--|:--|:--|
| Wind, gusts, air temperature, cloud, sunrise/sunset | [Open-Meteo forecast API](https://open-meteo.com/) | hourly model, cached 20 min |
| Waves, swell, surface current, sea temperature, sea level | [Open-Meteo marine API](https://open-meteo.com/en/docs/marine-weather-api) | hourly model, cached 20 min |
| Sargassum detections (AFAI, 7-day composite) | [NOAA AOML CoastWatch ERDDAP](https://cwcgom.aoml.noaa.gov/erddap/griddap/noaa_aoml_atlantic_oceanwatch_AFAI_7D.html), produced by the USF Optical Oceanography Lab | daily |
| Daily satellite imagery (VIIRS, HLS) | [NASA GIBS](https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api) | daily |
| High-resolution imagery | Esri World Imagery | static mosaic |
| Coastline | Natural Earth 1:10m (public domain), pre-cut by `npm run coast` | static |

Every feed has a timeout and a fallback, and the status pill shows which ones are live.
If the forecast APIs cannot be reached, Tideline switches to a clearly labelled *offline estimate*
built from that season's typical conditions. If the satellite feed is unavailable or the coast is
cloudy, supply falls back to the monthly climatology.

## The beaching index (0–100)

```
supply    A = satellite AFAI hit fraction in a 50 km box upwind of the beach,
              blended with the monthly climatology (or climatology alone)
transport T = logistic( 0.085·onshore wind [km/h] + 0.9·onshore current [km/h]
                        + 0.6·onshore swell [m] − 0.55 )
instant   = 100 · A^0.72 · (0.2 + 0.8·T) · reef shelter
index     = 0.6 · instant + 0.4 · 18-hour memory      (weed lingers on the sand)
```

"Onshore" is computed against each beach's own orientation (`facing` in `src/config.js`), so an
easterly trade wind counts fully at east-facing Tulum and only partly at north-east-facing Bávaro.
Levels follow the Quintana Roo *semáforo de sargazo*: very low (0–11), low (12–29), moderate (30–49),
abundant (50–69), excessive (70–100).

This is an independent estimate, not an official forecast. Check the daily semáforo from the
Quintana Roo monitoring network and [USF Sargassum Watch](https://optics.marine.usf.edu/projects/saws.html)
before you rely on it.

## Customising

* Beaches, coordinates, orientation and reef shelter: `src/config.js` (`SITES`).
* Webcam list: `CAMS` in the same file.
* Monthly climatology and the current-year multiplier: `CLIMATOLOGY`, `YEAR_FACTOR`.

## Checking it

`npm run build && npm run preview`, then in another shell:

```bash
node scripts/shot.mjs http://127.0.0.1:5191/ shots          # desktop, tablet and phone captures
node scripts/shot.mjs http://127.0.0.1:5191/ shots --mock   # same, with the live APIs mocked in their real formats
```

The script reports horizontal overflow and console errors. `--mock` exercises the live-data code
path (`scripts/mock.mjs`) where the real services cannot be reached.
