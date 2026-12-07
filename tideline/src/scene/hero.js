// The hero: a live 3D chart of the western Caribbean. Relief and coast come from
// Natural Earth; the sea floor tint is a shelf proxy; Esri imagery is draped
// when it loads. Thousands of sargassum rafts drift on a schematic of the real
// surface currents (Caribbean, Yucatán, Loop, Antilles) plus live wind drift,
// and beach where they hit land. Beacons show each site's beaching index.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { buildMasks } from './mask.js';
import { mercY, invMercY, tileXY, rng, smoothstep, D2R } from '../lib/geo.js';
import { esc } from '../lib/format.js';
import { HERO_BOX } from '../config.js';

const NOISE = /* glsl */`
float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),u.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x), u.y); }
float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*noise(p); p=p*2.03+17.1; a*=.5; } return s; }
`;

const COMMON = /* glsl */`
uniform vec4 uBox; // w e mercS mercN
uniform vec3 uBg; uniform vec3 uCam; uniform float uTime;
float edgeFade(vec2 uv){ return smoothstep(0.0,0.12,min(uv.x,1.-uv.x)) * smoothstep(0.0,0.16,min(uv.y,1.-uv.y)); }
vec2 lonlat(vec2 uv){ float my = mix(uBox.z,uBox.w,uv.y); return vec2(mix(uBox.x,uBox.y,uv.x), (2.*atan(exp(my*0.0174533))-1.5707963)*57.29578); }
float boxW(vec2 p, vec4 b){ vec2 a = smoothstep(b.xz-.5,b.xz+.5,p); vec2 c = 1.-smoothstep(b.yw-.5,b.yw+.5,p); return a.x*a.y*c.x*c.y; }
vec3 fogIt(vec3 c, vec3 pos){ float d = length(uCam-pos); return mix(c, uBg, 1.-exp(-pow(d*0.021,2.))); }
`;

export function createHero(container, { onSelect, onHover } = {}) {
  const BOX = HERO_BOX;
  const small = matchMedia('(max-width: 700px)').matches;
  const LON0 = -78;
  const my0 = mercY(BOX.s), my1 = mercY(BOX.n), myC = (my0 + my1) / 2;
  const W = BOX.e - BOX.w, H = my1 - my0;
  const toScene = (lon, lat, y = 0) => new THREE.Vector3(lon - LON0, y, -(mercY(lat) - myC));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);
  const labels = new CSS2DRenderer();
  labels.domElement.className = 'hero-labels';
  container.appendChild(labels.domElement);

  const BG = new THREE.Color('#05191d');
  const scene = new THREE.Scene();
  scene.background = BG;
  const camera = new THREE.PerspectiveCamera(34, 2, 0.05, 200);
  const controls = new OrbitControls(camera, labels.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.07;
  controls.minDistance = 1.2; controls.maxDistance = 34;
  controls.maxPolarAngle = 1.22; controls.minPolarAngle = 0.15;
  controls.screenSpacePanning = false; controls.zoomSpeed = 0.9;

  // --- textures from the coastline ---------------------------------------
  const M = buildMasks(BOX, small ? 2048 : 3072);
  const maskTex = new THREE.CanvasTexture(M.maskCanvas);
  maskTex.minFilter = THREE.LinearFilter; maskTex.generateMipmaps = false;
  const fieldTex = new THREE.CanvasTexture(M.fieldCanvas);
  fieldTex.minFilter = THREE.LinearFilter; fieldTex.generateMipmaps = false;
  const satCanvas = document.createElement('canvas');
  satCanvas.width = 4; satCanvas.height = 4;
  const satTex = new THREE.CanvasTexture(satCanvas);
  satTex.colorSpace = THREE.SRGBColorSpace;

  const sun = new THREE.Vector3(-0.32, 0.62, -0.72).normalize();
  const shared = {
    uBox: { value: new THREE.Vector4(BOX.w, BOX.e, my0, my1) },
    uBg: { value: new THREE.Vector3(BG.r, BG.g, BG.b) },
    uCam: { value: camera.position },
    uTime: { value: 0 },
    uMask: { value: maskTex }, uField: { value: fieldTex }, uSat: { value: satTex },
    uSatMix: { value: 0 }, uSun: { value: sun }, uSize: { value: new THREE.Vector2(W, H) },
  };

  // --- terrain --------------------------------------------------------------
  const terrainGeo = new THREE.PlaneGeometry(W, H, small ? 420 : 680, small ? 250 : 400);
  terrainGeo.rotateX(-Math.PI / 2);
  const terrain = new THREE.Mesh(terrainGeo, new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: /* glsl */`
      ${COMMON}${NOISE}
      uniform sampler2D uField; uniform vec2 uSize;
      varying vec2 vUv; varying vec3 vPos; varying float vInland; varying float vH; varying vec3 vNrm;
      float heightAt(vec2 xz, vec2 uv){
        vec2 ll = lonlat(uv);
        float inland = texture2D(uField, uv).r;
        float rough = 0.2 + 0.95*boxW(ll, vec4(-74.6,-68.3,17.4,20.1)) + 0.65*boxW(ll, vec4(-77.9,-74.2,19.7,20.5))
          + 0.5*boxW(ll, vec4(-78.4,-76.2,17.7,18.6)) + 0.85*boxW(ll, vec4(-93.,-88.4,13.,17.4)) + 0.3*boxW(ll, vec4(-67.3,-65.5,17.9,18.5));
        rough += 0.7*boxW(ll, vec4(-99.,-95.5,14.,24.)) + 0.9*boxW(ll, vec4(-76.,-60.,7.,11.4)) + 0.6*boxW(ll, vec4(-86.5,-83.,12.,15.5));
        rough *= 1.0 - 0.9*boxW(ll, vec4(-92.,-86.6,17.8,22.)) - 0.85*boxW(ll, vec4(-83.,-78.,24.5,31.)) - 0.8*boxW(ll, vec4(-79.5,-72.,21.,27.5));
        float h = smoothstep(0.5, 1.0, inland);
        float m = fbm(xz*1.15) * 0.75 + fbm(xz*4.3)*0.25;
        return 0.012 + h*(0.02 + 0.34*max(rough,0.)*m*m);
      }
      void main(){
        vUv = uv; vInland = texture2D(uField, uv).r;
        float y = heightAt(position.xz, uv);
        float e = 0.025;
        float hx = heightAt(position.xz + vec2(e, 0.), uv + vec2(e/uSize.x, 0.));
        float hz = heightAt(position.xz + vec2(0., e), uv - vec2(0., e/uSize.y));
        vNrm = normalize(vec3(-(hx - y)/e, 1., -(hz - y)/e));
        vH = y; vec3 p = position + vec3(0., y, 0.); vPos = p;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: /* glsl */`
      ${COMMON}${NOISE}
      uniform sampler2D uMask, uSat; uniform float uSatMix; uniform vec3 uSun;
      varying vec2 vUv; varying vec3 vPos; varying float vInland; varying float vH; varying vec3 vNrm;
      void main(){
        if (texture2D(uMask, vUv).r < 0.5) discard;
        vec3 n = normalize(vNrm);
        float diff = clamp(dot(n, uSun), 0., 1.);
        float coast = 1. - smoothstep(0.5, 0.6, vInland);
        vec3 sand = vec3(.86,.79,.62), jungle = vec3(.13,.29,.17), hill = vec3(.30,.36,.25), rock = vec3(.52,.49,.43);
        vec3 col = mix(jungle, hill, smoothstep(.05,.14,vH)); col = mix(col, rock, smoothstep(.16,.3,vH));
        col = mix(col, sand, coast*.8);
        col *= .82 + .32*fbm(vPos.xz*9.);
        vec3 sat = texture2D(uSat, vUv).rgb;
        col = mix(col, pow(sat, vec3(.85))*1.18, uSatMix);
        vec3 lit = col*(.36 + .9*diff);
        lit = fogIt(lit, vPos);
        gl_FragColor = vec4(mix(uBg, lit, edgeFade(vUv)), 1.);
      }`,
  }));
  scene.add(terrain);

  // --- sea --------------------------------------------------------------------
  const seaGeo = new THREE.PlaneGeometry(W, H, 1, 1);
  seaGeo.rotateX(-Math.PI / 2);
  const sea = new THREE.Mesh(seaGeo, new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: /* glsl */`varying vec2 vUv; varying vec3 vPos;
      void main(){ vUv=uv; vPos=position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: /* glsl */`
      ${COMMON}${NOISE}
      uniform sampler2D uMask, uField, uSat; uniform float uSatMix; uniform vec3 uSun;
      varying vec2 vUv; varying vec3 vPos;
      float wv(vec2 p, float t){ return noise(p*5.+vec2(t*.22,t*.14))*.65 + noise(p*13.-vec2(t*.3,-t*.2))*.35; }
      float grid(float x, float s){ float d = abs(fract(x/s+.5)-.5)*s; return 1.-smoothstep(0., fwidth(x)*1.2, d); }
      void main(){
        vec4 f = texture2D(uField, vUv); float near = f.r, shelf = f.g;
        vec3 deep = vec3(.010,.085,.115), mid = vec3(.02,.24,.30), shal = vec3(.07,.62,.62);
        vec3 col = mix(deep, mid, smoothstep(.04,.5,shelf));
        col = mix(col, shal, smoothstep(.25,.48,near));
        vec3 sat = texture2D(uSat, vUv).rgb;
        col = mix(col, sat*1.35 + vec3(0.,.012,.02), uSatMix*.8);
        float t = uTime, e = .01;
        float h0 = wv(vPos.xz,t), hx = wv(vPos.xz+vec2(e,0.),t), hz = wv(vPos.xz+vec2(0.,e),t);
        vec3 n = normalize(vec3(-(hx-h0)/e*.006, 1., -(hz-h0)/e*.006));
        vec3 v = normalize(uCam - vPos);
        float fres = pow(1.-max(dot(n,v),0.), 5.);
        float spec = pow(max(dot(n, normalize(uSun+v)),0.), 420.);
        col += fres*vec3(.03,.07,.09) + spec*vec3(1.,.93,.8)*.14;
        float land = texture2D(uMask, vUv).r;
        float surf = smoothstep(.36,.5,near)*(1.-land);
        col = mix(col, vec3(.85,.96,.94), surf*(.35+.25*sin(t*1.7 + near*60.)));
        vec2 ll = lonlat(vUv);
        float g = max(max(grid(ll.x,1.),grid(ll.y,1.))*.05, max(grid(ll.x,5.),grid(ll.y,5.))*.11);
        col = mix(col, vec3(.55,.85,.85), g);
        col = fogIt(col, vPos);
        gl_FragColor = vec4(mix(uBg, col, edgeFade(vUv)), 1.);
      }`,
  }));
  // The sea is the bottom layer: it writes no depth so point sprites resting on it are not clipped.
  sea.material.depthWrite = false;
  sea.renderOrder = -1;
  scene.add(sea);

  // --- sargassum drift ----------------------------------------------------------
  const N = small ? 4500 : 9000;
  const lon = new Float32Array(N), lat = new Float32Array(N), age = new Float32Array(N), life = new Float32Array(N);
  const beached = new Uint8Array(N);
  const pPos = new Float32Array(N * 3), pAlpha = new Float32Array(N), pSize = new Float32Array(N), pSeed = new Float32Array(N), pState = new Float32Array(N);
  const R = rng(20261206);
  const pick = () => {
    const r = R();
    if (r < 0.5) return [-61 + R() * 1.8, 11 + R() * 9];
    if (r < 0.68) return [-74 + R() * 14, 20.8 + R() * 3.5];
    return [-85 + R() * 23, 12 + R() * 7];
  };
  const spawn = (i, initial) => {
    for (let k = 0; k < 12; k++) {
      const [a, b] = initial ? [-89 + R() * 29, 11.5 + R() * 13] : pick();
      if (!M.isLand(a, b)) { lon[i] = a; lat[i] = b; break; }
    }
    beached[i] = 0; age[i] = initial ? R() * 30 : 0; life[i] = 26 + R() * 40;
  };
  for (let i = 0; i < N; i++) { spawn(i, true); pSeed[i] = R(); pSize[i] = 0.5 + R() * 0.9; }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('aAlpha', new THREE.BufferAttribute(pAlpha, 1).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('aState', new THREE.BufferAttribute(pState, 1).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));
  pGeo.setAttribute('aSeed', new THREE.BufferAttribute(pSeed, 1));
  const pMat = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 300 }, uPR: { value: renderer.getPixelRatio() } },
    vertexShader: /* glsl */`
      attribute float aAlpha, aSize, aSeed, aState; uniform float uScale, uPR;
      varying float vA, vSeed, vState;
      void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv;
        gl_PointSize = clamp(aSize*(1.+aState*.6)*uScale*uPR/-mv.z, 1.5, 11.*uPR); vA=aAlpha; vSeed=aSeed; vState=aState; }`,
    fragmentShader: /* glsl */`
      varying float vA, vSeed, vState;
      void main(){ vec2 c = gl_PointCoord-.5; float a = atan(c.y,c.x);
        float r = length(c*vec2(1.,1.25)) + .03*sin(a*3.+vSeed*40.);
        float al = smoothstep(.5,.12,r)*vA; if (al < .01) discard;
        vec3 col = mix(vec3(.62,.42,.10), vec3(.98,.76,.28), vSeed);
        col = mix(col, vec3(1.25,.72,.22), vState);
        gl_FragColor = vec4(col*(1.+.25*smoothstep(.3,0.,r)), al); }`,
    transparent: true, depthWrite: false,
  });
  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  scene.add(points);

  const g = (x, s) => Math.exp(-(x * x) / (2 * s * s));
  const wind = [0, 0];
  let density = 0.3;
  const flow = (lo, la, t, out) => {
    let u = 0, v = 0;
    const carib = g(la - 14.6, 2.4) * smoothstep(-86.5, -83, lo);
    u -= 0.55 * carib; v += 0.04 * carib;
    const turn = g(la - 17.3, 1.3) * g(lo + 85.2, 1.5);
    u -= 0.22 * turn; v += 0.5 * turn;
    const core = -86.5 + (la - 20.5) * 0.3;
    const jet = g(lo - core, 0.42) * smoothstep(17, 18.6, la) * (1 - smoothstep(22.6, 23.6, la));
    u += 0.12 * jet; v += 1.55 * jet;
    const loop = g(lo + 86, 0.8) * smoothstep(22.3, 23.2, la);
    v += 0.8 * loop * (1 - smoothstep(24.4, 25.4, la)); u += 0.7 * loop * smoothstep(24, 25.2, la);
    u += 1.0 * g(la - 23.9, 0.5) * smoothstep(-84.5, -82.5, lo);
    u -= 0.3 * g(la - 19.3, 0.9) * smoothstep(-84, -80, lo) * (1 - smoothstep(-75, -73, lo));
    const ant = smoothstep(19.7, 20.6, la) * smoothstep(-74, -71, lo);
    u -= 0.24 * ant; v += 0.07 * ant;
    u -= 0.25 * g(la - 22.6, 0.6) * smoothstep(-80, -78, lo) * (1 - smoothstep(-74, -73, lo));
    const dx = lo + 87.6, dy = la - 16.6, rr = g(Math.hypot(dx, dy), 0.9);
    u -= 0.4 * rr * dy; v += 0.4 * rr * dx;
    // eddies: analytic stream function, gently evolving
    const A = 0.07, a = 1.3, b = 1.7, p = t * 0.03;
    u += -A * b * Math.sin(a * lo + p) * Math.sin(b * la) + 0.035 * Math.cos(2.9 * lo - 2.1 * la + p) * -2.1;
    v -= A * a * Math.cos(a * lo + p) * Math.cos(b * la) + 0.035 * Math.cos(2.9 * lo - 2.1 * la + p) * 2.9;
    out[0] = u + wind[0]; out[1] = v + wind[1];
  };

  const vel = [0, 0];
  const K = 0.2; // degrees per (m/s) per animation second: 1 s ≈ 6 h of drift
  function stepParticles(dt, t) {
    const active = Math.floor(N * (0.06 + 0.94 * density ** 1.15));
    for (let i = 0; i < N; i++) {
      age[i] += dt;
      if (age[i] > life[i] || lon[i] < BOX.w + 0.2 || lon[i] > BOX.e + 0.5 || lat[i] < BOX.s || lat[i] > BOX.n) spawn(i, false);
      if (!beached[i]) {
        flow(lon[i], lat[i], t, vel);
        const nlo = lon[i] + (vel[0] * K * dt) / Math.cos(lat[i] * D2R);
        const nla = lat[i] + vel[1] * K * dt;
        if (M.isLand(nlo, nla)) { beached[i] = 1; life[i] = age[i] + 7 + R() * 10; }
        else { lon[i] = nlo; lat[i] = nla; }
      }
      const fade = Math.min(1, age[i] / 1.5, (life[i] - age[i]) / 2);
      pAlpha[i] = i < active ? Math.max(0, fade) * (beached[i] ? 1 : 0.78) : 0;
      pState[i] = beached[i];
      pPos[i * 3] = lon[i] - LON0; pPos[i * 3 + 1] = 0.006 + beached[i] * 0.01; pPos[i * 3 + 2] = -(mercY(lat[i]) - myC);
    }
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.aAlpha.needsUpdate = true;
    pGeo.attributes.aState.needsUpdate = true;
  }

  // --- beacons -----------------------------------------------------------------
  const beacons = new Map();
  const beamMat = (color) => new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Color(color) }, uT: shared.uTime },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform vec3 uC; uniform float uT; varying vec2 vUv; void main(){ float a = pow(1.-vUv.y, 1.6)*(.55+.15*sin(uT*3.+vUv.y*12.)); gl_FragColor = vec4(uC*1.6, a); }',
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const ringMat = (color) => new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Color(color) }, uT: shared.uTime, uPh: { value: Math.random() } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: /* glsl */`uniform vec3 uC; uniform float uT, uPh; varying vec2 vUv;
      void main(){ float r = length(vUv-.5)*2.; float k = fract(uT*.45+uPh);
        float ring = smoothstep(.06,0.,abs(r-k))*(1.-k); float core = smoothstep(.16,.05,r);
        float halo = smoothstep(1.,.0,r)*.12;
        gl_FragColor = vec4(uC*1.5, ring*.9 + core + halo); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  function setSites(list) {
    for (const s of list) {
      let b = beacons.get(s.id);
      if (!b) {
        const grp = new THREE.Group();
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.03, 1.3, 16, 1, true), beamMat(s.color));
        beam.position.y = 0.65;
        const ring = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), ringMat(s.color));
        ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02;
        const el = document.createElement('button');
        el.className = 'beacon'; el.type = 'button';
        el.addEventListener('click', () => onSelect?.(s.id));
        const label = new CSS2DObject(el);
        label.position.y = 1.36; label.center.set(0.5, 1);
        grp.add(beam, ring, label);
        scene.add(grp);
        b = { grp, beam, ring, el, label };
        beacons.set(s.id, b);
      }
      b.grp.position.copy(toScene(s.lon, s.lat));
      const [ax, ay] = s.anchor || [0.5, 1];
      b.label.center.set(ax, ay);
      b.label.position.y = ay < 0 ? 0.02 : 1.36;
      b.beam.material.uniforms.uC.value.set(s.color);
      b.ring.material.uniforms.uC.value.set(s.color);
      b.el.style.setProperty('--c', s.color);
      b.el.innerHTML = `<span class="b-name">${esc(s.name)}</span><span class="b-lv"><i></i>${esc(s.levelName)} · ${Math.round(s.score)}</span>`;
      b.el.setAttribute('aria-label', `${s.name}: ${s.levelName}, index ${Math.round(s.score)}. Show details`);
    }
  }
  function setSelected(id) {
    for (const [k, b] of beacons) {
      const on = k === id;
      b.el.classList.toggle('on', on);
      b.ring.scale.setScalar(on ? 1.5 : 1);
      b.beam.scale.set(on ? 1.6 : 1, on ? 1.25 : 1, on ? 1.6 : 1);
    }
  }

  // geographic labels, set like a chart
  const geo = [
    ['Gulf of Mexico', -91.2, 23.2, 'sea'], ['Caribbean Sea', -77.5, 15.9, 'sea'], ['Atlantic Ocean', -68.6, 23.9, 'sea'],
    ['Yucatán Channel', -85.2, 22.15, 'strait'], ['Cuba', -79.4, 22.05, 'land'], ['Hispaniola', -71.2, 19.25, 'land'],
    ['Jamaica', -77.3, 18.2, 'land small'], ['Yucatán', -89.3, 20.0, 'land'], ['Puerto Rico', -66.4, 18.26, 'land small'],
    ['Cozumel', -86.95, 20.42, 'land small'],
  ];
  for (const [name, lo, la, cls] of geo) {
    const el = document.createElement('div');
    el.className = `geo ${cls}`; el.textContent = name;
    const o = new CSS2DObject(el); o.position.copy(toScene(lo, la, 0.05));
    scene.add(o);
  }

  // --- post -------------------------------------------------------------------------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.6, 0.86);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // --- camera ---------------------------------------------------------------------
  let tween = null;
  const overviewPose = () => {
    const aspect = camera.aspect;
    const fitW = aspect > 1.6 ? 24 : aspect > 1.1 ? 22 : 13;
    const vFov = camera.fov * D2R;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    const d = Math.max(9, (fitW / 2) / Math.tan(hFov / 2));
    const lat0 = aspect > 1.1 ? 19.6 : 20.2;
    const tgt = toScene(aspect > 1.1 ? -77.8 : -84.5, lat0);
    const pol = aspect > 1.1 ? 0.62 : 0.55;
    return { tgt, pos: new THREE.Vector3(tgt.x, d * Math.cos(pol), tgt.z + d * Math.sin(pol)) };
  };
  const sitePose = (s) => {
    const tgt = toScene(s.lon, s.lat);
    const b = s.facing * D2R;
    const dir = new THREE.Vector3(Math.sin(b), 0, -Math.cos(b));
    const side = new THREE.Vector3(Math.sin(b + 1.2), 0, -Math.cos(b + 1.2));
    const pos = tgt.clone().addScaledVector(dir, 3.0).addScaledVector(side, 1.6).add(new THREE.Vector3(0, 3.4, 0));
    return { tgt: tgt.clone().addScaledVector(dir, -0.4), pos };
  };
  function flyTo(pose, ms = 1600) {
    if (reduced) { camera.position.copy(pose.pos); controls.target.copy(pose.tgt); return; }
    tween = { t0: performance.now(), ms, p0: camera.position.clone(), t0v: controls.target.clone(), pose };
  }
  const siteInfo = new Map();
  function focus(id) { const s = siteInfo.get(id); if (s) flyTo(sitePose(s)); }
  function overview() { flyTo(overviewPose()); }

  // --- pointer readout -------------------------------------------------------------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  labels.domElement.addEventListener('pointermove', (e) => {
    const r = labels.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(sea)[0];
    if (hit) onHover?.({ lon: hit.point.x + LON0, lat: invMercY(-hit.point.z + myC) });
  });
  ['pointerdown', 'wheel'].forEach((ev) => labels.domElement.addEventListener(ev, () => { tween = null; }, { passive: true }));

  // --- satellite drape --------------------------------------------------------------
  async function loadSatellite(z = 6) {
    const [x0, y0] = tileXY(BOX.n, BOX.w, z), [x1, y1] = tileXY(BOX.s, BOX.e, z);
    const tx0 = Math.floor(x0), tx1 = Math.floor(x1), ty0 = Math.floor(y0), ty1 = Math.floor(y1);
    const cols = tx1 - tx0 + 1, rows = ty1 - ty0 + 1;
    const big = document.createElement('canvas'); big.width = cols * 256; big.height = rows * 256;
    const bg = big.getContext('2d');
    const jobs = [];
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      jobs.push(new Promise((res, rej) => {
        const im = new Image(); im.crossOrigin = 'anonymous';
        im.onload = () => { bg.drawImage(im, (tx - tx0) * 256, (ty - ty0) * 256); res(); };
        im.onerror = rej;
        im.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`;
      }));
    }
    await Promise.all(jobs);
    const outW = Math.round((x1 - x0) * 256), outH = Math.round((y1 - y0) * 256);
    satCanvas.width = outW; satCanvas.height = outH;
    satCanvas.getContext('2d').drawImage(big, (x0 - tx0) * 256, (y0 - ty0) * 256, outW, outH, 0, 0, outW, outH);
    satTex.dispose(); satTex.needsUpdate = true;
    return true;
  }
  let satWanted = true, satReady = false;
  const satAnim = { from: 0, to: 0, t0: 0 };
  function setSatellite(on) {
    satWanted = on;
    Object.assign(satAnim, { from: shared.uSatMix.value, to: on && satReady ? 0.92 : 0, t0: performance.now() });
  }
  const satPromise = loadSatellite(6).then(() => { satReady = true; setSatellite(satWanted); return small ? true : loadSatellite(7).catch(() => true); })
    .then(() => true).catch(() => false);

  // --- loop -------------------------------------------------------------------------
  let visible = true, last = performance.now(), simT = 0, raf = 0;
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
  io.observe(container);
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false); labels.setSize(w, h); composer.setSize(w, h);
    bloom.resolution.set(w / 2, h / 2);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    pMat.uniforms.uScale.value = 95 * Math.min(1.4, h / 520);
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();
  const ov = overviewPose(); camera.position.copy(ov.pos); controls.target.copy(ov.tgt);

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!visible || document.hidden) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!reduced) { simT += dt; stepParticles(dt, simT); }
    shared.uTime.value = reduced ? 0 : simT;
    if (satAnim.t0) {
      const k = Math.min(1, (now - satAnim.t0) / 900);
      shared.uSatMix.value = satAnim.from + (satAnim.to - satAnim.from) * k * k * (3 - 2 * k);
      if (k >= 1) satAnim.t0 = 0;
    }
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / tween.ms), e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
      camera.position.lerpVectors(tween.p0, tween.pose.pos, e);
      controls.target.lerpVectors(tween.t0v, tween.pose.tgt, e);
      if (k >= 1) tween = null;
    }
    controls.target.x = Math.max(-16, Math.min(16, controls.target.x));
    controls.target.z = Math.max(-H / 2, Math.min(H / 2, controls.target.z));
    controls.update();
    composer.render();
    labels.render(scene, camera);
  }
  stepParticles(0.001, 0);
  raf = requestAnimationFrame(frame);

  return {
    setSites(list) { for (const s of list) siteInfo.set(s.id, s); setSites(list); },
    setSelected, focus, overview,
    setWind(fromDeg, kmh) {
      const to = (fromDeg + 180) * D2R, ms = (kmh / 3.6) * 0.022;
      wind[0] = Math.sin(to) * ms; wind[1] = Math.cos(to) * ms;
    },
    setDensity(d) { density = Math.max(0, Math.min(1, d)); },
    setSatellite, satellite: satPromise,
    setParticles(on) { points.visible = on; },
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); renderer.dispose(); },
  };
}
