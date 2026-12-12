// Bundled imagery. A copy built for a sandboxed preview ships NASA GIBS images
// stitched at build time (sat/manifest.json, written by scripts/snapshot.mjs),
// because remote image tiles cannot load there. A normal build has no manifest
// and keeps loading tiles live.
import { coordsOf } from './store.js';

let p = null;
export function localSat() {
  if (!p) {
    p = fetch('./sat/manifest.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => (m && m.locs ? m : null))
      .catch(() => null);
  }
  return p;
}

let ready = null;
localSat().then((m) => { ready = m; });
/** The manifest once loaded, else null. */
export const localNow = () => ready;

/** Manifest key for a site's current location (its variant, if it has them). */
export function locKey(s) {
  const c = coordsOf(s);
  return s.variants ? `${s.id}-${c.id}` : s.id;
}
