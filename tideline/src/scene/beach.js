// Beach digital twin: a small 3D beach that redraws the selected site's
// conditions — sea state from the wave forecast, tide from sea level, the sun
// at its true position for the hour, wind on the palms and flag, floating
// sargassum windrows and a wrack line whose size follows the beaching index.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { rng, clamp, D2R } from '../lib/geo.js';

const WAVES = [ // direction offset (deg), wavelength (m), relative amplitude
  [0, 34, 1], [18, 21, 0.55], [-25, 13, 0.35], [8, 7, 0.18],
];

export function createBeach(container) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1.5, 0.3, 900);
  camera.position.set(-17, 8.5, -47);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(2, 0.8, 4);
  controls.enableDamping = true; controls.enablePan = false;
  controls.minDistance = 14; controls.maxDistance = 85;
  controls.maxPolarAngle = 1.42; controls.minPolarAngle = 0.5;
  controls.minAzimuthAngle = -2.4; controls.maxAzimuthAngle = 0.2;

  const hemi = new THREE.HemisphereLight(0xbfe9ff, 0xd9c49a, 0.9);
  const sunL = new THREE.DirectionalLight(0xfff1d6, 2.4);
  scene.add(hemi, sunL, sunL.target);

  // --- sky -----------------------------------------------------------------
  const skyU = { uSun: { value: new THREE.Vector3(0, 1, 0) }, uDay: { value: 1 }, uCloud: { value: 0.3 } };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 16), new THREE.ShaderMaterial({
    uniforms: skyU, side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: /* glsl */`
      uniform vec3 uSun; uniform float uDay, uCloud; varying vec3 vDir;
      float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
      void main(){
        vec3 d = normalize(vDir); float up = max(d.y, 0.);
        float sunUp = uSun.y;
        vec3 zen = mix(vec3(.02,.04,.11), vec3(.16,.42,.78), uDay);
        vec3 hor = mix(vec3(.08,.13,.24), vec3(.72,.86,.95), uDay);
        float dusk = exp(-pow(sunUp*6., 2.));
        hor = mix(hor, vec3(1.,.55,.32), dusk*.75);
        vec3 col = mix(hor, zen, pow(up, .55));
        col = mix(col, vec3(.62,.66,.7)*max(uDay,.15), uCloud*.45);
        float s = max(dot(d, normalize(uSun)), 0.);
        col += vec3(1.,.85,.6)*(pow(s, 900.)*12. + pow(s, 12.)*.35*(1.-uCloud*.6))*step(-.05, sunUp);
        float star = step(.9985, h(floor(d*420.)))*(1.-uDay)*smoothstep(0.,.25,d.y);
        col += star;
        if (d.y < 0.) col = mix(col, hor*.6, smoothstep(0.,-.2,d.y));
        gl_FragColor = vec4(col, 1.);
      }`,
  }));
  scene.add(sky);

  // --- sand ----------------------------------------------------------------
  const sandH = (x, z) => {
    let y = -z * 0.065;
    if (z < -16) y += 0.9 * clamp((-16 - z) / 12) ** 1.5 + 0.35 * Math.sin(x * 0.11) * clamp((-18 - z) / 10);
    y += 0.06 * Math.sin(x * 0.7 + z * 0.4) * Math.sin(x * 0.23 - z * 0.9);
    return y;
  };
  const sandGeo = new THREE.PlaneGeometry(240, 150, 200, 120);
  sandGeo.rotateX(-Math.PI / 2);
  sandGeo.translate(0, 0, -15);
  const sp = sandGeo.attributes.position;
  const sandCol = new Float32Array(sp.count * 3);
  const dry = new THREE.Color('#efe1c1'), wet = new THREE.Color('#b9a37a'), under = new THREE.Color('#d8caa6');
  const R0 = rng(7);
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i), z = sp.getZ(i);
    sp.setY(i, sandH(x, z));
    const c = z > 0.5 ? under : z > -3.5 ? wet.clone().lerp(dry, clamp((-z - 0.5) / 3)) : dry;
    const j = 0.94 + R0() * 0.1;
    sandCol[i * 3] = c.r * j; sandCol[i * 3 + 1] = c.g * j; sandCol[i * 3 + 2] = c.b * j;
  }
  sandGeo.setAttribute('color', new THREE.BufferAttribute(sandCol, 3));
  sandGeo.computeVertexNormals();
  scene.add(new THREE.Mesh(sandGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })));

  // --- sea -----------------------------------------------------------------
  const seaU = {
    uTime: { value: 0 }, uAmp: { value: 0.4 }, uDir: { value: 0 }, uTide: { value: 0 }, uPeriod: { value: 7 },
    uSun: skyU.uSun, uDay: skyU.uDay, uSarg: { value: 0 }, uCam: { value: camera.position },
  };
  const waveGLSL = WAVES.map(([o, L, a], i) => `
    { float ang = uDir + ${(o * D2R).toFixed(4)}; vec2 dir = vec2(sin(ang), -cos(ang));
      float k = 6.2832/${L.toFixed(1)}; float w = sqrt(9.81*k); float A = uAmp*${a.toFixed(2)}*shoal;
      float ph = k*dot(dir, p.xz) - w*uTime*${(1 + i * 0.07).toFixed(2)};
      d.xz += dir*(A*.6)*cos(ph); d.y += A*sin(ph); }`).join('');
  const seaGeo = new THREE.PlaneGeometry(240, 110, 220, 110);
  seaGeo.rotateX(-Math.PI / 2);
  seaGeo.translate(0, 0, 50);
  const sea = new THREE.Mesh(seaGeo, new THREE.ShaderMaterial({
    uniforms: seaU, transparent: true,
    vertexShader: /* glsl */`
      uniform float uTime, uAmp, uDir, uTide, uPeriod; varying vec3 vPos; varying float vDepth; varying float vCrest;
      float sandH(vec2 q){ return -q.y*0.065; }
      void main(){
        vec3 p = position; float depth0 = uTide - sandH(p.xz);
        float shoal = smoothstep(0.1, 3.5, depth0);
        vec3 d = vec3(0.);
        ${waveGLSL}
        float swash = sin(uTime*6.2832/uPeriod)*.12*uAmp*2.2;
        p += d; p.y += uTide + swash*(1.-shoal);
        vPos = p; vDepth = p.y - sandH(p.xz); vCrest = d.y/(uAmp+.01);
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uSun, uCam; uniform float uDay, uTime, uSarg; varying vec3 vPos; varying float vDepth; varying float vCrest;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.99,78.23)))*43758.5); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      void main(){
        vec3 n = normalize(cross(dFdx(vPos), dFdy(vPos))); if (n.y<0.) n=-n;
        vec2 q = vPos.xz*.6 + vec2(uTime*.25, uTime*.17);
        n = normalize(n + vec3(noise(q)-.5, 0., noise(q+7.3)-.5)*.18);
        vec3 v = normalize(uCam - vPos);
        float fres = pow(1.-max(dot(n,v),0.), 4.);
        vec3 shallow = vec3(.25,.86,.82), mid = vec3(.03,.55,.62), deep = vec3(.02,.24,.38);
        vec3 col = mix(shallow, mid, smoothstep(.2, 2.2, vDepth));
        col = mix(col, deep, smoothstep(2., 7., vDepth));
        col = mix(col, vec3(.42,.36,.16), uSarg*.42*smoothstep(4.,.3,vDepth));
        col *= mix(.32, 1., uDay);
        vec3 skyc = mix(vec3(.03,.05,.1), vec3(.62,.8,.95), uDay);
        col = mix(col, skyc, fres*.55);
        float spec = pow(max(dot(n, normalize(normalize(uSun)+v)), 0.), 260.)*step(0., uSun.y);
        col += vec3(1.,.92,.78)*spec*2.2;
        float foam = smoothstep(.5, .05, vDepth) + smoothstep(.75, 1., vCrest)*.6;
        foam *= .55 + .45*noise(vPos.xz*2.1 + uTime*.6);
        col = mix(col, vec3(.95)*mix(.15,1.,uDay), clamp(foam,0.,1.)*.85);
        float alpha = mix(.58, .96, smoothstep(.1, 2.5, vDepth));
        gl_FragColor = vec4(col, max(alpha, foam*.9));
      }`,
  }));
  scene.add(sea);

  // --- sargassum ----------------------------------------------------------------
  const blob = new THREE.IcosahedronGeometry(1, 1);
  const bp = blob.attributes.position, R1 = rng(42);
  for (let i = 0; i < bp.count; i++) bp.setXYZ(i, bp.getX(i) * (1.3 + R1() * 0.3), bp.getY(i) * 0.22, bp.getZ(i) * (0.9 + R1() * 0.3));
  blob.computeVertexNormals();
  const FLOAT_MAX = 700, WRACK_MAX = 1100;
  const floatMesh = new THREE.InstancedMesh(blob, new THREE.MeshStandardMaterial({ color: '#9c7424', roughness: 0.85 }), FLOAT_MAX);
  const wrackMesh = new THREE.InstancedMesh(blob, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 }), WRACK_MAX);
  floatMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(floatMesh, wrackMesh);
  const R2 = rng(99);
  const floats = Array.from({ length: FLOAT_MAX }, (_, i) => {
    const row = Math.floor(R2() * 7); // windrows
    return { row, u: R2() * 2 - 1, off: R2(), s: 0.25 + R2() * 0.6, rot: R2() * 6.28, rank: i / FLOAT_MAX };
  });
  const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3();
  const wrackCol = new THREE.Color();
  function layoutWrack(amount, old) {
    const R = rng(5);
    let n = 0;
    for (let i = 0; i < WRACK_MAX; i++) {
      const rank = i / WRACK_MAX;
      const isOld = rank > 0.62;
      const show = isOld ? (rank - 0.62) / 0.38 < old : rank / 0.62 < amount;
      const x = (R() * 2 - 1) * 105;
      const z = isOld ? -4.2 - R() * 4.5 : -0.6 - Math.abs(R() + R() - 1) * 3.4;
      const s = (isOld ? 0.35 : 0.3) + R() * 0.55;
      tmpP.set(x, sandH(x, z) + 0.04, z);
      tmpQ.setFromEuler(tmpE.set((R() - 0.5) * 0.3, R() * 6.28, (R() - 0.5) * 0.3));
      tmpS.set(s * (1 + R()), s * (show ? 1 : 0.0001), s);
      wrackMesh.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, show ? tmpS : tmpS.setScalar(0.0001)));
      wrackCol.set(isOld ? '#4a3a1c' : R() < 0.5 ? '#8e6a22' : '#a57f2e').multiplyScalar(0.85 + R() * 0.3);
      wrackMesh.setColorAt(i, wrackCol);
      if (show) n++;
    }
    wrackMesh.instanceMatrix.needsUpdate = true;
    if (wrackMesh.instanceColor) wrackMesh.instanceColor.needsUpdate = true;
    return n;
  }

  // --- palms, sign, flag ------------------------------------------------------------
  const frondTex = (() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 256;
    const g = c.getContext('2d');
    g.strokeStyle = '#3f6b2a'; g.lineWidth = 3; g.beginPath(); g.moveTo(32, 0); g.lineTo(32, 256); g.stroke();
    for (let y = 8; y < 250; y += 7) {
      const w = 30 * Math.sin((y / 256) * Math.PI) + 4;
      g.strokeStyle = y % 14 ? '#4f8a33' : '#3d7428'; g.lineWidth = 3.2;
      g.beginPath(); g.moveTo(32, y); g.quadraticCurveTo(32 - w * 0.5, y + 6, 32 - w, y + 16); g.stroke();
      g.beginPath(); g.moveTo(32, y); g.quadraticCurveTo(32 + w * 0.5, y + 6, 32 + w, y + 16); g.stroke();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const frondGeo = (() => {
    const gg = new THREE.PlaneGeometry(1.6, 5.2, 1, 10);
    gg.translate(0, 2.6, 0); gg.rotateX(-Math.PI / 2);
    const p = gg.attributes.position;
    for (let i = 0; i < p.count; i++) { const z = p.getZ(i); p.setY(i, -0.055 * z * z + 0.25 * -z * 0.2); }
    gg.computeVertexNormals(); return gg;
  })();
  const frondMat = new THREE.MeshStandardMaterial({ map: frondTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#8a7357', roughness: 1 });
  const palms = [];
  [[-30, -26, 9.5, 0.2], [-19, -31, 8, -0.15], [12, -27, 10.5, 0.1], [28, -33, 8.5, -0.2], [-48, -30, 9, 0.12]].forEach(([x, z, h, lean], k) => {
    const base = new THREE.Vector3(x, sandH(x, z) - 0.2, z);
    const curve = new THREE.CatmullRomCurve3([base, base.clone().add(new THREE.Vector3(lean * 3, h * 0.5, 1.2)), base.clone().add(new THREE.Vector3(lean * 7, h, 2.4))]);
    const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.24, 8), trunkMat);
    const crown = new THREE.Group();
    crown.position.copy(curve.getPoint(1));
    for (let i = 0; i < 9; i++) {
      const f = new THREE.Mesh(frondGeo, frondMat);
      f.rotation.y = (i / 9) * Math.PI * 2 + k; f.rotation.x = -0.15 + (i % 2) * 0.25;
      crown.add(f);
    }
    scene.add(trunk, crown);
    palms.push({ crown, ph: k * 1.7 });
  });
  const sign = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.2, 8), new THREE.MeshStandardMaterial({ color: '#d9d9d9' }));
  post.position.y = 1.6;
  const discMat = new THREE.MeshStandardMaterial({ color: '#4b9c4e', emissive: '#4b9c4e', emissiveIntensity: 0.35 });
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.08, 32), discMat);
  disc.rotation.x = Math.PI / 2; disc.position.y = 3.3;
  sign.add(post, disc); sign.position.set(-15, sandH(-15, -12), -12); sign.rotation.y = 0.6; sign.scale.setScalar(0.8);
  scene.add(sign);
  const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 6, 8), post.material);
  flagPole.position.set(4, sandH(4, -12) + 3, -12);
  const flagGeo = new THREE.PlaneGeometry(1.8, 1.1, 12, 4);
  flagGeo.translate(0.9, 0, 0);
  const flagBase = flagGeo.attributes.position.array.slice();
  const flag = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({ color: '#e0b62a', side: THREE.DoubleSide, roughness: 0.7 }));
  flag.position.set(4, flagPole.position.y + 2.4, -12);
  scene.add(flagPole, flag);

  // --- state & update -----------------------------------------------------------------
  const S = { amp: 0.4, period: 7, windRel: 0, wind: 15, float: 0, wrack: 0, old: 0, drift: 0 };
  function update(c) {
    const rel = (deg) => (deg - c.facing) * D2R;
    S.amp = clamp((c.wave ?? 1) * 0.36, 0.05, 1.3);
    S.period = clamp(c.wavePer ?? 7, 4, 14);
    seaU.uAmp.value = S.amp; seaU.uPeriod.value = S.period;
    seaU.uDir.value = rel(c.waveDir ?? c.facing) * 0.5; // refraction bends crests toward shore-parallel
    seaU.uTide.value = clamp(c.sea ?? 0, -0.5, 0.5);
    S.windRel = rel(c.windDir ?? c.facing); S.wind = c.windSpd ?? 15;
    S.float = clamp(c.score / 72) ** 0.9;
    S.drift = c.onWind > 0 ? 1 : -0.4;
    seaU.uSarg.value = clamp((c.score - 30) / 60);
    const n = layoutWrack(clamp((c.score - 4) / 70) ** 0.85, clamp((c.score - 38) / 50));
    discMat.color.set(c.levelColor); discMat.emissive.set(c.levelColor);
    // lifeguard flag follows the surf: green < 1 m, yellow < 2 m, red above
    flag.material.color.set((c.wave ?? 1) < 1 ? '#4b9c4e' : (c.wave ?? 1) < 2 ? '#e0b62a' : '#c23a32');
    const el = c.sun.elevation * D2R, az = rel(c.sun.azimuth);
    const dir = new THREE.Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    skyU.uSun.value.copy(dir);
    const day = clamp((c.sun.elevation + 6) / 14);
    skyU.uDay.value = day; skyU.uCloud.value = clamp((c.cloud ?? 30) / 100);
    sunL.position.copy(dir.clone().multiplyScalar(100)); sunL.target.position.set(0, 0, 0);
    sunL.intensity = 2.6 * clamp(c.sun.elevation / 20) * (1 - 0.5 * skyU.uCloud.value) + 0.04;
    sunL.color.set(c.sun.elevation < 10 ? '#ffc690' : '#fff1d6');
    hemi.intensity = 0.55 + 0.45 * day;
    hemi.color.set(day > 0.3 ? '#bfe9ff' : '#7f95c4');
    renderer.toneMappingExposure = 1.0 + 0.1 * day;
    return { floating: Math.round(S.float * FLOAT_MAX), wrack: n };
  }

  function wavesAt(x, z, t) {
    let y = 0; const depth = 0.065 * z;
    const shoal = clamp((depth - 0.1) / 3.4);
    WAVES.forEach(([o, L, a], i) => {
      const ang = seaU.uDir.value + o * D2R, dx = Math.sin(ang), dz = -Math.cos(ang);
      const k = 6.2832 / L, w = Math.sqrt(9.81 * k);
      y += S.amp * a * shoal * Math.sin(k * (dx * x + dz * z) - w * t * (1 + i * 0.07));
    });
    return y + seaU.uTide.value;
  }

  let visible = true, last = performance.now(), t = 0, raf = 0;
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
  io.observe(container);
  const ro = new ResizeObserver(() => {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  });
  ro.observe(container);

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!visible || document.hidden) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!reduced) t += dt;
    seaU.uTime.value = t;
    const wsp = clamp(S.wind / 40);
    for (const p of palms) {
      p.crown.rotation.z = Math.sin(t * (1.2 + wsp) + p.ph) * 0.05 * (0.4 + wsp) + Math.sin(S.windRel) * 0.12 * wsp;
      p.crown.rotation.x = Math.cos(S.windRel) * -0.1 * wsp + Math.sin(t * 1.7 + p.ph) * 0.02;
    }
    const fp = flagGeo.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      const x = flagBase[i * 3];
      fp.setZ(i, Math.sin(x * 3.2 - t * (4 + wsp * 8)) * 0.12 * x * (0.3 + wsp));
      fp.setY(i, flagBase[i * 3 + 1] - x * (1 - wsp) * 0.45);
    }
    fp.needsUpdate = true;
    flag.rotation.y = Math.PI / 2 - S.windRel; // streams downwind
    const nf = Math.round(S.float * FLOAT_MAX);
    for (let i = 0; i < FLOAT_MAX; i++) {
      const f = floats[i];
      if (i >= nf) { floatMesh.setMatrixAt(i, tmpM.makeScale(0, 0, 0)); continue; }
      const along = ((f.u * 110 + t * 0.6 * (f.row % 2 ? 1 : -1)) % 220 + 330) % 220 - 110;
      let z = 3 + f.row * 4.5 + Math.sin(along * 0.05 + f.row) * 1.6 + f.off * 1.2;
      z = ((z - S.drift * t * 0.15 - 2) % 34 + 34) % 34 + 2;
      const y = wavesAt(along, z, t) + 0.05;
      tmpP.set(along, y, z);
      tmpQ.setFromEuler(tmpE.set(Math.sin(t + f.rot) * 0.1, f.rot, 0));
      floatMesh.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS.set(f.s * 1.4, f.s, f.s)));
    }
    floatMesh.instanceMatrix.needsUpdate = true;
    controls.update();
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(frame);

  return { update, dispose() { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); renderer.dispose(); } };
}
