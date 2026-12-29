/* Volumetrische Wolken.
   Jeder Bildpunkt schickt einen Strahl durch die Wolkenschicht und sammelt Dichte und Licht ein (Raymarching).
   Ablauf pro Bild: 1. Tiefe von Bergen/Häusern klein rendern, 2. Wolken klein rendern, 3. über das große Bild legen. */
'use strict';

/* Kachelbares 3D-Rauschen: R = Grundform (Perlin mit Worley-Blasen), G = feine Blasen zum Ausfransen */
function cloudNoise(N = 48) {
  const r = seeded(4711), d = new Uint8Array(N * N * N * 2);
  const worley = n => {                      // Abstand zum nächsten Punkt, n Zellen pro Kachel
    const pt = Float32Array.from({ length: n * n * n * 3 }, r);
    return (x, y, z) => {
      x *= n; y *= n; z *= n; const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let m = 9;
      for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const q = (((Z + k + n) % n * n + (Y + j + n) % n) * n + (X + i + n) % n) * 3;
        const a = X + i + pt[q] - x, b = Y + j + pt[q + 1] - y, c = Z + k + pt[q + 2] - z; m = Math.min(m, a * a + b * b + c * c);
      }
      return 1 - Math.min(1, Math.sqrt(m));
    };
  };
  const value = n => {                       // weiches Wertrauschen
    const v = Float32Array.from({ length: n * n * n }, r), f = t => t * t * (3 - 2 * t);
    return (x, y, z) => {
      x *= n; y *= n; z *= n; const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), a = f(x - X), b = f(y - Y), c = f(z - Z);
      const g = (i, j, k) => v[((Z + k) % n * n + (Y + j) % n) * n + (X + i) % n];
      return lerp(lerp(lerp(g(0, 0, 0), g(1, 0, 0), a), lerp(g(0, 1, 0), g(1, 1, 0), a), b), lerp(lerp(g(0, 0, 1), g(1, 0, 1), a), lerp(g(0, 1, 1), g(1, 1, 1), a), b), c);
    };
  };
  const v1 = value(4), v2 = value(8), v3 = value(16), w1 = worley(4), w2 = worley(8), w3 = worley(14);
  for (let k = 0, q = 0; k < N; k++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i / N, y = j / N, z = k / N, p = v1(x, y, z) * .55 + v2(x, y, z) * .3 + v3(x, y, z) * .15, b = w2(x, y, z);
    d[q++] = 255 * clamp(p * .55 + w1(x, y, z) * .4 + b * .16, 0, 1); d[q++] = 255 * clamp(b * .6 + w3(x, y, z) * .4, 0, 1);
  }
  const t = new THREE.Data3DTexture(d, N, N, N);
  t.format = THREE.RGFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}
const NOISE = {};                            // je Größe nur einmal berechnen

const JET_LAYER = 2;                         // eigener Jet: Maske für die Bewegungsunschärfe
const CLOUD_LAYER = 1;                       // Kamera-Ebene mit allem, was Wolken verdecken kann
class Clouds {
  constructor(scene) {
    this.res = .42; this.jetMat = new THREE.MeshBasicMaterial({ color: 0xffffff, depthWrite: false, side: THREE.DoubleSide }); this.depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    this.rt = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
    this.depth = new THREE.WebGLRenderTarget(4, 4); this.depth.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.u = Object.assign({ uDepth: { value: this.depth.depthTexture }, uInv: { value: new THREE.Matrix4() }, uCamM: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, uNF: { value: new THREE.Vector2() }, uDetail: { value: 1 } }, U);
    const quad = new THREE.PlaneGeometry(2, 2), full = 'varying vec2 vU;void main(){vU=uv;gl_Position=vec4(position.xy,Z,1.);}';
    this.pass = new THREE.Scene(); this.cam = new THREE.Camera();
    const m = new THREE.Mesh(quad, managed(new THREE.ShaderMaterial({
      uniforms: this.u, depthTest: false, depthWrite: false, vertexShader: full.replace('Z', '0.'),
      fragmentShader: GLSL + `
      varying vec2 vU;uniform sampler2D uDepth;uniform mat4 uInv,uCamM;uniform vec3 uCam;uniform vec2 uNF;uniform float uDetail;
      float hg(float c,float g){return (1.-g*g)/pow(1.+g*g-2.*g*c,1.5);}
      float light(vec3 p){                                       // wie viel Sonne kommt durch die Wolke bis hierher?
        float o=0.,s=LIGHT_N>3?12.:24.;for(int i=0;i<LIGHT_N;i++){p+=uSun*s;o+=cloudD(p,0.)*s;s*=LIGHT_N>3?1.6:1.9;}
        return exp(-o*.026)*.8+exp(-o*.006)*.2;}
      void main(){
        vec4 v=uInv*vec4(vU*2.-1.,1.,1.);vec3 vd=normalize(v.xyz/v.w),rd=normalize(mat3(uCamM)*vd);
        gl_FragColor=vec4(0.);
        float a=(uCloud.x-uCam.y)/rd.y,b=(uCloud.y-uCam.y)/rd.y,t0=max(min(a,b),0.),t1=min(max(a,b),7600.);
        float z=texture2D(uDepth,vU).r;
        if(z<1.)t1=min(t1,2.*uNF.x*uNF.y/(uNF.y+uNF.x-(z*2.-1.)*(uNF.y-uNF.x))/-vd.z);
        if(t0>=t1)return;
        float c=dot(rd,uSun),ph=mix(hg(c,.62),hg(c,-.25),.45)*.55+.45;
        float jit=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
        float t=t0,T=1.,tw=0.,w=0.;vec3 L=vec3(0.);t+=max(16.,t*.06)*CLOUD_DT*jit;
        for(int i=0;i<CLOUD_STEPS;i++){
          if(t>t1||T<.02)break;
          float dt=max(16.,t*.06)*CLOUD_DT;vec3 p=uCam+rd*t;float d=cloudD(p,uDetail);
          if(d>.004){
            float h=(p.y-uCloud.x)/(uCloud.y-uCloud.x),e=exp(-d*dt*.045),powder=1.-.45*exp(-d*7.);
            vec3 S=uCSun*light(p)*ph*powder+mix(uCLow,uCAmb,smoothstep(0.,.75,h));
            float k=T*(1.-e);L+=S*k;tw+=t*k;w+=k;T*=e;
          }
          t+=dt;
        }
        float al=1.-T;if(al<.004)return;
        vec3 col=L/max(w,.0001);col=col/(1.+max(max(col.r,max(col.g,col.b))-.8,0.)*.7);   // Spitzlichter weich begrenzen
        float far=tw/w,f=1.-exp(-pow(far/4300.,2.));
        col=mix(col,skyCol(normalize(vec3(rd.x,max(rd.y,0.),rd.z))),f);al*=1.-smoothstep(4200.,7400.,far);
        gl_FragColor=vec4(col*al,al);}`,
    }))); m.frustumCulled = false; this.pass.add(m);
    // Das Ergebnis liegt in 60 m Tiefe: der eigene Jet bleibt davor
    const n = .8, f = 9000, z = (f + n) / (f - n) - 2 * f * n / ((f - n) * 60);
    this.view = new THREE.Mesh(quad, new THREE.ShaderMaterial({
      uniforms: { t: { value: this.rt.texture }, px: { value: new THREE.Vector2() } }, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, vertexShader: full.replace('Z', z.toFixed(6)),
      fragmentShader: `varying vec2 vU;uniform sampler2D t;uniform vec2 px;void main(){   // kleine Unschärfe gegen Körnung
        gl_FragColor=texture2D(t,vU)*.36+(texture2D(t,vU+px*vec2(.9,.4))+texture2D(t,vU+px*vec2(-.4,.9))+texture2D(t,vU+px*vec2(-.9,-.4))+texture2D(t,vU+px*vec2(.4,-.9)))*.16;}`,
    })); this.view.frustumCulled = false; this.view.renderOrder = 1; scene.add(this.view);
  }
  configure(q) { this.res = q.cloudRes; U.uNoise.value = NOISE[q.noise] = NOISE[q.noise] || cloudNoise(q.noise); }
  render(renderer, scene, camera, w, h) {
    this.view.visible = this.res > 0;
    const s = this.res || .27, W = Math.max(8, w * s | 0), H = Math.max(8, h * s | 0);
    if (this.rt.width !== W || this.rt.height !== H) { this.rt.setSize(W, H); this.depth.setSize(W, H); this.view.material.uniforms.px.value.set(1 / W, 1 / H); }
    const u = this.u, mask = camera.layers.mask, auto = scene.matrixWorldAutoUpdate;
    u.uInv.value.copy(camera.projectionMatrixInverse); u.uCamM.value.copy(camera.matrixWorld); u.uCam.value.copy(camera.position); u.uNF.value.set(camera.near, camera.far); u.uDetail.value = this.res > .3 ? 1 : .6;
    camera.layers.set(CLOUD_LAYER); scene.overrideMaterial = this.depthMat;
    renderer.setRenderTarget(this.depth); renderer.clear(); renderer.render(scene, camera);
    renderer.autoClear = false; camera.layers.set(JET_LAYER); scene.overrideMaterial = this.jetMat; renderer.render(scene, camera); renderer.autoClear = true;
    scene.overrideMaterial = null; camera.layers.mask = mask; scene.matrixWorldAutoUpdate = auto;
    if (!this.res) return renderer.setRenderTarget(null);
    renderer.setRenderTarget(this.rt); renderer.render(this.pass, this.cam); renderer.setRenderTarget(null);
  }
}
/* Meldet Objekte für den Tiefendurchlauf an */
function occludes(obj) { obj.traverse(o => { if (o.isMesh && !(o.material && o.material.transparent)) o.castShadow = o.receiveShadow = true; if (o.isMesh && o.material !== M.tree && !(o.material && o.material.transparent)) o.layers.enable(CLOUD_LAYER); }); return obj; }
