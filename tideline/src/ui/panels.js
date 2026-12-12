// Smaller panels: headline and ranking, detail header, drivers, cams,
// season, week planner and the source list.
import { SITES, LEVELS, CAMS, SOURCES, CLIMATOLOGY, YEAR_FACTOR, levelOf } from '../config.js';
import { state, site, current, now, selectSite, setTime, setVariant } from '../data/store.js';
import { fmtSpeed, fmtHeight, fmtDay, fmtDayDate, fmtTime, fmtDir, dayKey, localParts, esc, ago, fmtDate } from '../lib/format.js';
import { sunPosition } from '../lib/geo.js';
import { seasonal } from '../data/model.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dayOf(id, t) {
  const s = SITES.find((x) => x.id === id), d = state.data[id];
  if (!d) return null;
  const k = dayKey(t, s.tz);
  return d.days.find((x) => x.key === k) || d.days[d.days.length - 1];
}
function weekOf(id) {
  const s = SITES.find((x) => x.id === id), d = state.data[id];
  const today = dayKey(Date.now(), s.tz);
  return d.days.filter((x) => x.key >= today).slice(0, 7);
}
function windPhrase(h) {
  if (h.onWind > 8) return `onshore winds of ${fmtSpeed(h.windSpd)}`;
  if (h.onWind < -5) return 'offshore winds holding weed out at sea';
  return 'light cross-shore winds';
}

// ---------- headline + ranking ----------
export function renderHero() {
  const t = now();
  const live = !state.t;
  const rows = SITES.map((s) => ({ s, d: dayOf(s.id, t), h: current(s.id) })).filter((r) => r.d && r.h);
  if (!rows.length) return;
  const byDay = [...rows].sort((a, b) => a.d.max - b.d.max);
  const best = byDay[0], worst = byDay[byDay.length - 1];
  const tz = best.s.tz;
  const when = dayKey(t, tz) === dayKey(Date.now(), tz) ? 'today' : `on ${fmtDayDate(t, tz)}`;
  let title;
  if (worst.d.level.key === 'vlow') title = `All three beaches look clear ${when}`;
  else if (best.d.level === worst.d.level) title = `${best.d.level.name} sargassum at all three beaches ${when}`;
  else title = `${best.s.name} is the clearest beach ${when}`;
  document.getElementById('finding').textContent = title;
  const { m } = localParts(t, tz);
  const peakM = CLIMATOLOGY.mx.indexOf(Math.max(...CLIMATOLOGY.mx));
  const seasonNote = seasonal('mx', t, tz) < 0.25
    ? `${MONTHS[m - 1]} is low season; arrivals usually build from March and peak around ${MONTHS[peakM]}.`
    : seasonal('mx', t, tz) > 0.6 ? `${MONTHS[m - 1]} is peak season across the Caribbean.` : `${MONTHS[m - 1]} sits on the shoulder of the season.`;
  const offline = state.status.wx === 'model' ? 'Live forecasts are unreachable, so these figures are a seasonal estimate. '
    : state.status.wx === 'snap' && state.snapAt ? `This preview cannot reach the forecast servers, so it shows real readings fetched ${snapWhen()}. ` : '';
  document.getElementById('finding-sub').textContent = offline + (worst === best
    ? seasonNote
    : `${worst.s.name} is the one to watch: ${worst.d.level.name.toLowerCase()}, peaking at ${Math.round(worst.d.max)} with ${windPhrase(worst.d.noon)}. ${seasonNote}`);
  const ranked = [...rows].sort((a, b) => a.h.score - b.h.score);
  document.getElementById('rank').innerHTML = ranked.map((r, i) => {
    const wk = weekOf(r.s.id);
    const bd = wk.reduce((a, b) => (b.max < a.max ? b : a), wk[0]);
    return `<li data-site="${r.s.id}" style="--c:${r.h.level.color};--ci:${r.h.level.ink};--w:${Math.max(3, r.h.score)}%" aria-current="${state.siteId === r.s.id}" tabindex="0">
      <span class="pos">${i + 1}</span>
      <span class="nm"><b>${esc(r.s.name)}</b><span class="bar"><i></i></span><span class="best">Best day ${bd.key === dayKey(Date.now(), r.s.tz) ? 'today' : fmtDay(bd.t, r.s.tz)} · ${live ? 'now' : fmtTime(t, r.s.tz)} ${fmtDir(r.h.windDir)} ${fmtSpeed(r.h.windSpd)}</span></span>
      <span class="sc"><b>${Math.round(r.h.score)}</b><span>${r.h.level.name}</span></span></li>`;
  }).join('');
}

// ---------- detail header ----------
export function renderDetailHead(el) {
  const s = site(), d = state.data[s.id];
  if (!d) return;
  const c = d.coords, h = current();
  const t = now();
  const day = d.daily.find((x) => dayKey(x.sunrise ?? x.t, s.tz) === dayKey(t, s.tz)) || d.daily[0];
  const sp = sunPosition(t, c.lat, c.lon);
  const variant = s.variants ? `<label for="variant">${esc(s.pick || 'Which one?')}</label>
    <select id="variant">${s.variants.map((v) => `<option value="${v.id}" ${v.id === state.variants[s.id] ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>` : '';
  el.innerHTML = `
    <div>
      <h2>${esc(s.name)}</h2>
      <p class="place">${s.variants ? `<b>${esc(c.label)}</b>. ${esc(c.note)}` : esc(s.note)} · ${c.lat.toFixed(3)}°N ${Math.abs(c.lon).toFixed(3)}°W, beach faces ${fmtDir(c.facing)}</p>
    </div>
    <dl class="facts">
      <div><dt>Local time</dt><dd>${fmtTime(Date.now(), s.tz)}</dd></div>
      <div><dt>Sunrise · sunset</dt><dd>${day?.sunrise ? `${fmtTime(day.sunrise, s.tz)} · ${fmtTime(day.sunset, s.tz)}` : '–'}</dd></div>
      <div><dt>Sun now</dt><dd>${sp.elevation > 0 ? `${Math.round(sp.elevation)}° up, ${fmtDir(sp.azimuth)}` : 'Below horizon'}</dd></div>
      <div><dt>Index ${state.t ? fmtTime(t, s.tz) : 'now'}</dt><dd style="color:${h.level.ink}">${Math.round(h.score)} ${h.level.name.toLowerCase()}</dd></div>
      ${variant ? `<div class="variant">${variant}</div>` : ''}
    </dl>`;
  el.querySelector('#variant')?.addEventListener('change', (e) => setVariant(s.id, e.target.value));
}

// ---------- drivers ----------
export function renderDrivers(el) {
  const h = current(); const s = site();
  if (!h) return;
  document.getElementById('drivers-when').textContent = state.t ? fmtDayDate(now(), s.tz) + ' ' + fmtTime(now(), s.tz) : 'Right now';
  const div = (v, max, color) => {
    const w = Math.min(50, (Math.abs(v) / max) * 50);
    return `<span class="drv-bar"><i style="background:${color};left:${v >= 0 ? 50 : 50 - w}%;width:${w}%"></i></span>`;
  };
  const supplyTxt = h.supplyFrom === 'satellite' ? 'satellite, last 7 days' : 'seasonal norm';
  el.innerHTML = `<div class="drv">
    <div class="drv-row"><div class="drv-top"><span>Weed offshore <small>(${supplyTxt})</small></span><b>${Math.round(h.A * 100)}%</b></div>
      <span class="drv-bar uni"><i style="background:var(--weed);left:0;width:${Math.round(h.A * 100)}%"></i></span></div>
    <div class="drv-row"><div class="drv-top"><span>Wind ${h.onWind >= 0 ? 'toward' : 'away from'} beach</span><b>${fmtSpeed(Math.abs(h.onWind))}</b></div>${div(h.onWind, 35, h.onWind >= 0 ? '#a8741a' : '#2b84b6')}</div>
    <div class="drv-row"><div class="drv-top"><span>Current ${h.onCur >= 0 ? 'toward' : 'away from'} beach</span><b>${fmtSpeed(Math.abs(h.onCur), 1)}</b></div>${div(h.onCur, 3, h.onCur >= 0 ? '#a8741a' : '#2b84b6')}</div>
    <div class="drv-row"><div class="drv-top"><span>Swell breaking on the beach</span><b>${fmtHeight(h.waveOn)}</b></div>${div(h.waveOn, 2.5, '#5d8aa3')}</div>
    <p class="drv-note">Push toward shore: <b>${Math.round(h.T * 100)}%</b>. ${h.T > 0.7 ? 'Anything offshore will reach the sand.' : h.T < 0.3 ? 'Conditions are holding weed off the beach.' : 'Some drift toward shore.'}</p>
    <div class="drv-sum" style="--ci:${h.level.ink}"><b>${Math.round(h.score)}</b><span>${h.level.name}</span><small class="muted">${h.level.es} on the Quintana Roo scale</small></div>
  </div>`;
}

// ---------- cams ----------
function ytEmbed(input) {
  const s = input.trim();
  let m = s.match(/(?:youtu\.be\/|v=|\/live\/|\/embed\/|\/shorts\/)([\w-]{11})/);
  if (m) return `https://www.youtube-nocookie.com/embed/${m[1]}?autoplay=1&mute=1&playsinline=1`;
  m = s.match(/channel\/(UC[\w-]{20,})/);
  if (m) return `https://www.youtube-nocookie.com/embed/live_stream?channel=${m[1]}&autoplay=1&mute=1`;
  if (/^[\w-]{11}$/.test(s)) return `https://www.youtube-nocookie.com/embed/${s}?autoplay=1&mute=1&playsinline=1`;
  return null;
}
export function renderCams(el) {
  const s = site();
  let pinned = '';
  try { pinned = localStorage.getItem('tideline.cam.' + s.id) || ''; } catch { /* ignore */ }
  const src = pinned && ytEmbed(pinned);
  el.innerHTML = `
    ${src ? `<div class="embed"><iframe src="${esc(src)}" title="Pinned live stream for ${esc(s.name)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe></div>` : ''}
    <div class="cams">${(CAMS[s.id] || []).map((c) => `
      <a class="cam" href="${esc(c.url)}" target="_blank" rel="noopener"><span class="live">LIVE</span><b>${esc(c.name)}</b><span>${esc(c.by)}${c.km ? ` · ${c.km} km away` : ''} ↗</span></a>`).join('')}</div>
    <div class="pin-cam">
      <form id="pin-form">
        <input id="pin-url" type="url" inputmode="url" placeholder="Paste a YouTube live link to pin it here" value="${esc(pinned)}" aria-label="YouTube live link" />
        <button class="primary" type="submit">Pin</button>
        ${pinned ? '<button type="button" id="pin-clear">Remove</button>' : ''}
      </form>
      <p class="fine" id="pin-msg">Cam operators rarely allow embedding, so their pages open in a new tab. A YouTube live stream you pin plays here and is remembered on this device.</p>
    </div>`;
  el.querySelector('#pin-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = el.querySelector('#pin-url').value;
    if (!ytEmbed(v)) { el.querySelector('#pin-msg').textContent = 'That does not look like a YouTube video or live link.'; return; }
    try { localStorage.setItem('tideline.cam.' + s.id, v); } catch { /* ignore */ }
    renderCams(el);
  });
  el.querySelector('#pin-clear')?.addEventListener('click', () => {
    try { localStorage.removeItem('tideline.cam.' + s.id); } catch { /* ignore */ }
    renderCams(el);
  });
}

// ---------- season ----------
export function renderSeason(el) {
  const s = site();
  const clim = CLIMATOLOGY[s.region];
  const m = localParts(now(), s.tz).m - 1;
  const peak = clim.indexOf(Math.max(...clim));
  document.getElementById('season-title').textContent = `${s.region === 'mx' ? 'Mexican Caribbean' : 'Eastern Dominican Republic'} peaks in ${MONTHS[peak]}`;
  document.getElementById('season-sub').textContent = `Typical peak index by month; ${MONTHS[m]} is highlighted`;
  const draw = () => {
    const W = el.clientWidth, H = el.clientHeight;
    if (!W || !H) return;
    const L = 2, R = 2, T = 24, B = 28, bw = (W - L - R) / 12;
    const vals = clim.map((a) => 100 * Math.min(1, a * YEAR_FACTOR) ** 0.72 * 0.6);
    let out = '';
    vals.forEach((v, i) => {
      const lv = levelOf(v), x = L + i * bw, bh = (v / 100) * (H - T - B);
      const cur = i === m;
      out += `<rect x="${(x + bw * 0.14).toFixed(1)}" y="${(H - B - bh).toFixed(1)}" width="${(bw * 0.72).toFixed(1)}" height="${bh.toFixed(1)}" fill="${lv.color}" opacity="${cur ? 1 : 0.45}"/>`;
      out += `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle" ${cur ? 'fill="#0c2a33" font-weight="600"' : ''}>${W < 420 ? MONTHS[i][0] : MONTHS[i]}</text>`;
      if (cur) out += `<text x="${(x + bw / 2).toFixed(1)}" y="${(H - B - bh - 8).toFixed(1)}" text-anchor="middle" fill="#0c2a33" font-weight="600">${Math.round(v)}</text>`;
    });
    out += `<line x1="0" x2="${W}" y1="${H - B + 0.5}" y2="${H - B + 0.5}" stroke="#0c2a33"/>`;
    sv.setAttribute('viewBox', `0 0 ${W} ${H}`);
    sv.innerHTML = out;
  };
  let sv = el.querySelector('svg');
  if (!sv) {
    sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    el.appendChild(sv);
    const seasonRO = new ResizeObserver(() => el._draw?.());
    seasonRO.observe(el);
  }
  el._draw = draw;
  draw();
}

// ---------- week planner ----------
let weekRO = null;
export function renderWeek(el) {
  const ref = SITES[0];
  const tall = el.parentElement.clientWidth < 700;
  const selKey = dayKey(now(), ref.tz);
  const todayKey = dayKey(Date.now(), ref.tz);
  const weeks = SITES.map((s) => { const wk = weekOf(s.id); return { s, wk, best: wk.reduce((a, b) => (b.max < a.max ? b : a), wk[0]) }; });
  const head = (d) => `<div class="wk-h"><b>${d.key === todayKey ? 'Today' : fmtDay(d.t, ref.tz)}</b>${fmtDayDate(d.t, ref.tz).split(' ').slice(1).join(' ')}</div>`;
  const cell = (w, d) => `<button type="button" class="wk-cell ${d === w.best ? 'best' : ''} ${d.key === selKey && state.t ? 'now' : ''}" style="--c:${d.level.color}" data-site="${w.s.id}" data-t="${d.t}" aria-label="${esc(w.s.name)} ${fmtDayDate(d.t, w.s.tz)}: ${d.level.name}, peak ${Math.round(d.max)}">
      <b>${Math.round(d.max)}</b><span>${d.level.name}</span></button>`;
  const siteLabel = (s) => `<div class="wk-site" style="--c:${s.hue}"><i></i>${esc(tall ? s.short : s.name)}</div>`;
  let html = '<div></div>';
  if (tall) {
    html += weeks.map((w) => siteLabel(w.s)).join('');
    weeks[0].wk.forEach((d, i) => { html += head(d) + weeks.map((w) => (w.wk[i] ? cell(w, w.wk[i]) : '<div></div>')).join(''); });
  } else {
    html += weeks[0].wk.map(head).join('');
    for (const w of weeks) html += siteLabel(w.s) + w.wk.map((d) => cell(w, d)).join('');
  }
  el.classList.toggle('tall', tall);
  el.innerHTML = html;
  el.querySelectorAll('.wk-cell').forEach((b) => b.addEventListener('click', () => {
    selectSite(b.dataset.site); setTime(+b.dataset.t);
  }));
  if (!weekRO) {
    let lastTall = tall;
    weekRO = new ResizeObserver(() => { const t = el.parentElement.clientWidth < 700; if (t !== lastTall) { lastTall = t; renderWeek(el); } });
    weekRO.observe(el.parentElement);
  }
}

// ---------- sources ----------
export function renderSources(el) {
  const st = state.status;
  const map = { wx: st.wx, marine: st.marine, afai: st.afai, gibs: st.imagery, esri: st.imagery };
  const txt = {
    live: ['#7fd18b', 'Live'], partial: ['#e9c44a', 'Partly live'], model: ['#9fb7ba', 'Offline estimate in use'],
    off: ['#9fb7ba', 'Not reachable, seasonal norm in use'], cloudy: ['#e9c44a', 'Reached, but clouds hide the coast this week'],
    pending: ['#9fb7ba', 'Connecting'],
    snap: ['#8ec5e8', `Real data fetched ${snapWhen()}`],
  };
  el.innerHTML = SOURCES.map((s) => {
    const [c, label] = txt[map[s.id]] || txt.pending;
    let extra = '';
    if (s.id === 'afai') {
      const a = SITES.map((x) => state.data[x.id]?.afai).find(Boolean);
      if (a?.date) extra = ` · composite to ${fmtDate(Date.parse(a.date), 'UTC')}`;
    }
    return `<li style="--st:${c}"><i></i><span><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a></span><small>${esc(s.by)} · ${label}${extra}</small></li>`;
  }).join('') + (state.snapAt ? `<li style="--st:transparent"><i></i><span class="muted">Readings fetched ${ago(state.snapAt)}; this copy cannot refresh them</span></li>`
    : state.loadedAt ? `<li style="--st:transparent"><i></i><span class="muted">Updated ${ago(state.loadedAt)}, refreshes every 15 min</span></li>` : '');
}

/** "01:10 Cancún time" (or with the day when it is not today), for the snapshot in use. */
export function snapWhen(short = false) {
  const t = state.snapAt, tz = 'America/Cancun';
  if (!t) return '';
  const day = dayKey(t, tz) === dayKey(Date.now(), tz) ? '' : `${fmtDay(t, tz)} `;
  return short ? `${day}${fmtTime(t, tz)}` : `${day}at ${fmtTime(t, tz)} Cancún time`;
}

export function statusSummary() {
  const st = state.status;
  const vals = [st.wx, st.marine];
  if (vals.every((v) => v === 'live')) return { color: '#7fd18b', text: st.afai === 'live' ? 'Live · satellite on' : 'Live forecasts' };
  if (vals.every((v) => v === 'snap' || v === 'live')) return { color: '#8ec5e8', text: `Readings from ${snapWhen(true)}` };
  if (vals.some((v) => v === 'live' || v === 'partial')) return { color: '#e9c44a', text: 'Partly live' };
  if (vals.some((v) => v === 'pending')) return { color: '#9fb7ba', text: 'Connecting…' };
  return { color: '#9fb7ba', text: 'Offline estimate' };
}

export const levelsHtml = () => LEVELS.map((l, i) => `<li style="--c:${l.color}"><i></i><b>${l.name}<small>${l.es} · ${i ? LEVELS[i - 1].max : 0}–${Math.min(100, l.max - 1)}</small></b><span>${l.advice}</span></li>`).join('');
