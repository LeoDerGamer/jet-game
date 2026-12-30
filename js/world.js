/* Welt: Himmel, Gebirge, Stadt, Fluss und Brücken.
   Alles entsteht prozedural aus Formeln und wird in Kacheln ("Chunks") rund um den Jet geladen. */
'use strict';

const CH = 800;          // Kantenlänge einer Kachel in Metern
let SEG = 40;          // Gitterpunkte pro Kachel
let CELL = CH / SEG;
const RIVER = 80;        // halbe Flussbreite in der Stadt
const STREET_Y = 8;      // Höhe der Straßen über dem Wasser
const BLOCK = 200;       // Rastermaß der Häuserblocks
const RING_GAP = 620, RING_START = 700, BRIDGE_EVERY = 5, BRIDGE_AT = 3;

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };

/* ---------- Zufall und Rauschen ---------- */
const rnd2 = (x, y) => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) | 0;
  h = Math.imul(h ^ h >>> 13, 1274126177);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
};
const seeded = s => () => {
  s = s + 0x6D2B79F5 | 0;
  let t = Math.imul(s ^ s >>> 15, 1 | s);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296;
};
const PERM = new Uint8Array(512);
{
  const r = seeded(77), a = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = r() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; }
  for (let i = 0; i < 512; i++) PERM[i] = a[i & 255];
}
const GX = [1, -1, 1, -1, 1.4, -1.4, 0, 0], GY = [1, 1, -1, -1, 0, 0, 1.4, -1.4];
function noise(x, y) {                       // Perlin-Rauschen, etwa -1..1
  const X = Math.floor(x), Y = Math.floor(y), fx = x - X, fy = y - Y;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const xi = X & 255, yi = Y & 255;
  const g = (a, b, dx, dy) => { const h = PERM[PERM[a & 255] + (b & 255)] & 7; return GX[h] * dx + GY[h] * dy; };
  return lerp(lerp(g(xi, yi, fx, fy), g(xi + 1, yi, fx - 1, fy), u),
    lerp(g(xi, yi + 1, fx, fy - 1), g(xi + 1, yi + 1, fx - 1, fy - 1), u), v);
}
function ridged(x, y) {                      // scharfe Grate, 0..1
  let s = 0, a = .52, w = 1;
  for (let i = 0; i < 5; i++) {
    let n = 1 - Math.abs(noise(x, y)); n *= n;
    s += n * a * w; w = clamp(n * 1.5, 0, 1); a *= .48; x = x * 2.03 + 17; y = y * 2.03 - 9;
  }
  return s;
}

/* ---------- Flusslauf: Schlucht im Gebirge, Kanal in der Stadt ---------- */
const riverX = z => 420 * Math.sin(z / 900) + 85 * Math.sin(z / 270 + 1);
const riverSlope = z => 420 / 900 * Math.cos(z / 900) + 85 / 270 * Math.cos(z / 270 + 1);
const riverYaw = z => Math.atan(riverSlope(z));
const ringZ = i => -(RING_START + i * RING_GAP);
const bridgeZ = k => ringZ(k * BRIDGE_EVERY + BRIDGE_AT);

function baseHeight(x, z) {
  const sl = riverSlope(z), dp = Math.abs(x - riverX(z)) / Math.sqrt(1 + sl * sl);
  const d = dp + noise(x / 260, z / 260) * 70 * ss(50, 160, dp);
  const wall = ss(62, 430, d);
  let h = -12 + 18 * ss(46, 78, d);
  if (wall > 0) {
    const side = Math.min(1, Math.abs(noise(x / 1900 + 9, z / 1900)) * 3.4);   // Nebentäler
    h += wall * (45 + (.3 + .7 * side) * Math.pow(ridged(x / 1150, z / 1150), 1.35) * 1050 + noise(x / 120, z / 120) * 14);
  }
  return h;
}
/* Erosionsrauschen: Streifen, die immer hangabwärts laufen, wie von Wasser ausgewaschene Rinnen.
   (dx, dz) steht quer zum Hang. Ergebnis in ERO: Wert -1..1 und Ableitung nach x und z. */
const ERO = [0, 0, 0];
function erosion(x, z, dx, dz) {
  const X = Math.floor(x), Z = Math.floor(z); let v = 0, g = 0, wt = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const a = X + i, b = Z + j, h = rnd2(a, b);
    const px = x - a - .25 - h * .5, pz = z - b - .25 - (h * 57.31 % 1) * .5;
    let w = 1 - (px * px + pz * pz) / 1.5625; if (w <= 0) continue;
    w *= w * w; const m = (px * dx + pz * dz) * 6.2832;
    v += Math.cos(m) * w; g -= Math.sin(m) * w; wt += w;
  }
  ERO[0] = v / wt; g *= 6.2832 / wt; ERO[1] = g * dx; ERO[2] = g * dz;
}
/* Gräbt Rinnen in den Hang: h = Grundhöhe, sx/sz = Gefälle. Jede Stufe folgt dem Gefälle der vorigen,
   dadurch verzweigen sich die Rinnen. Talboden und Flussufer bleiben frei. */
let EROSION_OCT = 2;                         // Verzweigungsstufen, je nach Grafikstufe
let eroded = 0;                              // -1 = Rinne, 1 = Grat, für die Färbung
function erode(x, z, h, sx, sz) {
  const s0 = Math.hypot(sx, sz), rock = ss(14, 110, h) * ss(.12, .8, s0);
  const mask = Math.max(rock, .3 * ss(6, 26, h) * ss(.02, .2, s0)); eroded = 0;   // Wiesen und Ufer: flachere Rinnen
  if (mask <= 0) return h;
  let amp = 34 * mask, f = 1 / 210, out = h;
  for (let o = 0; o < EROSION_OCT; o++) {
    const l = Math.hypot(sx, sz) + 1e-6, k = 1.15;
    erosion(x * f + o * 31.7, z * f - o * 17.3, -sz / l * k, sx / l * k);
    out += (ERO[0] - .25) * amp; eroded += ERO[0] * mask * (o ? .8 / 2 ** o : .6);
    sx += ERO[1] * amp * f; sz += ERO[2] * amp * f; amp *= .5; f *= 2.1;
  }
  return out;
}
/* Endgültige Höhe an einem Gitterpunkt */
function mountainHeight(x, z) {
  return erode(x, z, baseHeight(x, z), (baseHeight(x + CELL, z) - baseHeight(x - CELL, z)) / (2 * CELL), (baseHeight(x, z + CELL) - baseHeight(x, z - CELL)) / (2 * CELL));
}
const cityHeight = (x, z) => Math.abs(x - riverX(z)) < RIVER ? -6 : STREET_Y;

/* ---------- Atmosphärische Streuung ----------
   Einfachstreuung nach Rayleigh (Luft, blau) und Mie (Dunst, hell um die Sonne) plus Ozon.
   Die Sonne steht pro Karte fest, darum wird der Himmel einmal berechnet und als Tabelle gespeichert:
   waagrecht = Winkel zur Sonne, senkrecht = Höhe über dem Horizont. */
const Sky = {
  W: 72, H: 56, N: 22, cache: {},
  RE: 6360e3, RA: 6420e3, HR: 8000, HM: 1200, BR: [5.8e-6, 13.5e-6, 33.1e-6], BO: [.65e-6, 1.88e-6, .085e-6],
  exit(y, mu) { const r = this.RE + y, b = r * mu; return -b + Math.sqrt(Math.max(0, b * b - r * r + this.RA * this.RA)); },
  /* Luftmenge entlang eines Strahls: [Rayleigh, Mie, Ozon] */
  depth(y, mu, n) {
    const L = this.exit(y, mu), ds = L / n, r = this.RE + y; let a = 0, b = 0, c = 0;
    for (let i = 0; i < n; i++) {
      const t = (i + .5) * ds, h = Math.max(0, Math.sqrt(r * r + t * t + 2 * r * t * mu) - this.RE);
      a += Math.exp(-h / this.HR) * ds; b += Math.exp(-h / this.HM) * ds; c += Math.max(0, 1 - Math.abs(h - 25e3) / 15e3) * ds;
    }
    return [a, b, c];
  },
  through(d, mie) { return this.BR.map((b, i) => Math.exp(-(b * d[0] + mie * 1.1 * d[1] + this.BO[i] * d[2]))); },
  /* Himmelslicht in Richtung (Höhe dy, Winkel az zur Sonne), fertig für den Bildschirm belichtet */
  radiance(dy, az, sy, m) {
    const dh = Math.sqrt(1 - dy * dy), sh = Math.sqrt(1 - sy * sy), c = dy * sy + dh * sh * Math.cos(az), N = this.N, y0 = 200, r = this.RE + y0, L = this.exit(y0, dy), g = .78;
    const pr = 3 / (16 * Math.PI) * (1 + c * c), pm = 3 / (8 * Math.PI) * (1 - g * g) * (1 + c * c) / ((2 + g * g) * (1 + g * g - 2 * g * c) ** 1.5);
    const sum = [0, 0, 0], od = [0, 0, 0];
    for (let i = 0; i < N; i++) {
      const t0 = L * (i / N) ** 2, t1 = L * ((i + 1) / N) ** 2, ds = t1 - t0, t = (t0 + t1) / 2, q = Math.sqrt(r * r + t * t + 2 * r * t * dy), h = Math.max(0, q - this.RE);
      const a = Math.exp(-h / this.HR) * ds, b = Math.exp(-h / this.HM) * ds, o = Math.max(0, 1 - Math.abs(h - 25e3) / 15e3) * ds;
      const ls = this.depth(h, (r * sy + t * c) / q, 7), T = this.through([od[0] + a / 2 + ls[0], od[1] + b / 2 + ls[1], od[2] + o / 2 + ls[2]], m.mie);
      const V = this.through([od[0] + a / 2, od[1] + b / 2, od[2]], m.mie);
      for (let k = 0; k < 3; k++) sum[k] += T[k] * (this.BR[k] * a * pr + m.mie * b * pm) + V[k] * m.multi[k] * (this.BR[k] * a + m.mie * b);   // zweiter Teil: Mehrfachstreuung, angenähert
      od[0] += a; od[1] += b; od[2] += o;
    }
    const e = sum.map(v => v * m.sunPower), mx = Math.max(...e), k = (1 - Math.exp(-mx)) / mx;
    const out = e.map(v => lerp(1 - Math.exp(-v), v * k, .8) ** (1 / 2.2)),   // hell belichten, ohne dass der Farbton kippt
       lum = out[0] * .3 + out[1] * .59 + out[2] * .11;
    return out.map(v => clamp(lum + (v - lum) * m.sat, 0, 1));   // etwas kräftigere Farben
  },
  build(id, m) {
    id += this.W; if (this.cache[id]) return this.cache[id];
    const { W, H } = this, d = new Uint16Array(W * H * 4), l = Math.hypot(...m.sun), sy = m.sun[1] / l, hf = THREE.DataUtils.toHalfFloat;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const c = this.radiance((j / (H - 1)) ** 2 * .9999, (i / (W - 1)) ** 2 * Math.PI, sy, m.air), q = (j * W + i) * 4;
      d[q] = hf(c[0]); d[q + 1] = hf(c[1]); d[q + 2] = hf(c[2]); d[q + 3] = hf(1);
    }
    const tex = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
    const t = this.through(this.depth(200, sy, 40), m.air.mie), mx = Math.max(...t);
    return this.cache[id] = { tex, hor: this.radiance(.02, 1.4, sy, m.air), zen: this.radiance(.9, 1.5, sy, m.air), sun: t.map(v => v / mx) };
  },
};

/* ---------- Gemeinsame Shader-Bausteine ---------- */
const U = {
  uWake: { value: new THREE.Vector4(0, 0, 0, 0) },      // Jet: x, z, Richtung, Stärke der Spur im Wasser
  uNoise: { value: null },                              // 3D-Rauschen für die Wolken
  uCloud: { value: new THREE.Vector4() },               // Wolken: Unterkante, Oberkante, Bedeckung, Schattenstärke
  uCSun: { value: new THREE.Vector3() }, uCAmb: { value: new THREE.Vector3() }, uCLow: { value: new THREE.Vector3() },
  uSky: { value: null },                                // Tabelle der atmosphärischen Streuung
  uTime: { value: 0 }, uFog: { value: .00049 },
  uSun: { value: new THREE.Vector3(0, 1, 0) }, uHor: { value: new THREE.Vector3() },
  uZen: { value: new THREE.Vector3() }, uGlow: { value: new THREE.Vector3() },
};
const GLSL = `
precision highp sampler3D;uniform sampler3D uNoise;uniform vec4 uCloud;uniform vec3 uCSun,uCAmb,uCLow;
uniform float uTime,uFog; uniform sampler2D uSky; uniform vec3 uSun,uHor,uZen,uGlow;
float h21(vec2 p){p=mod(p,vec2(4096.));vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
vec3 skyCol(vec3 d){float y=clamp(d.y,0.,1.),s=max(dot(d,uSun),0.);
 float az=acos(clamp(dot(normalize(d.xz+vec2(1e-5,0.)),normalize(uSun.xz)),-1.,1.))/3.14159;
 vec2 q=sqrt(vec2(az,y))*(1.-1./vec2(textureSize(uSky,0)))+.5/vec2(textureSize(uSky,0));
 return texture2D(uSky,q).rgb+uGlow*(pow(s,90.)*.25+pow(s,14.)*.1);}
/* Wolkendichte an einem Punkt: große Felder, Blasenform, unten flach und oben rund, Ränder ausgefranst */
float cloudD(vec3 p,float detail){
 float h=(p.y-uCloud.x)/(uCloud.y-uCloud.x);if(h<0.||h>1.)return 0.;
 p.xz+=uTime*vec2(11.,6.);
 float cov=texture(uNoise,vec3(p.x,900.,p.z)/9200.).r*1.5-.75+uCloud.z;
 float g=smoothstep(0.,.14,h)*smoothstep(1.,.35,h+(.5-cov)*.4);
 float d=texture(uNoise,p*vec3(1.,1.5,1.)/1250.).r*g-(1.-cov);
 if(d<=0.)return 0.;
 if(detail>0.)d-=(1.-texture(uNoise,(p+uTime*vec3(3.,-4.,0.))/310.).g)*.3*detail*(1.-smoothstep(.0,.45,d));
 #if CLOUD_FINE
 if(detail>0.)d-=(1.-texture(uNoise,(p+uTime*vec3(5.,-6.,2.))/104.).g)*.13*(1.-smoothstep(0.,.35,d));
 #endif
 return clamp(d*3.2,0.,1.);}
/* Wolkenschatten auf dem Boden */
float cloudShade(vec3 w){if(uCloud.w<.01)return 1.;float y=mix(uCloud.x,uCloud.y,.35);
 vec3 p=w+uSun*max(y-w.y,0.)/max(uSun.y,.1);p.y=max(p.y,y);return 1.-uCloud.w*smoothstep(.02,.5,cloudD(p,0.));}
/* Luftperspektive: Blau streut am stärksten, also wird Ferne zuerst bläulich und dann hell. Oben ist die Luft dünner. */
vec3 haze(vec3 c,vec3 w){vec3 d=w-cameraPosition;float l=length(d);d/=l;d.y=max(d.y,0.);
 float x=l*uFog,air=.5*(exp(-max(w.y,0.)/1400.)+exp(-max(cameraPosition.y,0.)/1400.));
 vec3 T=exp(-(pow(x,1.7)*mix(.55,1.,air)*vec3(.72,1.,1.5)+smoothstep(1.35,1.85,x)*3.5));
 return mix(skyCol(normalize(d)),c,T);}
float vn3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);vec2 a=i.xz+i.y*37.,b=a+37.;
 float u=mix(mix(h21(a),h21(a+vec2(1,0)),f.x),mix(h21(a+vec2(0,1)),h21(a+vec2(1,1)),f.x),f.z);
 float v=mix(mix(h21(b),h21(b+vec2(1,0)),f.x),mix(h21(b+vec2(0,1)),h21(b+vec2(1,1)),f.x),f.z);return mix(u,v,f.y);}
vec3 erosion(vec2 x,vec2 dir){vec2 c=floor(x);vec3 a=vec3(0.);float t=0.;
 for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 q=c+vec2(i,j);float h=h21(q);
  vec2 p=x-q-.25-.5*vec2(h,fract(h*57.31));float w=max(0.,1.-dot(p,p)/1.5625);w*=w*w;
  float m=dot(p,dir)*6.2832;a+=vec3(cos(m),-sin(m)*dir)*w;t+=w;}
 return a/t;}
float grime(vec3 w,vec3 n){vec3 a=abs(n);float k=1.-smoothstep(500.,1500.,distance(w,cameraPosition));if(k<.01)return 0.;
 vec2 p=a.y>.5?w.xz*.09:vec2(a.x>.5?w.z:w.x,w.y*.22)*.17;
 #if ERO_N==0
 return 0.;
 #endif
 vec2 q=a.y>.5?vec2(.9,.8):vec2(1.35,.12);float r=erosion(p,q).x;
 #if ERO_N>1
 r=r*.7+erosion(p*3.1+7.,q).x*.45;
 #endif
 #if ERO_N>2
 r+=erosion(p*8.3+3.,q).x*.25*(1.-smoothstep(80.,260.,distance(w,cameraPosition)));
 #endif
 return r*k;}
float riverX(float z){return 420.*sin(z/900.)+85.*sin(z/270.+1.);}
`;
/* PBR-Material: Lichtstreuung nach GGX, Rauheit und Metallanteil setzt patch() je Bildpunkt */
const pbr = o => new THREE.MeshStandardMaterial(Object.assign({ roughness: .85, metalness: 0 }, o));
/* rough: Shadercode, setzt roughnessFactor, metalnessFactor und pAO (wie viel Umgebung sich spiegeln darf).
   Erweitert ein Three.js-Material um Weltkoordinaten, eigene Farben und unseren Dunst. */
function patch(mat, key, o = {}) {
  managed(mat); mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW,vN,vI,vL;varying float vTop;' + (o.vertPars || ''))
      .replace('#include <fog_vertex>', `
        vec4 wp=vec4(transformed,1.);vN=objectNormal;vL=position;vI=vec3(0.);vTop=0.;
        #ifdef USE_INSTANCING
          vI=instanceMatrix[3].xyz;vTop=(.5-position.y)*length(instanceMatrix[1].xyz);wp=instanceMatrix*wp;
        #endif
        wp=modelMatrix*wp;vW=wp.xyz;` + (o.vert || ''));
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW,vN,vI,vL;varying float vTop;' + (o.fragPars || '') + GLSL)
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat pAO=1.;' + (o.color || ''))
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=roughness,metalnessFactor=metalness;' + (o.rough || '')).replace('#include <metalnessmap_fragment>', '')
      // Umgebung nur gespiegelt: das weiche Himmelslicht kommt schon vom HemisphereLight
      .replace('#include <lights_fragment_maps>', `
        #if defined(USE_ENVMAP)&&defined(RE_IndirectSpecular)
          radiance+=getIBLRadiance(geometryViewDir,geometryNormal,material.roughness)*pAO;
          #ifdef USE_CLEARCOAT
            clearcoatRadiance+=getIBLRadiance(geometryViewDir,geometryClearcoatNormal,material.clearcoatRoughness)*pAO;
          #endif
        #endif`)
      .replace('#include <normal_fragment_maps>', o.normal || '')
      .replace('#include <emissivemap_fragment>', o.emissive || '')
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb=haze(gl_FragColor.rgb*cloudShade(vW),vW);');
  };
  return mat;
}

/* ---------- Materialien ---------- */
const M = {
  rock: patch(pbr(), 'rock', {
    vertPars: 'attribute float ero;varying float vE;', vert: 'vE=ero;', fragPars: 'varying float vE;',
    color: `
      float dist=distance(vW,cameraPosition),near=1.-smoothstep(500.,1600.,dist);
      float n=vn(vW.xz*.013),n2=vn(vW.xz*.07),n3=near>.01?mix(.5,vn3(vW*.42),near):.5;
      vec3 nn=normalize(vN);float up=nn.y,steep=smoothstep(.93,.72,up);
      float eroNear=(1.-smoothstep(900.,2200.,dist))*max(steep,.55*smoothstep(.9995,.985,up));vec3 er=vec3(0.);
      if(eroNear>.01){vec2 dw=nn.xz/max(length(nn.xz),.001);
        #if ERO_N>0
        er=erosion(vW.xz/44.,vec2(-dw.y,dw.x)*1.2);
        #endif
        #if ERO_N>1
        dw=normalize(dw-er.yz*.045);vec3 e2=erosion(vW.xz/17.,vec2(-dw.y,dw.x)*1.2)*(1.-smoothstep(500.,1100.,dist));er+=e2*vec3(.5,.55,.55);   // feinere Seitenrinnen
        #endif
        #if ERO_N>2
        dw=normalize(dw-e2.yz*.045);er+=erosion(vW.xz/6.3,vec2(-dw.y,dw.x)*1.2)*vec3(.35,.4,.4)*(1.-smoothstep(160.,420.,dist));
        #endif
        er*=eroNear;}
      float gully=clamp(vE*.75+er.x*.4,-1.,1.);
      float band=vn(vec2(vW.y*.085+n*3.,n2*1.5));
      vec3 rock=mix(vec3(.13,.115,.115),vec3(.36,.31,.27),band*.7+n3*.3);
      vec3 grass=mix(vec3(.045,.10,.03),vec3(.17,.22,.055),n*.6+n3*.4);
      vec3 wood=mix(vec3(.018,.05,.028),vec3(.04,.09,.04),n3);
      rock*=1.+gully*.34;rock=mix(rock,vec3(.30,.27,.23),smoothstep(-.25,-.8,gully)*.35);
      float g=smoothstep(.62,.8,up+(n2-.5)*.16+gully*.05)*(1.-smoothstep(210.,340.,vW.y+(n-.5)*150.));
      grass*=1.+gully*.45;wood*=1.+gully*.3;grass=mix(grass,vec3(.16,.13,.075),smoothstep(-.3,-.85,gully)*.5);
      vec3 c=mix(rock,mix(grass,wood,smoothstep(.42,.62,n2*.4+n*.6)),g);
      c=mix(vec3(.42,.38,.28)*(.8+.4*n3)*(1.+er.x*.35),c,smoothstep(3.,8.,vW.y+n2*3.));
      float sn=smoothstep(300.,400.,vW.y+(n-.5)*180.)*smoothstep(.5,.66,up+(n2-.5)*.2-gully*.13);
      c=mix(c,vec3(.86,.9,.97)*(1.+min(gully,0.)*.22),sn);
      diffuseColor.rgb=c*(.62+.38*smoothstep(-10.,190.,vW.y));`,
    rough: `
      float wet=smoothstep(5.5,1.,vW.y+n2*3.);                                 // nasses Ufer
      roughnessFactor=mix(mix(.62+.3*n3-gully*.08,.93,g),.5+.2*n3,sn);
      roughnessFactor=mix(roughnessFactor,.22,wet);diffuseColor.rgb*=1.-.45*wet;
      pAO=(.35+.3*smoothstep(0.,300.,vW.y))*(1.+gully*.5)*(1.-g*.6)+wet*.3;
      #if PBR_N>1
      roughnessFactor=clamp(roughnessFactor+(vn(vW.xz*1.7+vW.y)-.5)*.3*near*(1.-g),.12,1.);
      #endif`,
    normal: `
      normal=normalize(normal-(viewMatrix*vec4(er.y,0.,er.z,0.)).xyz*.34);
      if(near>.01){vec3 q=vW*vec3(.13,.2,.13);float a=vn3(q);
        vec3 gr=vec3(vn3(q+vec3(.4,0.,0.))-a,vn3(q+vec3(0.,.4,0.))-a,vn3(q+vec3(0.,0.,.4))-a);
        normal=normalize(normal-(viewMatrix*vec4(gr,0.)).xyz*.7*near*(1.-sn*.6)*(1.-g*.65));}`,
    emissive: `
      #if PBR_N>2
      if(sn>.1&&dist<420.){vec3 k=floor(vW*2.2);float gl=h21(k.xz+k.y*17.);      // Schneekristalle blitzen je nach Blickwinkel
        totalEmissiveRadiance+=vec3(1.,.97,.9)*step(.985,gl)*pow(.5+.5*sin(gl*9e3+dot(normalize(vW-cameraPosition),vec3(70.,50.,60.))),24.)*sn*max(dot(nn,uSun),0.)*(1.-dist/420.)*1.6;}
      #endif`,
  }),
  tree: patch(pbr({ flatShading: true }), 'tree', {
    color: 'float r=h21(floor(vI.xz+.37));diffuseColor.rgb=mix(vec3(.02,.06,.03),vec3(.07,.13,.045),r)*(.55+.6*smoothstep(1.,0.,vTop/20.))*(1.+.35*grime(vW*4.,vec3(1.,0.,0.)));',
    rough: 'roughnessFactor=.78+.15*r;pAO=.35;',
  }),
  tower: patch(pbr(), 'tower', {
    color: `
      vec3 an=abs(vN);float seed=h21(floor(vI.xz+.37)),side=step(an.y,.5);
      vec2 g=vec2((an.x>.5?vW.z:vW.x)/(3.4+seed*2.),vW.y/4.6);
      vec2 gc=floor(g),gf=fract(g);
      float strip=step(.66,seed),aa=clamp(1.25-max(fwidth(g.x),fwidth(g.y))*1.6,0.,1.);
      float win=mix(step(.16,gf.x)*step(gf.x,.84),1.,strip)*step(.22,gf.y)*step(gf.y,.82);
      win=mix(.42,win,aa)*side;
      vec3 wall=mix(vec3(.10,.115,.14),vec3(.30,.24,.21),fract(seed*7.3));
      wall*=.75+.5*vn(vec2(vW.x+vW.z,vW.y)*.05);
      float gr=grime(vW,vN);wall*=1.+gr*.5;
      diffuseColor.rgb=mix(wall*(an.y>.5?.55:1.),vec3(.03,.045,.065)*(1.+gr*.4),win*.85);`,
    rough: `
      float steel=step(.7,fract(seed*41.))*side*(1.-win);                       // manche Fassaden aus gebürstetem Metall
      roughnessFactor=mix(mix(.86,.38,steel)-gr*.08,.07+.1*fract(seed*61.)+max(-gr,0.)*.12,win);metalnessFactor=steel*.85;
      pAO=mix(.45,1.35,win)*smoothstep(-40.,120.,vW.y);`,
    normal: `
      #if PBR_N>0
      {vec2 t=vec2(h21(gc+seed*77.),h21(gc.yx+seed*31.))-.5;                    // jede Scheibe sitzt minimal schief
        normal=normalize(normal+(viewMatrix*vec4(an.x>.5?vec3(0.,t.y,t.x):vec3(t.x,t.y,0.),0.)).xyz*.07*win*aa*side);}
      #endif`,
    emissive: `
      float lit=h21(gc+floor(seed*900.)+(an.x>.5?31.:0.));
      float floorLit=h21(vec2(gc.y,seed*500.));
      float on=step(.6,lit)+step(.9,floorLit)*.8;
      float dirt=1.+min(gr,0.)*.35;vec3 lc=mix(vec3(1.,.58,.24),vec3(.75,.9,1.),step(.72,fract(lit*17.+seed)));
      lc*=.35+.65*fract(lit*53.);
      vec3 e=mix(vec3(.34,.22,.12),lc*on,aa)*win*1.35*dirt;
      vec3 crown=fract(seed*13.)<.5?vec3(1.,.32,.08):vec3(.15,.75,.9);
      e+=crown*side*step(.55,fract(seed*29.))*(smoothstep(3.2,2.6,vTop)*1.6+exp(-vTop*.09)*.22);
      e+=vec3(1.,.55,.25)*side*exp(-(vW.y-8.)*.07)*.22;
      totalEmissiveRadiance+=e;`,
  }),
  street: patch(pbr(), 'street', {
    color: `
      float rd=abs(vW.x-riverX(vW.z));if(rd<${RIVER}.)discard;
      float dist=distance(vW,cameraPosition),near=1.-smoothstep(700.,2200.,dist);
      vec2 c=mod(vW.xz,${BLOCK}.)-${BLOCK / 2}.,ac=abs(c);
      float road=step(64.,max(ac.x,ac.y));
      float quay=1.-step(${RIVER + 16}.,rd);road*=1.-quay;
      vec3 walk=vec3(.085,.085,.095)*(.8+.4*vn(floor(vW.xz/5.)));
      walk=mix(walk,vec3(.03,.085,.035),smoothstep(.58,.64,vn(vW.xz*.02+7.))*step(quay,.5));
      float gk=1.-smoothstep(500.,1500.,dist);vec3 er=vec3(0.);
      if(gk>.01){vec2 q=vW.xz*.011;float a=vn(q);vec2 dw=vec2(vn(q+vec2(.3,0.))-a,vn(q+vec2(0.,.3))-a);dw/=max(length(dw),.001);
        er=erosion(vW.xz/19.,vec2(-dw.y,dw.x)*1.15)*gk;}
      diffuseColor.rgb=mix(walk,vec3(.028,.03,.036),road)*(1.+er.x*mix(.6,.4,road));
      vec2 sd=100.-ac;bool alongZ=ac.x>64.&&ac.y<=64.,alongX=ac.y>64.&&ac.x<=64.;
      float s=alongZ?sd.x:sd.y,run=alongZ?vW.z:vW.x,sg=alongZ?sign(c.x):sign(c.y);
      if((alongZ||alongX)&&road>.5){
        float m=min(abs(s-9.),min(abs(s-18.),abs(s-27.)));
        diffuseColor.rgb+=.28*near*step(m,.35)*step(fract(run/14.),.5)+.3*near*step(s,.5);}`,
    rough: `
      float pud=0.;
      #if PBR_N>0
      pud=smoothstep(.6,.72,vn(vW.xz*.045+3.)*.8+vn(vW.xz*.31)*.2-er.x*.05)*(1.-quay)*(1.-smoothstep(900.,1800.,dist));
      #endif
      roughnessFactor=mix(mix(.88,.62,road)-er.x*.1,.05,pud);diffuseColor.rgb*=1.-.55*pud;pAO=mix(.4,.9,pud);`,
    normal: 'normal=normalize(normal-(viewMatrix*vec4(er.y,0.,er.z,0.)).xyz*.05*(1.-road)*(1.-pud));',
    emissive: `
      vec3 e=vec3(0.);
      if((alongZ||alongX)&&road>.5){
        float ln=floor(s/9.),p=run*sg+uTime*(22.+ln*7.),id=floor(p/46.),f=fract(p/46.)*46.;
        float has=step(.42,h21(vec2(id,ln+sg*3.+floor((alongZ?vW.x:vW.z)/100.)*5.)))*step(ln,3.5);
        float lat=abs(abs(fract(s/9.)*9.-4.5)-1.1);
        vec3 cc=sg>0.?vec3(1.,.86,.62):vec3(1.,.09,.04);
        e+=cc*has*(smoothstep(1.,.2,lat)*smoothstep(1.4,.3,abs(f-22.))*3.+smoothstep(5.,0.,lat)*smoothstep(12.,0.,abs(f-(sg>0.?14.:26.)))*.35)*near;
        e+=cc*.05*(1.-near);
      }
      vec2 lp=vec2(mod(vW.x,40.)-20.,mod(vW.z,40.)-20.);
      float edge=min(abs(ac.x-66.),abs(ac.y-66.));
      e+=vec3(1.,.55,.22)*(exp(-dot(lp,lp)*.006)*exp(-edge*.05)*.34+.03);
      e+=vec3(1.,.5,.2)*quay*exp(-pow(mod(vW.z,30.)-15.,2.)*.05)*.5;
      totalEmissiveRadiance+=e*(1.+er.x*.3);`,
  }),
  quay: patch(pbr({ color: 0x4a4744, side: THREE.DoubleSide }), 'quay', {
    color: 'float gr=grime(vW*vec3(2.,2.,2.),vN);diffuseColor.rgb*=1.+gr*.6;',
    rough: 'float wet=smoothstep(3.5,.5,vW.y);roughnessFactor=mix(.9,.2,wet);diffuseColor.rgb*=1.-.4*wet;pAO=.5;',
    emissive: 'totalEmissiveRadiance+=vec3(1.,.5,.2)*exp(-pow(mod(vW.z,30.)-15.,2.)*.03)*.3*smoothstep(0.,8.,vW.y)*(1.+gr*.5);',
  }),
  bridge: patch(pbr({ color: 0xc8391c }), 'bridge', {
    color: 'float gr=grime(vW*2.,vN);diffuseColor.rgb=mix(diffuseColor.rgb*(1.+gr*.25),vec3(.16,.06,.03),smoothstep(-.2,-.85,gr)*.65);',
    rough: 'float rust=smoothstep(-.2,-.85,gr);roughnessFactor=mix(.34,.92,rust);pAO=.42*(1.-rust*.6);',   // Lack glänzt, Rost ist stumpf
  }),
  bridgeCity: patch(pbr({ color: 0x53616e }), 'bridgeCity', {
    color: 'float gr=grime(vW*2.,vN);diffuseColor.rgb*=1.+gr*.5;',
    rough: 'metalnessFactor=.8;roughnessFactor=.36-gr*.2;',
    emissive: `float bl=exp(-pow(mod(vW.x,16.)-8.,2.)*.25)*step(abs(vN.y),.5)*step(vW.y,70.);
      totalEmissiveRadiance+=vec3(1.,.62,.28)*bl*1.6+vec3(.1,.45,.6)*smoothstep(60.,150.,vW.y)*.35*(1.+gr*.4);`,
  }),
};
const rawShader = (vert, frag, o = {}) => managed(new THREE.ShaderMaterial(Object.assign({ side: THREE.DoubleSide, uniforms: U, vertexShader: vert, fragmentShader: GLSL + frag }, o)));
const VW = 'varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}';

/* Wellen-Shader (Gerstner-Wellen): Der Vertex-Teil hebt und schiebt die Wasserfläche,
   der Fragment-Teil berechnet aus denselben Wellen Lichtkanten und Schaumkronen. */
const WAVES = `
vec4 wv(vec2 p,vec2 d,float len,float amp,inout vec2 gr,inout float cr){
  float k=6.2832/len,f=dot(d,p)*k-uT*sqrt(9.81*k),c=cos(f),s=sin(f);
  gr+=d*k*amp*c;cr+=s*amp;return vec4(d.x*c*amp*.8,s*amp,d.y*c*amp*.8,0.);}
vec3 waves(vec2 p,float near,out vec2 gr,out float cr){gr=vec2(0.);cr=0.;   // near: kleine Wellen nur in der Nähe
  vec4 o=wv(p,vec2(.35,.937),47.,.62,gr,cr)+wv(p,vec2(-.62,.785),29.,.36,gr,cr);
  #if WAVE_N>2
  o+=wv(p,vec2(.88,.475),17.,.2,gr,cr)+wv(p,vec2(-.2,-.98),9.5,.1,gr,cr);
  #endif
  #if WAVE_N>4
  if(near>.01)o+=wv(p,vec2(.71,.704),5.6,.055*near,gr,cr)+wv(p,vec2(-.83,.558),3.4,.03*near,gr,cr);
  #endif
  #if WAVE_N>6
  o+=wv(p,vec2(-.31,.951),83.,.26,gr,cr);if(near>.01)o+=wv(p,vec2(.29,-.957),2.1,.016*near,gr,cr);
  #endif
  return o.xyz;}`.replace(/uT\b/g, 'uTime');
const WATER_V = 'uniform float uTime;varying vec3 vW;varying vec2 vP;' + WAVES + `void main(){
  vec4 w=modelMatrix*vec4(position,1.);vP=w.xz;vec2 g;float c;
  w.xyz+=waves(vP,1.-smoothstep(20.,120.,distance(w.xyz,cameraPosition)),g,c)*(1.-smoothstep(250.,900.,distance(w.xyz,cameraPosition)));
  vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;
const WATER_F = 'varying vec3 vW;varying vec2 vP;uniform vec4 uWake;' + WAVES + `
/* Kielspur hinter dem Jet: xy = Neigung, z = Schaum */
vec3 wake(vec2 p){if(uWake.w<.01)return vec3(0.);
  vec2 f=vec2(-sin(uWake.z),-cos(uWake.z)),r=vec2(-f.y,f.x),q=p-uWake.xy;float s=26.-dot(q,f),l=dot(q,r);   // beginnt 26 m vor dem Jet, damit man sie von hinten sieht
  if(s<0.||s>240.)return vec3(0.);
  float a=uWake.w*smoothstep(0.,10.,s)*pow(1.-s/240.,1.5),e=abs(l)-(3.+s*.13),b=exp(-e*e/(3.+s*.12));
  return vec3(r*sign(l)*b*sin(e*1.1)*.55*a,(b*.9+exp(-l*l/(2.+s*.05))*.55)*a);}
`;
M.water = rawShader(WATER_V, WATER_F + `void main(){
  vec3 v=vW-cameraPosition;float l=length(v);v/=l;
  float k=1./(1.+l*.0035);vec2 p=vW.xz;
  float a=vn(p*.09+vec2(uTime*.7,uTime*.4)),b=vn(p*.23-vec2(uTime*.9,uTime*.2)),c=vn(p*.6+uTime);
  vec3 n=normalize(vec3((a-.5)*.42+(b-.5)*.3+(c-.5)*.14*k,1.,(b-.5)*.42+(a-.5)*.22+(c-.5)*.14*k));
  vec2 wg;float cr;waves(vP,1.-smoothstep(50.,320.,l),wg,cr);float wf=1.-smoothstep(500.,2400.,l);vec3 wk=wake(vP);
  n=normalize(n-vec3(wg.x,0.,wg.y)*wf*.85-vec3(wk.x,0.,wk.y));
  float fk=1.-smoothstep(250.,1100.,l);
  if(fk>.01){float sl=(riverX(p.y+4.)-riverX(p.y-4.))/8.;vec2 ac=normalize(vec2(1.,-sl));vec3 er=erosion(vec2(p.x-riverX(p.y),p.y*.35+uTime*5.)/13.,vec2(1.2,0.));
    n=normalize(n+vec3(ac.x,0.,ac.y)*er.y*.022*fk);}
  vec3 r=reflect(v,n);r.y=abs(r.y);
  float fr=.06+.94*pow(1.-max(dot(-v,n),0.),4.);
  vec3 lit=normalize(vec3(uSun.x,uSun.y+.4,uSun.z));
  vec3 deep=mix(uZen*.28,vec3(.02,.26,.30),.55);
  vec3 col=mix(deep,skyCol(r)*.92,clamp(fr,0.,1.));
  col+=uGlow*pow(max(dot(r,uSun),0.),160.)*1.6;
  col+=vec3(.02,.20,.18)*smoothstep(-.2,1.2,cr)*wf*(1.-fr);
  float sp=(vn(p*.35+uTime*.5)*.6+vn(p*1.1-uTime*.8)*.4),fo=smoothstep(.95,1.75,cr+sp*.75)*wf*.8+wk.z*smoothstep(.3,.75,sp+wk.z*.35)*.95;
  col=mix(col,vec3(.93,.97,1.)*(.72+.3*max(dot(n,lit),0.)),clamp(fo,0.,.92));
  gl_FragColor=vec4(haze(col*cloudShade(vW),vW),1.);}`);
M.waterCity = rawShader(WATER_V, WATER_F + `void main(){
  vec3 v=vW-cameraPosition;float l=length(v);v/=l;vec2 p=vW.xz;
  float a=vn(p*.1+vec2(uTime*.6,uTime*.3)),b=vn(p*.27-uTime*.7);
  vec3 n=normalize(vec3((a-.5)*.3+(b-.5)*.2,1.,(b-.5)*.3+(a-.5)*.2));
  vec2 wg;float cr;waves(vP,1.-smoothstep(50.,320.,l),wg,cr);float wf=1.-smoothstep(500.,2400.,l);vec3 wk=wake(vP);
  n=normalize(n-vec3(wg.x,0.,wg.y)*wf*.85-vec3(wk.x,0.,wk.y));
  float fk=1.-smoothstep(250.,1100.,l);
  if(fk>.01){float sl=(riverX(p.y+4.)-riverX(p.y-4.))/8.;vec2 ac=normalize(vec2(1.,-sl));vec3 er=erosion(vec2(p.x-riverX(p.y),p.y*.35+uTime*5.)/13.,vec2(1.2,0.));
    n=normalize(n+vec3(ac.x,0.,ac.y)*er.y*.018*fk);}
  vec3 r=reflect(v,n);r.y=abs(r.y);
  float fr=.08+.92*pow(1.-max(dot(-v,n),0.),4.);
  vec3 col=mix(vec3(.02,.05,.075),skyCol(r),fr*.85);
  float e=max(80.-abs(vW.x-riverX(vW.z)),0.);
  float ls=vn(vec2(p.y*.12+a*1.2,p.y*.01));
  col+=mix(vec3(1.,.5,.18),vec3(.2,.7,.85),step(.6,vn(vec2(p.y*.03,3.))))*smoothstep(.5,.9,ls)*exp(-e*.035)*(.45+.5*b);
  cr+=exp(-max(e,0.)*.35)*.9*(.6+.4*sin(uTime*1.3+p.y*.08));
  float sp=(vn(p*.35+uTime*.5)*.6+vn(p*1.1-uTime*.8)*.4),fo=smoothstep(.95,1.75,cr+sp*.75)*wf*.5+wk.z*smoothstep(.3,.75,sp+wk.z*.35)*.7;
  col=mix(col,mix(uHor,vec3(.8,.85,.9),.45)*.8,clamp(fo,0.,.8));
  gl_FragColor=vec4(haze(col*cloudShade(vW),vW),1.);}`);
M.sky = rawShader(`varying vec3 vD;void main(){vD=position;vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position=p.xyww;}`, `
  varying vec3 vD;uniform float uNight;void main(){vec3 d=normalize(vD),c=skyCol(d);
  if(d.y>.01){vec2 p=d.xz/(d.y+.12)*1.5+uTime*.006;float q=0.,a=.5;
    for(int i=0;i<5;i++){q+=a*vn(p);p=p*2.1+3.7;a*=.5;}
    vec2 cp=d.xz/(d.y+.12)*1.5+uTime*.006;float c0=vn(cp*1.3);vec2 cg=vec2(vn(cp*1.3+vec2(.2,0.))-c0,vn(cp*1.3+vec2(0.,.2))-c0);
    float ce=erosion(cp*3.2,vec2(-cg.y,cg.x)/max(length(cg),.001)*1.1).x;q+=ce*.075*smoothstep(.04,.25,d.y);
    float cl=smoothstep(.5,.78,q)*smoothstep(.02,.22,d.y);
    vec3 cc=mix(mix(uHor*1.05,uZen*1.5+uHor*.25,uNight*.75),vec3(1.),.55*(1.-uNight))+uGlow*pow(max(dot(d,uSun),0.),3.)*.45;
    c=mix(c,cc*(1.+ce*.05)*(1.-.22*smoothstep(.6,.95,q)),cl*.5*mix(.85,.4,uNight));
    vec2 sp=d.xz/(d.y+.3)*140.;float st=step(.9965,h21(floor(sp)));
    c+=st*uNight*smoothstep(.12,.6,d.y)*(1.-cl)*smoothstep(.5,.1,length(fract(sp)-.5));}
  c+=uGlow*smoothstep(.9993,.99965,dot(d,uSun))*1.4;
  gl_FragColor=vec4(c,1.);}`,
  { uniforms: Object.assign({ uNight: { value: 0 } }, U), side: THREE.BackSide, depthWrite: false });

/* ---------- Kartenstimmungen ---------- */
const MAPS = {
  gebirge: {
    name: 'Gebirge', height: mountainHeight, night: 0,
    sun: [-.55, .36, -.75], glow: [1, .82, .55],
    air: { mie: 5e-6, multi: [.004, .009, .018], sunPower: 19, sat: 1.2 },
    cloud: [490, 860, .43, .28], cloudSun: [1.0, .93, .82], cloudAmb: [.62, .71, .83], cloudLow: [.54, .61, .71],
    light: [0xffe2b8, 3.7], hemi: [0xa9d0ff, 0x57503c, 1.75],
  },
  stadt: {
    name: 'Großstadt', height: cityHeight, night: 1,
    sun: [.42, .028, -.9], glow: [1, .5, .18],
    air: { mie: 9e-6, multi: [.0025, .003, .008], sunPower: 17, sat: 1.15 },
    cloud: [560, 960, .47, 0], cloudSun: [1.15, .50, .22], cloudAmb: [.20, .19, .30], cloudLow: [.30, .19, .20],
    light: [0xff9a5c, 2.1], hemi: [0x5f8fb5, 0x4a2f22, 1.5],
  },
};

/* ---------- Weltverwaltung ---------- */
class World {
  constructor(scene) {
    this.scene = scene; this.group = new THREE.Group(); scene.add(this.group);
    this.chunks = new Map(); this.bridges = new Map();
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), M.sky);
    this.sky.frustumCulled = false; this.sky.renderOrder = -1; scene.add(this.sky);
    this.hemi = new THREE.HemisphereLight(); this.sun = new THREE.DirectionalLight();
    scene.add(this.hemi, this.sun, this.sun.target); this.sunDir = new THREE.Vector3(0, 1, 0);
    const sc = this.sun.shadow.camera; sc.left = sc.bottom = -430; sc.right = sc.top = 430; sc.near = 10; sc.far = 2600; this.sun.shadow.bias = -.0006; this.sun.shadow.normalBias = 1.2;
    const flat = new THREE.PlaneGeometry(14000, 14000).rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(new THREE.BufferGeometry(), M.water); this.water.frustumCulled = false; this.street = new THREE.Mesh(flat, M.street); this.street.receiveShadow = true;
    this.street.position.y = STREET_Y; scene.add(this.water, this.street);
    this.box = new THREE.BoxGeometry(1, 1, 1);
    this.spire = new THREE.ConeGeometry(.5, 1, 4, 1).rotateY(Math.PI / 4);
    // Tanne aus zwei Kegeln
    const t1 = new THREE.ConeGeometry(.34, .7, 6).toNonIndexed(), t2 = new THREE.ConeGeometry(.24, .55, 6).toNonIndexed();
    t1.translate(0, -.15, 0); t2.translate(0, .225, 0);
    this.treeGeo = new THREE.BufferGeometry();
    for (const n of ['position', 'normal']) {
      const a = t1.attributes[n].array, b = t2.attributes[n].array, r = new Float32Array(a.length + b.length);
      r.set(a); r.set(b, a.length); this.treeGeo.setAttribute(n, new THREE.BufferAttribute(r, 3));
    }
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.25, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    this.glowTex = new THREE.CanvasTexture(cv);
    this.beaconMat = new THREE.PointsMaterial({ map: this.glowTex, color: 0xff2a14, size: 26, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  }

  /* Übernimmt eine Grafikstufe. Danach muss setMap() die Kacheln neu bauen. */
  configure(q) {
    this.sun.castShadow = q.shadow > 0; if (q.shadow && this.sun.shadow.mapSize.x !== q.shadow) { this.sun.shadow.mapSize.set(q.shadow, q.shadow); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    this.q = q; this.radius = q.radius; U.uFog.value = q.fog; SEG = q.seg; CELL = CH / SEG; EROSION_OCT = q.erosion; [Sky.W, Sky.H, Sky.N] = q.sky;
    const idx = [];
    for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) {
      const a = j * (SEG + 1) + i, b = a + 1, c = a + SEG + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    this.index = new THREE.BufferAttribute(new Uint16Array(idx), 1);
    // Wasserfläche: Ringe um die Kamera, nah fein genug für Wellen, fern grob
    const wp = [], wi = [], [rn, sn] = q.water, grow = 2870 ** (1 / rn);
    for (let a = 0; a <= rn; a++) for (let b = 0; b < sn; b++) { const r = a ? 3 * grow ** a : 0, w = b / sn * Math.PI * 2; wp.push(Math.cos(w) * r, 0, Math.sin(w) * r); }
    for (let a = 0; a < rn; a++) for (let b = 0; b < sn; b++) { const p = a * sn + b, q = a * sn + (b + 1) % sn; wi.push(p, q, p + sn, q, q + sn, p + sn); }
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)); wg.setIndex(wi);
    this.water.geometry.dispose(); this.water.geometry = wg;
  }
  setMap(id) {
    for (const c of this.chunks.values()) this.drop(c);
    for (const b of this.bridges.values()) this.drop(b);
    this.chunks.clear(); this.bridges.clear();
    const m = this.map = MAPS[id]; this.id = id; this.city = id === 'stadt';
    U.uSun.value.set(...m.sun).normalize(); const air = Sky.build(id, m); U.uSky.value = air.tex; U.uHor.value.set(...air.hor); U.uZen.value.set(...air.zen); U.uGlow.value.set(...m.glow);
    U.uCloud.value.set(...m.cloud); U.uCSun.value.set(...m.cloudSun); U.uCAmb.value.set(...m.cloudAmb); U.uCLow.value.set(...m.cloudLow);
    M.sky.uniforms.uNight.value = m.night;
    this.sunDir.copy(U.uSun.value); if (this.city) this.sunDir.y += .3; this.sunDir.normalize(); this.sun.position.copy(this.sunDir); this.sun.target.position.set(0, 0, 0);
    this.sun.color.setRGB(...air.sun).lerp(new THREE.Color(m.light[0]), .5);   // Sonnenlicht, gefiltert durch die Luft
    this.sun.intensity = m.light[1];
    this.hemi.color.set(m.hemi[0]); this.hemi.groundColor.set(m.hemi[1]); this.hemi.intensity = m.hemi[2] * (this.q.shadow ? 1.45 : 1);   // Schatten schlucken Licht, der Himmel gleicht aus
    this.water.material = this.city ? M.waterCity : M.water; this.street.visible = this.city;
  }
  /* Spiegelumgebung: Himmel der Strecke über dunklem Boden, für jede Rauheit vorgefiltert */
  environment(renderer) {
    if (!this.envScene) {
      this.pmrem = new THREE.PMREMGenerator(renderer); this.envScene = new THREE.Scene(); this.envU = Object.assign({ uGnd: { value: new THREE.Vector3() } }, U);
      this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 32), managed(new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, toneMapped: false, uniforms: this.envU,
        vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: GLSL + 'varying vec3 d;uniform vec3 uGnd;void main(){vec3 v=normalize(d);vec3 s=pow(skyCol(vec3(v.x,max(v.y,.01),v.z)),vec3(2.2))*1.7;gl_FragColor=vec4(mix(uGnd,s,smoothstep(-.06,.10,v.y)),1.);}' }))));
    }
    this.envU.uGnd.value.set(...(this.city ? [.10, .055, .035] : [.05, .075, .07]));
    const old = this.env; this.env = this.pmrem.fromScene(this.envScene, 0, .1, 100); this.scene.environment = this.env.texture; if (old) old.dispose();
  }
  /* Schattenbereich folgt dem Jet, in festen Schritten, damit die Kanten nicht flimmern */
  aimSun(p, f) {
    if (!this.sun.castShadow) return; const st = 860 / this.q.shadow * 8, t = this.sun.target.position;
    t.set(Math.round((p.x + f.x * 300) / st) * st, Math.round(p.y / st) * st, Math.round((p.z + f.z * 300) / st) * st); this.sun.position.copy(t).addScaledVector(this.sunDir, 1300); this.sun.target.updateMatrixWorld();
  }
  drop(c) {
    this.group.remove(c.obj);
    c.obj.traverse(o => { if (o.userData.own) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); });
  }

  /* Lädt fehlende Kacheln, nächste zuerst. budget = wie viele pro Aufruf. */
  update(x, z, budget = this.q.budget) {
    const cx = Math.floor(x / CH), cz = Math.floor(z / CH), R = this.radius, miss = [];
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      if (i * i + j * j > (R + .5) ** 2) continue;
      const k = (cx + i) + ',' + (cz + j);
      if (!this.chunks.has(k)) miss.push([i * i + j * j, cx + i, cz + j, k]);
    }
    miss.sort((a, b) => a[0] - b[0]);
    for (const [, i, j, k] of miss.slice(0, budget)) {
      const c = this.city ? this.cityChunk(i, j) : this.rockChunk(i, j);
      this.chunks.set(k, c); this.group.add(occludes(c.obj));
    }
    for (const [k, c] of this.chunks) {
      const d = Math.max(Math.abs(c.i - cx), Math.abs(c.j - cz));
      if (d > R + 1) { this.drop(c); this.chunks.delete(k); } else if (c.near) c.near.visible = d <= this.q.treeDist;
    }
    const kb = Math.round((-z - RING_START) / RING_GAP / BRIDGE_EVERY - BRIDGE_AT / BRIDGE_EVERY);
    for (let k = kb - 2; k <= kb + 2; k++) if (!this.bridges.has(k)) {
      const b = this.makeBridge(k); this.bridges.set(k, b); this.group.add(occludes(b.obj));
    }
    for (const [k, b] of this.bridges) if (Math.abs(k - kb) > 3) { this.drop(b); this.bridges.delete(k); }
    this.street.position.x = x; this.street.position.z = z;
  }

  rockChunk(ci, cj) {
    const n = SEG + 1, w = n + 2, v = w + 2, B = new Float64Array(v * v), H = new Float32Array(w * w), E = new Float32Array(n * n), ox = ci * CH, oz = cj * CH;
    for (let j = 0; j < v; j++) for (let i = 0; i < v; i++) B[j * v + i] = baseHeight(ox + (i - 2) * CELL, oz + (j - 2) * CELL);
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
      const k = (j + 1) * v + i + 1;
      H[j * w + i] = erode(ox + (i - 1) * CELL, oz + (j - 1) * CELL, B[k], (B[k + 1] - B[k - 1]) / (2 * CELL), (B[k + v] - B[k - v]) / (2 * CELL));
      if (i && j && i <= n && j <= n) E[(j - 1) * n + i - 1] = eroded;
    }
    const pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3);
    for (let j = 0, q = 0; j < n; j++) for (let i = 0; i < n; i++, q += 3) {
      const k = (j + 1) * w + i + 1, dx = H[k - 1] - H[k + 1], dz = H[k - w] - H[k + w], dy = 2 * CELL, l = Math.hypot(dx, dy, dz);
      pos[q] = i * CELL; pos[q + 1] = H[k]; pos[q + 2] = j * CELL;
      nor[q] = dx / l; nor[q + 1] = dy / l; nor[q + 2] = dz / l;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('ero', new THREE.BufferAttribute(E, 1)); geo.setIndex(this.index);
    const obj = new THREE.Group(), mesh = new THREE.Mesh(geo, M.rock);
    mesh.userData.own = true; obj.add(mesh); obj.position.set(ox, 0, oz);
    // Bäume
    const r = seeded(ci * 7919 + cj * 104729), mats = [], m = new THREE.Matrix4();
    for (let t = 0; t < this.q.trees; t++) {
      const x = r() * CH, z = r() * CH, s = 13 + r() * 12;
      const i = Math.min(SEG - 1, x / CELL | 0), j = Math.min(SEG - 1, z / CELL | 0), q = (j * n + i) * 3;
      if (nor[q + 1] < .78 || noise((ox + x) / 170, (oz + z) / 170) < -.12) continue;
      const y = this.tri(pos[q + 1], pos[q + 4], pos[q + n * 3 + 1], pos[q + n * 3 + 4], x / CELL - i, z / CELL - j);
      if (y < 9 || y > 270) continue;
      mats.push(m.makeScale(s, s * 1.25, s).setPosition(x, y + s * .55, z).clone());
    }
    let near = null;
    if (mats.length) {
      near = new THREE.InstancedMesh(this.treeGeo, M.tree, mats.length);
      mats.forEach((a, i) => near.setMatrixAt(i, a)); obj.add(near);
    }
    return { obj, i: ci, j: cj, boxes: [], near, H };
  }
  tri(a, b, c, d, u, v) { return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v); }

  cityChunk(ci, cj) {
    const ox = ci * CH, oz = cj * CH, r = seeded(ci * 5387 + cj * 91193 + 5), boxes = [], spires = [], lights = [];
    const add = (x, z, w, d, y0, h) => { boxes.push([x - w / 2, y0, z - d / 2, x + w / 2, y0 + h, z + d / 2]); return y0 + h; };
    for (let b = 0; b < CH / BLOCK; b++) for (let a = 0; a < CH / BLOCK; a++) {
      const x = ox + (a + .5) * BLOCK, z = oz + (b + .5) * BLOCK;
      let dr = 1e9; for (let t = -62; t <= 62; t += 31) dr = Math.min(dr, Math.abs(x - riverX(z + t)));
      if (dr < RIVER + 88) continue;
      const core = clamp(.5 + noise(x / 1500, z / 1500) * 1.1 + ss(700, 150, dr) * .3, 0, 1), k = r();
      if (k < .5) {                                      // Hochhaus mit Rücksprüngen
        const w = 74 + r() * 44, d = 74 + r() * 44, h = 60 + core * core * 210 + Math.pow(r(), 3) * 190;
        let y = add(x, z, w, d, STREET_Y, h * (.35 + r() * .3)), s = .82;
        y = add(x, z, w * s, d * s, y, h * .35);
        if (r() < .65) { s *= .7; y = add(x, z, w * s, d * s, y, h * (.2 + r() * .3)); }
        if (h > 170 && r() < .6) { const sh = 40 + r() * 60; spires.push([x, y, z, w * s * .5, sh]); boxes.push([x - 5, y, z - 5, x + 5, y + sh, z + 5, 1]); y += sh; }
        if (y > 150) lights.push(x, y + 3, z);
      } else if (k < .94) {                              // vier Gebäude um einen Hof
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          const w = 38 + r() * 18, d = 38 + r() * 18, h = 24 + core * 70 + Math.pow(r(), 3) * core * 260;
          const y = add(x + sx * 32, z + sz * 32, w, d, STREET_Y, h);
          if (r() < .5) add(x + sx * 32 + r() * 8 - 4, z + sz * 32, w * .4, d * .4, y, 6 + r() * 7);
          if (y > 170) lights.push(x + sx * 32, y + 3, z + sz * 32);
        }
      }                                                  // sonst: Park
    }
    const obj = new THREE.Group(), m = new THREE.Matrix4(), solid = boxes.filter(b => !b[6]);
    if (solid.length) {
      const im = new THREE.InstancedMesh(this.box, M.tower, solid.length);
      solid.forEach((b, i) => im.setMatrixAt(i, m.makeScale(b[3] - b[0], b[4] - b[1], b[5] - b[2]).setPosition((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2)));
      obj.add(im);
    }
    if (spires.length) {
      const im = new THREE.InstancedMesh(this.spire, M.bridgeCity, spires.length);
      spires.forEach((s, i) => im.setMatrixAt(i, m.makeScale(s[3], s[4], s[3]).setPosition(s[0], s[1] + s[4] / 2, s[2])));
      obj.add(im);
    }
    if (lights.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(lights, 3));
      const p = new THREE.Points(g, this.beaconMat); p.userData.own = true; obj.add(p);
    }
    // Kaimauern dort, wo der Kanal durch diese Kachel läuft
    const v = [], nn = [];
    for (let t = 0; t < 40; t++) {
      const z0 = oz + t * 20, z1 = z0 + 20, x0 = riverX(z0), x1 = riverX(z1);
      if (Math.floor(x0 / CH) !== ci) continue;
      for (const s of [-1, 1]) {
        const a = x0 + s * RIVER, b = x1 + s * RIVER;
        v.push(a, -2, z0, b, -2, z1, a, STREET_Y, z0, b, -2, z1, b, STREET_Y, z1, a, STREET_Y, z0);
        for (let q = 0; q < 6; q++) nn.push(-s, 0, 0);
      }
    }
    if (v.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3));
      const q = new THREE.Mesh(g, M.quay); q.userData.own = true; obj.add(q);
    }
    return { obj, i: ci, j: cj, boxes };
  }

  makeBridge(k) {
    const z = bridgeZ(k), x = riverX(z), tw = 104, span = this.city ? 172 : 300, top = 138, boxes = [], bars = [];
    const add = (cx, cy, w, h, d, dz = 0) => boxes.push([cx - w / 2, cy - h / 2, z + dz - d / 2, cx + w / 2, cy + h / 2, z + dz + d / 2]);
    add(x, 56, span * 2, 5, 22);
    for (const s of [-1, 1]) {
      for (const q of [-1, 1]) add(x + s * tw, top / 2 - 10, 9, top + 20, 6, q * 12);
      add(x + s * tw, top - 4, 9, 7, 30); add(x + s * tw, 98, 7, 5, 24);
      if (this.city) add(x + s * (span - 7), 31, 14, 46, 24);
    }
    // Tragseile (nur Optik)
    const curve = u => Math.abs(u) <= tw ? 66 + (top - 66) * (u / tw) ** 2 : lerp(top, 60, (Math.abs(u) - tw) / (span - tw));
    for (const q of [-1, 1]) for (let i = 0; i < 28; i++) {
      const u0 = lerp(-span, span, i / 28), u1 = lerp(-span, span, (i + 1) / 28), y0 = curve(u0), y1 = curve(u1);
      bars.push([x + (u0 + u1) / 2, (y0 + y1) / 2, z + q * 11, Math.hypot(u1 - u0, y1 - y0) + .5, 1.3, Math.atan2(y1 - y0, u1 - u0)]);
      if (y1 > 62) bars.push([x + u1, (y1 + 58) / 2, z + q * 11, y1 - 58, .5, Math.PI / 2]);
    }
    const im = new THREE.InstancedMesh(this.box, this.city ? M.bridgeCity : M.bridge, boxes.length + bars.length), o = new THREE.Object3D();
    boxes.forEach((b, i) => { o.rotation.z = 0; o.position.set((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2); o.scale.set(b[3] - b[0], b[4] - b[1], b[5] - b[2]); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    bars.forEach((b, i) => { o.position.set(b[0], b[1], b[2]); o.scale.set(b[3], b[4], b[4]); o.rotation.z = b[5]; o.updateMatrix(); im.setMatrixAt(boxes.length + i, o.matrix); });
    const obj = new THREE.Group(); obj.add(im);
    return { obj, boxes, z };
  }

  /* Bodenhöhe exakt so, wie sie gezeichnet wird */
  ground(x, z) {
    if (this.city) return cityHeight(x, z);
    const gx = x / CELL, gz = z / CELL, i = Math.floor(gx), j = Math.floor(gz), c = this.chunks.get(Math.floor(i / SEG) + ',' + Math.floor(j / SEG));
    const H = c ? (a, b) => c.H[(b - c.j * SEG + 1) * (SEG + 3) + a - c.i * SEG + 1] : (a, b) => mountainHeight(a * CELL, b * CELL);
    return this.tri(H(i, j), H(i + 1, j), H(i, j + 1), H(i + 1, j + 1), gx - i, gz - j);
  }
  /* Steckt ein Punkt in Gebäude oder Brücke? pad = Sicherheitsabstand */
  inBox(x, y, z, pad = 0) {
    const hit = b => x > b[0] - pad && x < b[3] + pad && y > b[1] - pad && y < b[4] + pad && z > b[2] - pad && z < b[5] + pad;
    const c = this.chunks.get(Math.floor(x / CH) + ',' + Math.floor(z / CH));
    if (c && c.boxes.some(hit)) return true;
    for (const b of this.bridges.values()) if (Math.abs(b.z - z) < 60 && b.boxes.some(hit)) return true;
    return false;
  }
  solid(x, y, z, pad = 0) { return y < Math.max(0, this.ground(x, z)) + pad || this.inBox(x, y, z, pad); }
}
