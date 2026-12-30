/* Jet-Modell, Partikel, Kondensstreifen und Klang */
'use strict';

const PAINTS = {
  signal: { name: 'Signalrot', body: 0xe9ecef, accent: 0xe8371b },
  nacht: { name: 'Nachtblau', body: 0x26364a, accent: 0xffb81c },
  arktis: { name: 'Arktis', body: 0x9fb4c0, accent: 0x0d6f8c },
};

/* Verbindet Querschnitte [z, halbe Breite, halbe Höhe, y, x] zu einem Rumpf */
function loft(sec, seg = 14) {
  const p = [], pt = (s, a) => {
    const c = Math.cos(a), n = Math.sin(a), e = .8;
    return [(s[4] || 0) + Math.sign(c) * Math.abs(c) ** e * s[1], s[3] + Math.sign(n) * Math.abs(n) ** e * s[2], s[0]];
  };
  for (let i = 0; i < sec.length - 1; i++) for (let k = 0; k < seg; k++) {
    const a = k / seg * 2 * Math.PI, b = (k + 1) / seg * 2 * Math.PI;
    const A = pt(sec[i], a), B = pt(sec[i], b), C = pt(sec[i + 1], a), D = pt(sec[i + 1], b);
    p.push(...A, ...C, ...B, ...B, ...C, ...D);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
  // runde Rümpfe: Normalen gleicher Punkte mitteln, damit Spiegelungen fließen
  const n = g.attributes.normal, sum = {}, key = i => [0, 1, 2].map(k => Math.round(p[i * 3 + k] * 500)).join();
  for (let i = 0; i < n.count; i++) { const s = sum[key(i)] = sum[key(i)] || new THREE.Vector3(); s.x += n.getX(i); s.y += n.getY(i); s.z += n.getZ(i); }
  for (const k in sum) sum[k].normalize();
  for (let i = 0; i < n.count; i++) { const s = sum[key(i)]; n.setXYZ(i, s.x, s.y, s.z); }
  return g;
}
/* Flügelfläche aus Punkten [x, y, z, halbe Dicke]; axis = Richtung der Dicke */
function slab(pts, axis = 1) {
  const p = [], top = pts.map(q => { const r = q.slice(0, 3); r[axis] += q[3]; return r; }), bot = pts.map(q => { const r = q.slice(0, 3); r[axis] -= q[3]; return r; }), n = pts.length;
  for (let i = 1; i < n - 1; i++) p.push(...top[0], ...top[i], ...top[i + 1], ...bot[0], ...bot[i + 1], ...bot[i]);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; p.push(...top[i], ...bot[i], ...top[j], ...top[j], ...bot[i], ...bot[j]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return g;
}
const JET_GEO = (() => {
  const mir = (pts, s) => pts.map(q => [q[0] * s, q[1], q[2], q[3]]), body = [], accent = [], dark = [];
  body.push(loft([[-9.5, .04, .04, -.1], [-8.6, .28, .24, -.08], [-7, .58, .5, 0], [-5, .8, .72, .1], [-2.5, .95, .85, .14], [0, 1.15, .82, .1], [3, 1.3, .74, .05], [6, 1.2, .62, .05], [7.6, .8, .42, .05]]));
  for (const s of [1, -1]) {
    body.push(loft([[-3.2, .5, .56, -.2, s * 1.35], [0, .62, .62, -.15, s * 1.4], [4, .68, .64, 0, s * 1.15], [7.4, .62, .58, .02, s * .95]], 10));
    dark.push(loft([[-3.26, .02, .02, -.2, s * 1.35], [-3.24, .42, .48, -.2, s * 1.35]], 10), loft([[7.3, .6, .56, .02, s * .95], [8.5, .44, .42, .02, s * .95]], 12));
    body.push(slab(mir([[.9, .05, -4.6, .06], [1.9, .05, -1.6, .13], [6.4, -.06, 3.6, .04], [6.4, -.06, 4.9, .04], [1.6, .05, 5, .16]], s)));
    accent.push(slab(mir([[5.4, -.03, 2.42, .075], [6.45, -.06, 3.62, .06], [6.45, -.06, 4.92, .06], [5.4, -.03, 4.93, .075]], s)));
    body.push(slab(mir([[1.5, .05, 5.8, .08], [4, .05, 7.9, .03], [4, .05, 8.8, .03], [1.4, .05, 8.2, .08]], s)));
    const fin = [[1.25, .5, 4.2, .09], [1.95, 3.1, 6.7, .04], [1.98, 3.1, 7.9, .04], [1.35, .5, 7.5, .09]];
    body.push(slab(mir(fin, s), 0));
    accent.push(slab(mir([[1.76, 2.35, 5.93, .08], [1.96, 3.13, 6.68, .06], [2, 3.13, 7.93, .06], [1.79, 2.35, 7.76, .08]], s), 0));
    dark.push(loft([[-.6, .03, .03, -.42, s * 4.1], [.1, .16, .16, -.42, s * 4.1], [3.4, .16, .16, -.42, s * 4.1], [3.6, .05, .05, -.42, s * 4.1]], 6));
  }
  accent.push(loft([[-9.6, .03, .03, -.1], [-8.6, .3, .26, -.08], [-8.1, .39, .335, -.06]]));
  accent.push(slab([[-.28, .98, -1, .03], [.28, .98, -1, .03], [.16, .84, 5.4, .03], [-.16, .84, 5.4, .03]]));
  const glass = [loft([[-6.3, .06, .05, .5], [-5.4, .42, .42, .62], [-4.2, .52, .6, .72], [-2.8, .46, .48, .74], [-1.2, .1, .1, .82]], 12)];
  const merge = l => {
    const n = l.reduce((a, g) => a + g.attributes.position.count, 0), p = new Float32Array(n * 3), q = new Float32Array(n * 3); let o = 0;
    for (const g of l) { p.set(g.attributes.position.array, o); q.set(g.attributes.normal.array, o); o += g.attributes.position.array.length; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(q, 3)); return g;
  };
  return { body: merge(body), accent: merge(accent), dark: merge(dark), glass: merge(glass) };
})();

/* Jet-Oberfläche: Lack mit Klarlack, Panelfugen, Rußspuren und blanke Stellen */
const jetMat = (color, o = {}) => patch(new THREE.MeshPhysicalMaterial(Object.assign({ color, side: THREE.DoubleSide, roughness: .42, metalness: 0, clearcoat: .55, clearcoatRoughness: .1 }, o)), 'jet', {
  // Erosionsrauschen in Jet-Koordinaten: Schlieren entlang der Luftströmung
  color: `float js=erosion(vec2(vL.x*1.5+vL.y*1.1,vL.z*.24),vec2(1.3,.1)).x,jf=erosion(vec2(vL.x*4.+vL.y*3.,vL.z*.6+9.),vec2(1.2,.15)).x;
    float jw=js*.6+jf*.4;diffuseColor.rgb*=1.+jw*.16;
    float soot=smoothstep(-.1,-.8,jw)*(.22+.3*smoothstep(2.,8.,vL.z));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.09,.085),soot);
    vec2 pg=vec2(abs(vL.x)/1.25,vL.z/1.7),pw=fwidth(pg)+.0001,pd=abs(fract(pg+.5)-.5);          // Panelfugen
    float seam=max(smoothstep(pw.x*.8+.012,.004,pd.x)*step(1.6,abs(vL.x)),smoothstep(pw.y*.8+.009,.003,pd.y))*clamp(1.4-max(pw.x,pw.y)*9.,0.,1.)*(1.-step(.5,metalness))*step(.2,roughness);`,
  rough: `float bare=smoothstep(.35,.75,jw)*step(.2,roughness)*.75;                 // abgewetzter Lack zeigt Metall
    diffuseColor.rgb=mix(diffuseColor.rgb*(1.-seam*.32),vec3(.62,.63,.65),bare*.55*(1.-step(.5,metalness)));
    metalnessFactor=max(metalness,bare);roughnessFactor=clamp(roughness+soot*.6-jw*.08-bare*.1,.03,1.);pAO=(metalness>.5||roughness<.1?1.:.62)*(1.-seam*.6-soot*.5);`,
});
const flameMat = () => new THREE.ShaderMaterial({
  uniforms: { p: { value: .4 }, t: U.uTime, c: { value: new THREE.Vector3(1, .45, .12) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: 'varying float v;uniform float p,t;void main(){v=position.z;vec3 q=position;q.z*=(1.2+p*7.)*(.92+.08*sin(t*90.));q.xy*=.8+p*.35;gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.);}',
  fragmentShader: 'varying float v;uniform float p;uniform vec3 c;void main(){float a=pow(1.-v,1.6);float d=.75+.25*sin(v*30.);gl_FragColor=vec4(mix(c,vec3(.75,.88,1.),pow(1.-v,5.))*a*d*(.5+p),1.);}',
});
function makeJet(paint, glowTex) {
  const g = new THREE.Group(), mats = { body: jetMat(paint.body), accent: jetMat(paint.accent), dark: jetMat(0x55504c, { metalness: 1, roughness: .34, clearcoat: 0 }), glass: jetMat(0x07161e, { roughness: .04, clearcoat: 1, clearcoatRoughness: .02, envMapIntensity: 1.6 }) };
  for (const k in mats) g.add(new THREE.Mesh(JET_GEO[k], mats[k]));
  const fg = new THREE.ConeGeometry(.42, 1, 12, 6, true).rotateX(Math.PI / 2).translate(0, 0, .5), fm = flameMat(), glow = [];
  for (const s of [1, -1]) {
    const f = new THREE.Mesh(fg, fm); f.position.set(s * .95, .02, 8.3); g.add(f);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff7a30, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    sp.position.set(s * .95, .02, 8.9); g.add(sp); glow.push(sp);
  }
  g.userData = {
    mats, power(p) { fm.uniforms.p.value = p; for (const s of glow) s.scale.setScalar(2 + p * 4); },
    paint(q) { mats.body.color.set(q.body); mats.accent.color.set(q.accent); },
  };
  g.userData.power(.3); g.rotation.order = 'YXZ'; return g;
}

/* ---------- Partikel ---------- */
class Particles {
  constructor(scene, n = 900) {
    this.n = n; this.i = 0; this.d = Array.from({ length: n }, () => ({ life: 0 }));
    const g = this.g = new THREE.BufferGeometry();
    this.p = new Float32Array(n * 3); this.c = new Float32Array(n * 4); this.s = new Float32Array(n * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('col', new THREE.BufferAttribute(this.c, 4)); g.setAttribute('sz', new THREE.BufferAttribute(this.s, 2));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { h: { value: 800 } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'attribute vec4 col;attribute vec2 sz;varying vec4 v;varying float ad;uniform float h;void main(){v=col;ad=sz.y;vec4 m=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_PointSize=col.a<=0.?0.:min(sz.x*h/max(-m.z,1.),h*.5);}',
      fragmentShader: 'varying vec4 v;varying float ad;void main(){float r=length(gl_PointCoord-.5)*2.,a=smoothstep(1.,.1,r)*v.a;if(a<.004)discard;gl_FragColor=vec4(v.rgb*a,a*(1.-ad));}',
    });
    const m = this.mesh = new THREE.Points(g, this.mat); m.frustumCulled = false; m.renderOrder = 5; scene.add(m);
  }
  add(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, add = 0) {
    const d = this.d[this.i]; this.i = (this.i + 1) % this.n;
    Object.assign(d, { x, y, z, vx, vy, vz, life, max: life, s0, s1, r, g, b, a, add });
  }
  boom(x, y, z, k = 1) {
    const q = () => (Math.random() - .5) * 2;
    for (let i = 0; i < 34; i++) this.add(x, y, z, q() * 45 * k, q() * 45 * k + 12, q() * 45 * k, .5 + Math.random() * .7, 6 * k, 22 * k, 1, .45 + Math.random() * .4, .12, .9, 1);
    for (let i = 0; i < 26; i++) this.add(x, y, z, q() * 28 * k, q() * 22 * k + 14, q() * 28 * k, 1.2 + Math.random() * 1.4, 7 * k, 38 * k, .12, .11, .11, .6, 0);
    for (let i = 0; i < 30; i++) this.add(x, y, z, q() * 130 * k, q() * 120 * k + 20, q() * 130 * k, .4 + Math.random() * .8, 2.2, .5, 1, .8, .4, 1, 1);
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      const d = this.d[i]; if (d.life <= 0) { this.c[i * 4 + 3] = 0; continue; }
      d.life -= dt; const t = clamp(d.life / d.max, 0, 1), k = Math.exp(-1.4 * dt); d.vx *= k; d.vy *= k; d.vz *= k;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      this.p.set([d.x, d.y, d.z], i * 3); this.c.set([d.r, d.g, d.b, d.a * t], i * 4); this.s[i * 2] = lerp(d.s1, d.s0, t); this.s[i * 2 + 1] = d.add;
    }
    for (const k in this.g.attributes) this.g.attributes[k].needsUpdate = true;
  }
}

/* ---------- Kondensstreifen an den Flügelspitzen ---------- */
class Ribbon {
  constructor(scene, n = 46) {
    this.n = n; this.pts = []; this.p = new Float32Array(n * 6); this.a = new Float32Array(n * 2);
    const g = this.g = new THREE.BufferGeometry(), idx = [];
    for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('al', new THREE.BufferAttribute(this.a, 1)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: 'attribute float al;varying float a;void main(){a=al;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying float a;void main(){gl_FragColor=vec4(1.,1.,1.,a);}' }));
    m.frustumCulled = false; scene.add(m);
  }
  clear() { this.pts.length = 0; }
  push(v, up, a) {
    this.pts.unshift([v.x, v.y, v.z, up.x, up.y, up.z, a]); if (this.pts.length > this.n) this.pts.pop();
    for (let i = 0; i < this.n; i++) {
      const q = this.pts[Math.min(i, this.pts.length - 1)], w = .1 + i * .012, f = i < this.pts.length ? 1 - i / this.n : 0;
      this.p.set([q[0] + q[3] * w, q[1] + q[4] * w, q[2] + q[5] * w, q[0] - q[3] * w, q[1] - q[4] * w, q[2] - q[5] * w], i * 6);
      this.a[i * 2] = this.a[i * 2 + 1] = q[6] * f;
    }
    this.g.attributes.position.needsUpdate = this.g.attributes.al.needsUpdate = true;
  }
}

/* ---------- Klang, komplett synthetisch ---------- */
const Snd = {
  ctx: null, muted: false,
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    try {
      const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : .55; this.out.connect(c.destination);
      const b = this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const n = c.createBufferSource(); n.buffer = b; n.loop = true;
      this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 400;
      this.eng = c.createGain(); this.eng.gain.value = 0; n.connect(this.lp).connect(this.eng).connect(this.out); n.start();
      this.whine = c.createOscillator(); this.whine.type = 'sawtooth'; this.wg = c.createGain(); this.wg.gain.value = 0;
      const wf = c.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 900; this.whine.connect(wf).connect(this.wg).connect(this.out); this.whine.start();
    } catch (e) { this.ctx = null; }
  },
  engine(speed, boost, on) {
    if (!this.ctx) return; const t = this.ctx.currentTime, k = speed / 350;
    this.eng.gain.setTargetAtTime(on ? .2 + k * .28 + boost * .3 : 0, t, .12); this.lp.frequency.setTargetAtTime(220 + k * 900 + boost * 900, t, .12);
    this.whine.frequency.setTargetAtTime(180 + k * 520, t, .15); this.wg.gain.setTargetAtTime(on ? .035 : 0, t, .15);
  },
  tone(f0, f1, dur, vol = .2, type = 'sine', delay = 0) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); o.connect(g).connect(this.out); o.start(t); o.stop(t + dur);
  },
  hiss(f, dur, vol) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, n = c.createBufferSource(), q = c.createBiquadFilter(), g = c.createGain();
    n.buffer = this.noise; q.type = 'lowpass'; q.frequency.setValueAtTime(f, t); q.frequency.exponentialRampToValueAtTime(60, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); n.connect(q).connect(g).connect(this.out); n.start(t, Math.random()); n.stop(t + dur);
  },
  ring(c) { const f = 520 * 2 ** (Math.min(c, 12) / 12); this.tone(f, f, .25, .2); this.tone(f * 1.5, f * 1.5, .4, .18, 'sine', .08); },
  gun() { this.hiss(3500, .07, .22); }, missile() { this.hiss(2600, .9, .45); },
  boom() { this.hiss(1400, 1.3, 1); this.tone(110, 30, .7, .6); }, sonic() { this.hiss(900, 1.6, 1.3); this.tone(80, 24, 1, .8); },
  hit() { this.tone(240, 70, .18, .35, 'square'); }, lock() { this.tone(1500, 1500, .07, .09, 'square'); }, tick() { this.tone(900, 900, .06, .14, 'square'); },
  mute(m) { this.muted = m; if (this.ctx) this.out.gain.setTargetAtTime(m ? 0 : .55, this.ctx.currentTime, .03); },
};
