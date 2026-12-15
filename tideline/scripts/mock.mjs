// Realistic stand-ins for the live services, in their real response formats,
// so the live-data code path can be exercised where those hosts are blocked.
// Used by `node scripts/shot.mjs <url> <out> --mock`.
const H = 3600;
const json = (body) => ({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

function hoursFor(url) {
  const u = new URL(url);
  const lon = +u.searchParams.get('longitude');
  const off = lon > -75 ? -4 : -5;
  const now = Math.floor(Date.now() / 1000);
  const localMidnight = Math.floor((now + off * H) / 86400) * 86400 - off * H;
  const start = localMidnight - 2 * 86400;
  return { lon, off, times: Array.from({ length: 9 * 24 }, (_, i) => start + i * H), start };
}

export function weather(url) {
  const { off, times, start, lon } = hoursFor(url);
  const dr = lon > -75;
  const hourly = { time: times, temperature_2m: [], wind_speed_10m: [], wind_direction_10m: [], wind_gusts_10m: [], cloud_cover: [], precipitation_probability: [], weather_code: [], is_day: [] };
  times.forEach((t, i) => {
    const lh = ((t / H + off) % 24 + 24) % 24;
    const syn = Math.sin(i / 30) * 0.7 + Math.sin(i / 11) * 0.3;
    hourly.temperature_2m.push(+(26 + 3 * Math.sin(((lh - 9) / 24) * 2 * Math.PI)).toFixed(1));
    hourly.wind_speed_10m.push(+((dr ? 24 : 19) + 6 * syn).toFixed(1));
    hourly.wind_direction_10m.push(Math.round((dr ? 70 : 100) + 25 * Math.sin(i / 23)));
    hourly.wind_gusts_10m.push(+((dr ? 34 : 28) + 8 * syn).toFixed(1));
    hourly.cloud_cover.push(Math.round(40 + 30 * Math.sin(i / 9)));
    hourly.precipitation_probability.push(Math.max(0, Math.round(20 * Math.sin(i / 7))));
    hourly.weather_code.push(2);
    hourly.is_day.push(lh >= 7 && lh < 18 ? 1 : 0);
  });
  const daily = { time: [], sunrise: [], sunset: [], uv_index_max: [] };
  for (let d = 0; d < 9; d++) {
    const m = start + d * 86400;
    daily.time.push(m); daily.sunrise.push(m + (dr ? 6.9 : 7.2) * H); daily.sunset.push(m + (dr ? 18.0 : 18.15) * H); daily.uv_index_max.push(8.5);
  }
  return json({ latitude: 0, longitude: lon, utc_offset_seconds: off * H, timezone: off === -4 ? 'America/Santo_Domingo' : 'America/Cancun', hourly, daily });
}

export function marine(url) {
  const { times, lon } = hoursFor(url);
  const dr = lon > -75;
  const hourly = { time: times, wave_height: [], wave_direction: [], wave_period: [], swell_wave_height: [], ocean_current_velocity: [], ocean_current_direction: [], sea_surface_temperature: [], sea_level_height_msl: [] };
  times.forEach((t, i) => {
    hourly.wave_height.push(+((dr ? 1.6 : 1.1) + 0.4 * Math.sin(i / 26)).toFixed(2));
    hourly.wave_direction.push(Math.round(dr ? 65 : 105));
    hourly.wave_period.push(dr ? 8.2 : 6.8);
    hourly.swell_wave_height.push(+((dr ? 1.1 : 0.6)).toFixed(2));
    hourly.ocean_current_velocity.push(+((dr ? 1.2 : 2.4) + 0.5 * Math.sin(i / 17)).toFixed(2));
    hourly.ocean_current_direction.push(Math.round(dr ? 255 : 330));
    hourly.sea_surface_temperature.push(dr ? 27.6 : 27.1);
    hourly.sea_level_height_msl.push(+(0.15 * Math.sin((t / H) * 2 * Math.PI / 12.42)).toFixed(3));
  });
  return json({ latitude: 0, longitude: lon, utc_offset_seconds: 0, hourly });
}

export function erddapInfo() {
  return json({ table: { columnNames: ['Row Type', 'Variable Name', 'Attribute Name', 'Data Type', 'Value'], rows: [
    ['attribute', 'NC_GLOBAL', 'time_coverage_end', 'String', new Date(Date.now() - 86400000).toISOString().slice(0, 10) + 'T12:00:00Z'],
    ['dimension', 'time', '', 'double', 'nValues=3600'],
    ['dimension', 'latitude', '', 'double', 'nValues=2000'],
    ['dimension', 'longitude', '', 'double', 'nValues=4000'],
    ['variable', 'AFAI', '', 'float', 'time, latitude, longitude'],
    ['attribute', 'AFAI', 'units', 'String', 'reflectance'],
  ] } });
}

export function erddapGrid(url) {
  const q = decodeURIComponent(url);
  const nums = [...q.matchAll(/\((-?\d+\.\d+)\)/g)].map((m) => +m[1]);
  const [la0, la1, lo0, lo1] = nums;
  const frac = lo0 < -87 ? 0.07 : lo0 < -80 ? 0.015 : 0.004; // Tulum heavy, Hilton light, Punta Cana trace
  const rows = []; let k = 1;
  const date = new Date(Date.now() - 86400000).toISOString().slice(0, 10) + 'T12:00:00Z';
  for (let la = Math.min(la0, la1); la <= Math.max(la0, la1); la += 0.015) {
    for (let lo = lo0; lo <= lo1; lo += 0.015) {
      k = (k * 16807) % 2147483647;
      const r = k / 2147483647;
      rows.push([date, +la.toFixed(3), +lo.toFixed(3), r < 0.15 ? null : r < 0.15 + frac ? 0.0004 + r * 0.0002 : -0.0002 + r * 0.0002]);
    }
  }
  return json({ table: { columnNames: ['time', 'latitude', 'longitude', 'AFAI'], columnTypes: ['String', 'float', 'float', 'float'], rows } });
}

export async function install(page) {
  await page.route('https://api.open-meteo.com/**', (r) => r.fulfill(weather(r.request().url())));
  await page.route('https://marine-api.open-meteo.com/**', (r) => r.fulfill(marine(r.request().url())));
  await page.route('https://cwcgom.aoml.noaa.gov/erddap/info/**', (r) => r.fulfill(erddapInfo()));
  await page.route('https://cwcgom.aoml.noaa.gov/erddap/griddap/**', (r) => r.fulfill(erddapGrid(r.request().url())));
}
