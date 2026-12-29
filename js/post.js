/* Nachbearbeitung des fertigen Bildes: Bewegungsunschärfe und Farbkorrektur in einem Durchgang.
   Das Bild wird vom Bildschirm in eine Textur kopiert und verändert wieder ausgegeben. */
'use strict';

const GRADES = {
  // Kontrast, Sättigung, Vignette | Tönung der Schatten und der Lichter
  gebirge: { look: [.16, 1.14, .24], shadow: [.004, .018, .036], high: [.030, .012, -.020], fx: [.20, .16] },
  stadt: { look: [.28, 1.12, .34], shadow: [-.012, .014, .040], high: [.040, .010, -.030], fx: [.38, .42] },
};
class Post {
  constructor(clouds) {
    this.clouds = clouds; this.blur = true; this.prev = new THREE.Matrix4(); this.last = new THREE.Vector3(1e9, 0, 0); this.zero = new THREE.Vector2();
    this.u = {
      uImg: { value: null }, uDepth: clouds.u.uDepth, uMask: { value: clouds.depth.texture }, uInv: { value: new THREE.Matrix4() }, uPrev: { value: new THREE.Matrix4() },
      uCam: { value: new THREE.Vector3() }, uShut: { value: 0 }, uGround: { value: 0 }, uLook: { value: new THREE.Vector3() }, uShadow: { value: new THREE.Vector3() }, uHigh: { value: new THREE.Vector3() },
      uSpeed: { value: 0 }, uTime: U.uTime, uAspect: { value: 1 }, uSunP: { value: new THREE.Vector3() }, uGlow: U.uGlow, uFx: { value: new THREE.Vector2() },   // uFx: Stärke von Lichtstrahlen und Leuchten
    };
    this.scene = new THREE.Scene(); this.cam = new THREE.Camera();
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), managed(new THREE.ShaderMaterial({
      uniforms: this.u, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 vU;void main(){vU=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `
      varying vec2 vU;uniform sampler2D uImg,uDepth,uMask;uniform mat4 uInv,uPrev;uniform vec3 uCam,uLook,uShadow,uHigh;uniform vec3 uSunP,uGlow;uniform vec2 uFx;uniform float uShut,uGround,uSpeed,uTime,uAspect;
      /* Wie weit hat sich dieser Bildpunkt seit dem letzten Bild bewegt? */
      vec2 velocity(vec2 uv){
        vec4 w=uInv*vec4(vec3(uv,texture2D(uDepth,uv).r)*2.-1.,1.);vec3 d=w.xyz/w.w-uCam;
        if(d.y<-.001){float k=(uGround-uCam.y)/d.y;if(k>0.&&k<1.)d*=k;}      // Wasser und Straßen fehlen im Tiefenbild
        vec4 q=uPrev*vec4(uCam+d,1.);if(q.w<=0.)return vec2(0.);
        vec2 v=(uv-(q.xy/q.w*.5+.5))*uShut;float l=length(v*vec2(uAspect,1.));return v*min(1.,.06/max(l,1e-5));}
      vec3 grade(vec3 c){
        float l=dot(c,vec3(.299,.587,.114));
        c+=uShadow*(1.-smoothstep(0.,.55,l))+uHigh*smoothstep(.35,1.,l);      // kühle Schatten, warme Lichter
        c=clamp(c,0.,1.);c=mix(c,c*c*(3.-2.*c),uLook.x);                      // S-Kurve für Kontrast
        l=dot(c,vec3(.299,.587,.114));float s=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
        return clamp(mix(vec3(l),c,1.+(uLook.y-1.)*(1.6-s)),0.,1.);}          // blasse Farben stärker anheben als kräftige
      #if BLOOM>0
      /* Leuchten: helle Stellen aus den verkleinerten Bildstufen, weich verteilt */
      vec3 glowAt(float lod){vec2 px=exp2(lod)/vec2(textureSize(uImg,0));vec3 s=vec3(0.);
        for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec3 q=textureLod(uImg,vU+vec2(x,y)*px*.9,lod).rgb;float m=max(q.r,max(q.g,q.b));
          s+=q*smoothstep(.62,1.05,m)*(x==0&&y==0?.25:(x==0||y==0?.125:.0625));}
        return s;}
      #endif
      void main(){
        float me=texture2D(uMask,vU).r;vec3 c=textureLod(uImg,vU,0.).rgb;
        if(uShut>0.&&me<.5){
          vec2 v=velocity(vU);
          if(length(v)>.0008){
            float n=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))),t=1.;
            for(int i=0;i<BLUR_N;i++){vec2 p=vU+v*((float(i)+n)/float(BLUR_N)-.5);
              float k=(1.-smoothstep(.05,.5,texture2D(uMask,p).r))*step(abs(p.x-.5),.5)*step(abs(p.y-.5),.5);   // der eigene Jet schmiert nicht ins Bild
              c+=textureLod(uImg,p,0.).rgb*k;t+=k;}
            c/=t;}
        }
        vec2 e=vU-.5;float r=dot(e,e);
        if(uSpeed>0.&&me<.5){vec2 o=e*r*uSpeed*.02;c.r=mix(c.r,textureLod(uImg,vU+o,0.).r,.5);c.b=mix(c.b,textureLod(uImg,vU-o,0.).b,.5);}   // Farbsaum am Rand bei Überschall
        vec3 li=vec3(0.);
        #if BLOOM==1
        li+=(glowAt(3.)*.6+glowAt(5.)*.6)*uFx.y;
        #elif BLOOM>1
        li+=(glowAt(2.)*.35+glowAt(3.)*.35+glowAt(4.)*.35+glowAt(5.)*.35+glowAt(6.)*.3)*uFx.y;
        #endif
        #if RAYS_N>0
        if(uSunP.z>0.){                                                        // Lichtstrahlen: freier Himmel zwischen hier und der Sonne
          float n=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))),s=0.;vec2 dl=(uSunP.xy-vU)*.92;
          for(int i=0;i<RAYS_N;i++){vec2 p=vU+dl*(float(i)+n)/float(RAYS_N);
            if(abs(p.x-.5)<.5&&abs(p.y-.5)<.5)s+=step(.99999,texture2D(uDepth,p).r)*(1.-texture2D(uMask,p).r)*smoothstep(.55,1.,dot(textureLod(uImg,p,2.).rgb,vec3(.34,.5,.16)));}
          float far=length((uSunP.xy-vU)*vec2(uAspect,1.));
          li+=uGlow*(s/float(RAYS_N))*exp(-far*1.5)*uSunP.z*uFx.x*(me>.5?.35:1.);}
        #endif
        c=1.-(1.-clamp(c,0.,1.))*(1.-clamp(li,0.,.85));                          // weich aufhellen statt überstrahlen
        c=grade(c);c*=1.-uLook.z*smoothstep(.12,.62,r);
        c+=(fract(sin(dot(gl_FragCoord.xy+fract(uTime)*61.,vec2(12.9898,78.233)))*43758.5453)-.5)*.014;
        gl_FragColor=vec4(c,1.);}`,
    }))); m.frustumCulled = false; this.scene.add(m);
  }
  setMap(id) { const g = GRADES[id]; this.u.uLook.value.set(...g.look); this.u.uShadow.value.set(...g.shadow); this.u.uHigh.value.set(...g.high); this.u.uFx.value.set(...g.fx); this.u.uGround.value = id === 'stadt' ? STREET_Y : 0; }
  configure(q) { this.mips = q.defines.BLOOM > 0; if (this.tex) { this.tex.dispose(); this.tex = null; } }
  /* fast: 0..1, wie nah am Höchsttempo */
  render(renderer, camera, dt, fast) {
    const u = this.u, s = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (!this.tex || this.tex.image.width !== s.x || this.tex.image.height !== s.y) {
      if (this.tex) this.tex.dispose(); this.tex = new THREE.FramebufferTexture(s.x, s.y); this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter; u.uImg.value = this.tex;
      if (this.mips) { this.tex.generateMipmaps = true; this.tex.minFilter = THREE.LinearMipmapLinearFilter; }
    }
    const vp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), jump = this.last.distanceTo(camera.position) > 60;
    u.uInv.value.copy(vp).invert(); u.uPrev.value.copy(jump ? vp : this.prev); u.uCam.value.copy(camera.position); u.uAspect.value = s.x / s.y;
    u.uShut.value = this.blur && !jump ? (.9 + fast * .7) * clamp(.0167 / dt, .3, 2) : 0; u.uSpeed.value = this.blur ? Math.max(0, fast - .6) * 2.5 : 0;
    const sun = new THREE.Vector4(...U.uSun.value.toArray(), 0).applyMatrix4(vp), sx = sun.x / sun.w * .5 + .5, sy = sun.y / sun.w * .5 + .5;
    u.uSunP.value.set(sx, sy, sun.w > 0 ? 1 - ss(.55, 1.1, Math.max(Math.abs(sx - .5), Math.abs(sy - .5))) : 0);
    this.prev.copy(vp); this.last.copy(camera.position);
    renderer.copyFramebufferToTexture(this.zero, this.tex);
    if (this.mips) {                         // Three.js r160 erzeugt die kleinen Bildstufen beim Kopieren nicht selbst
      const gl = renderer.getContext(); renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(this.tex).__webglTexture); gl.generateMipmap(gl.TEXTURE_2D); renderer.state.unbindTexture();
    }
    renderer.render(this.scene, this.cam);
  }
}
