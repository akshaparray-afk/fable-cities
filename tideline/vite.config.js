import { defineConfig } from 'vite';

// `vite build --mode artifact` makes a slim build for hosts that only allow
// a few CDNs: three.js comes from jsDelivr through an import map, Leaflet from
// its UMD script, and the fonts from Google Fonts, so dist-artifact/ holds only
// Tideline's own code and data.
const THREE = 'https://cdn.jsdelivr.net/npm/three@0.185.1';
const LEAFLET = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist';
const FONTS = 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,400..700;1,6..72,400..600&display=swap';

function cdnLibraries() {
  return {
    name: 'tideline-cdn',
    enforce: 'pre',
    resolveId(id) {
      if (id.startsWith('@fontsource') || id === 'leaflet/dist/leaflet.css') return '\0empty';
      if (id === 'leaflet') return '\0leaflet';
      if (id === 'three' || id.startsWith('three/')) return { id, external: true };
    },
    load(id) {
      if (id === '\0empty') return '';
      if (id === '\0leaflet') return 'export default window.L;';
    },
    transformIndexHtml() {
      const imports = { three: `${THREE}/build/three.module.js`, 'three/examples/jsm/': `${THREE}/examples/jsm/` };
      return [
        { tag: 'script', attrs: { type: 'importmap' }, children: JSON.stringify({ imports }), injectTo: 'head-prepend' },
        { tag: 'link', attrs: { rel: 'stylesheet', href: FONTS }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'stylesheet', href: `${LEAFLET}/leaflet.css` }, injectTo: 'head' },
        { tag: 'script', attrs: { src: `${LEAFLET}/leaflet.js` }, injectTo: 'head' },
      ];
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  server: { host: '127.0.0.1', port: 5190, strictPort: true },
  plugins: mode === 'artifact' ? [cdnLibraries()] : [],
  build: {
    target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 1200,
    outDir: mode === 'artifact' ? 'dist-artifact' : 'dist',
  },
}));
