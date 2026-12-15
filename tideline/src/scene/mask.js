// Rasterises the bundled Natural Earth coastline into Web-Mercator textures:
//   mask  — crisp land/sea (2048 px wide), also used by the drift simulation
//   field — R: short blur (inland distance, drives relief and surf),
//           G: wide blur (continental shelf proxy, drives turquoise shallows)
import coast from '../data/coast.json';
import { mercY } from '../lib/geo.js';

function boxBlur(src, w, h, r, passes = 3) {
  let a = src, b = new Float32Array(w * h);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) { // horizontal
      let acc = 0; const row = y * w;
      for (let x = -r; x <= r; x++) acc += a[row + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        b[row + x] = acc / (2 * r + 1);
        acc += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) { // vertical
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += b[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = acc / (2 * r + 1);
        acc += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
    }
  }
  return a;
}

export function buildMasks(box, width = 2048) {
  const my0 = mercY(box.s), my1 = mercY(box.n);
  const height = Math.round(width * (my1 - my0) / (box.e - box.w));
  const toPx = (lon, lat, W, H) => [((lon - box.w) / (box.e - box.w)) * W, ((my1 - mercY(lat)) / (my1 - my0)) * H];

  const draw = (W, H) => {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#fff';
    for (const ring of coast.rings) {
      g.beginPath();
      ring.forEach(([lon, lat], i) => { const [x, y] = toPx(lon, lat, W, H); i ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.closePath(); g.fill();
    }
    return cv;
  };

  const maskCanvas = draw(width, height);
  const md = maskCanvas.getContext('2d').getImageData(0, 0, width, height).data;
  const land = new Uint8Array(width * height);
  for (let i = 0; i < land.length; i++) land[i] = md[i * 4] > 127 ? 1 : 0;

  const fw = width >> 1, fh = height >> 1;
  const small = draw(fw, fh).getContext('2d').getImageData(0, 0, fw, fh).data;
  const base = new Float32Array(fw * fh);
  for (let i = 0; i < base.length; i++) base[i] = small[i * 4] / 255;
  const inland = boxBlur(base.slice(), fw, fh, 3);
  const shelf = boxBlur(base.slice(), fw, fh, 14);
  const fieldCanvas = document.createElement('canvas'); fieldCanvas.width = fw; fieldCanvas.height = fh;
  const fg = fieldCanvas.getContext('2d');
  const img = fg.createImageData(fw, fh);
  for (let i = 0; i < base.length; i++) {
    img.data[i * 4] = Math.round(inland[i] * 255);
    img.data[i * 4 + 1] = Math.round(Math.min(1, shelf[i] * 2.2) * 255);
    img.data[i * 4 + 2] = 0; img.data[i * 4 + 3] = 255;
  }
  fg.putImageData(img, 0, 0);

  const isLand = (lon, lat) => {
    const x = Math.floor(((lon - box.w) / (box.e - box.w)) * width);
    const y = Math.floor(((my1 - mercY(lat)) / (my1 - my0)) * height);
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    return land[y * width + x] === 1;
  };
  return { maskCanvas, fieldCanvas, width, height, isLand, my0, my1 };
}
