/* Spielablauf: Eingabe, Flug, Gegner, Ringe, Kamera, Anzeige */
'use strict';
{
const $ = id => document.getElementById(id), body = document.body, V3 = THREE.Vector3;
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('schallmauer.' + k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('schallmauer.' + k, JSON.stringify(v)); } catch (e) {} } };
const MACH1 = 340, CRUISE = 180, SLOW = 95, FAST = 372, CEIL = 1500;

/* ---------- Grundgerüst ---------- */
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(65, 1, .8, 9000);
const world = new World(scene), fx = new Particles(scene), hud = $('hud').getContext('2d');
let W = 0, H = 0, ratio = Math.min(devicePixelRatio || 1, 1.75);
function resize() {
  W = innerWidth; H = innerHeight; renderer.setPixelRatio(ratio); renderer.setSize(W, H, false);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  const d = Math.min(devicePixelRatio || 1, 2); $('hud').width = W * d; $('hud').height = H * d; hud.setTransform(d, 0, 0, d, 0, 0);
}
addEventListener('resize', resize); resize();

const opt = Object.assign({ map: 'gebirge', mode: 'mission', paint: 'signal', inv: false, steer: 'finger' }, store.get('opt', {}));
if (!MAPS[opt.map]) opt.map = 'gebirge'; if (!PAINTS[opt.paint]) opt.paint = 'signal';
const best = store.get('best', {});
const jet = makeJet(PAINTS[opt.paint], world.glowTex); scene.add(jet);
const trails = [new Ribbon(scene), new Ribbon(scene)];
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: world.glowTex, color: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
scene.add(shadow);

/* Geschwindigkeitsstreifen */
const DUST = CALM ? 0 : 130, dust = Array.from({ length: DUST }, () => [Math.random() * 200, Math.random() * 200, Math.random() * 200]);
const dustPos = new Float32Array(DUST * 6), dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const dustMesh = new THREE.LineSegments(dustGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .2, depthWrite: false })); dustMesh.frustumCulled = false; scene.add(dustMesh);

/* Überschallkegel */
const cone = new THREE.Mesh(new THREE.ConeGeometry(9, 11, 40, 1, true).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { a: { value: 0 } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;uniform float a;void main(){gl_FragColor=vec4(1.,1.,1.,a*pow(1.-u.y,1.5)*smoothstep(0.,.12,u.y)*.75);}' }));
cone.position.z = 1; jet.add(cone);

/* ---------- Zustand ---------- */
let state = 'menu', tMenu = 0, cam3 = true, lastT = 0;
const P = { pos: new V3(), fwd: new V3(0, 0, -1), yaw: 0, pitch: 0, roll: 0, speed: CRUISE, fuel: 1, hull: 100, spin: 0, spinDir: 1, safe: 0, dead: 0, gun: 0, ammo: 4, reload: 0, mach: false };
const G = { time: 0, score: 0, combo: 0, rings: 0, kills: 0, near: 0, nearT: 0, next: 0, top: 0, spawn: 0, bump: 0, maxCombo: 0 };
const cy = { yaw: 0, pitch: 0, roll: 0, dist: 22, shake: 0, fov: 65 };
const up = new V3(0, 1, 0), t1 = new V3(), t2 = new V3(), t3 = new V3();
const dirOf = (yaw, pitch, o) => o.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));

/* ---------- Ringe ---------- */
const ringData = i => {
  const z = ringZ(i), bridge = ((i % BRIDGE_EVERY) + BRIDGE_EVERY) % BRIDGE_EVERY === BRIDGE_AT, k = Math.floor(i / BRIDGE_EVERY);
  if (bridge) return { x: riverX(z), y: k % 2 ? 98 : 28, z, r: 23 };
  const hi = rnd2(i, 5);
  return { x: riverX(z) + (rnd2(i, 9) - .5) * 80, y: 48 + hi * hi * 150, z, r: 30 };
};
const ringGeo = new THREE.TorusGeometry(1, .045, 8, 56), rings = [];
for (let n = 0; n < 5; n++) { const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, depthWrite: false, side: THREE.DoubleSide })); m.rotation.order = 'YXZ'; scene.add(m); rings.push(m); }
function layRings() {
  rings.forEach((m, n) => {
    const i = G.next + n, d = ringData(i); m.position.set(d.x, d.y, d.z); m.rotation.y = riverYaw(d.z); m.userData = d; m.scale.setScalar(d.r);
    m.material.color.set(n ? 0xffffff : 0xff5a14); m.material.opacity = n ? .75 - n * .12 : 1;
  });
}

/* ---------- Geschosse ---------- */
const boltGeo = new THREE.BoxGeometry(.28, .28, 9);
const makeBolts = (n, color) => {
  const m = new THREE.InstancedMesh(boltGeo, new THREE.MeshBasicMaterial({ color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }), n);
  m.frustumCulled = false; scene.add(m); return { m, i: 0, l: Array.from({ length: n }, () => ({ life: 0, p: new V3(), v: new V3() })) };
};
const shots = makeBolts(70, 0xffd080), bolts = makeBolts(40, 0xff3a20), O = new THREE.Object3D();
function fire(set, p, v, life) { const b = set.l[set.i]; set.i = (set.i + 1) % set.l.length; b.p.copy(p); b.v.copy(v); b.life = life; }
function stepBolts(set, dt, hit, scale) {
  set.l.forEach((b, i) => {
    if (b.life > 0) { b.life -= dt; b.p.addScaledVector(b.v, dt); if (hit(b)) b.life = 0; }
    if (b.life > 0) { O.position.copy(b.p); O.lookAt(t1.copy(b.p).add(b.v)); O.scale.setScalar(scale); } else O.scale.setScalar(0);
    O.updateMatrix(); set.m.setMatrixAt(i, O.matrix);
  });
  set.m.instanceMatrix.needsUpdate = true;
}
const missiles = [], missGeo = new THREE.CylinderGeometry(.16, .16, 3, 6).rotateX(Math.PI / 2), missMat = new THREE.MeshBasicMaterial({ color: 0xf2f2f2 });

/* ---------- Gegner ---------- */
const FOE = { body: 0x2a2526, accent: 0xff2a10 }, foes = [];
for (let i = 0; i < 3; i++) { const m = makeJet(FOE, world.glowTex); m.visible = false; m.scale.setScalar(1.35); scene.add(m); foes.push({ m, on: false, p: m.position, v: new V3(), hp: 0 }); }
function spawnFoe() {
  const f = foes.find(q => !q.on); if (!f) return;
  Object.assign(f, { on: true, hp: 5, t: Math.random() * 9, shoot: 1.5 + Math.random() * 1.5, sp: 120 + Math.random() * 25, side: Math.random() * 6 }); f.m.visible = true;
  f.p.set(0, 100, P.pos.z - 1100 - Math.random() * 300); f.p.x = riverX(f.p.z);
}
function killFoe(f) {
  f.on = false; f.m.visible = false; fx.boom(f.p.x, f.p.y, f.p.z, 1.2); Snd.boom(); G.kills++; addScore(250);
  if (opt.mode === 'mission') G.time += 3; say('Abschuss +250'); cy.shake = Math.max(cy.shake, .5);
}
function stepFoe(f, dt) {
  f.t += dt; f.p.z -= f.sp * dt; const ox = f.p.x, oy = f.p.y;
  f.p.x = lerp(f.p.x, riverX(f.p.z) + Math.sin(f.t * .55 + f.side) * 42, 1 - Math.exp(-3 * dt)); f.p.y = 102 + Math.sin(f.t * .8 + f.side) * 22;
  f.v.set((f.p.x - ox) / dt, (f.p.y - oy) / dt, -f.sp);
  const yaw = Math.atan2(-f.v.x, f.sp); f.m.rotation.set(f.v.y / f.sp, yaw, clamp((yaw - (f.py ?? yaw)) / dt * 1.6, -1, 1) * .5 + (f.m.rotation.z || 0) * .5); f.py = yaw;
  const d = f.p.distanceTo(P.pos);
  if (f.p.z > P.pos.z + 160 || d > 2600) { f.on = false; f.m.visible = false; return; }
  f.shoot -= dt;
  if (f.shoot < 0 && d < 900 && d > 130 && !P.dead) {
    f.shoot = 1.1 + Math.random() * 1.3;
    const t = d / (260 + P.speed); t1.copy(P.pos).addScaledVector(P.fwd, P.speed * t); t1.x += (Math.random() - .5) * 26; t1.y += (Math.random() - .5) * 18;
    fire(bolts, f.p, t2.subVectors(t1, f.p).normalize().multiplyScalar(260), 4);
  }
}

/* ---------- Eingabe ---------- */
const keys = {}, touch = { x: 0, y: 0, id: null, sx: 0, sy: 0 }, btn = {};
const MAPKEY = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd', ShiftLeft: 'boost', ShiftRight: 'boost', ControlLeft: 'brake', KeyX: 'brake', Space: 'fire' };
addEventListener('keydown', e => {
  if (state !== 'fly') { if (state === 'pause' && (e.code === 'KeyP' || e.code === 'Escape')) resume(); return; }
  const k = MAPKEY[e.code]; if (k) { keys[k] = true; e.preventDefault(); }
  if (e.repeat) return;
  ({ KeyF: launch, Enter: launch, KeyQ: () => roll(1), KeyE: () => roll(-1), KeyC: swapCam, KeyP: pause, Escape: pause, KeyM: mute }[e.code] || (() => {}))();
  if (e.code === 'Enter') e.preventDefault();
});
addEventListener('keyup', e => { const k = MAPKEY[e.code]; if (k) keys[k] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; if (state === 'fly') pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'fly') pause(); });
addEventListener('contextmenu', e => e.preventDefault());
if (matchMedia('(pointer: coarse)').matches) body.classList.add('touch');
const gl = $('gl'), stick = $('stick');
gl.addEventListener('pointerdown', e => {
  if (e.pointerType === 'touch') body.classList.add('touch');
  if (state !== 'fly' || touch.id !== null) return;
  touch.id = e.pointerId; touch.sx = e.clientX; touch.sy = e.clientY; gl.setPointerCapture(e.pointerId);
  stick.style.cssText = `display:block;left:${e.clientX}px;top:${e.clientY}px`; stick.firstElementChild.style.transform = '';
});
gl.addEventListener('pointermove', e => {
  if (e.pointerId !== touch.id) return;
  let x = (e.clientX - touch.sx) / 55, y = (e.clientY - touch.sy) / 55; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
  touch.x = x; touch.y = -y; stick.firstElementChild.style.transform = `translate(${x * 48}px,${y * 48}px)`;
});
const stickUp = e => { if (e.pointerId === touch.id) { touch.id = null; touch.x = touch.y = 0; stick.style.display = 'none'; } };
gl.addEventListener('pointerup', stickUp); gl.addEventListener('pointercancel', stickUp);
document.querySelectorAll('#touch button').forEach(b => {
  const k = b.dataset.k, off = () => { btn[k] = false; b.classList.remove('on'); };
  b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); btn[k] = true; b.classList.add('on'); if (k === 'missile') launch(); if (k === 'roll') roll(touch.x + (opt.steer === 'neigen' ? Tilt.x : 0) > 0 ? -1 : 1); });
  b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off);
});

/* ---------- Lenken durch Neigen ---------- */
const Tilt = {
  x: 0, y: 0, roll: 0, pitch: 0, mid: null, seen: 0, on: false, perms: null, ok: true,
  listen() { if (!this.on) { this.on = true; addEventListener('deviceorientation', e => this.read(e)); } },
  /* Rechnet aus, wo "oben" im Bildschirm liegt. Klappt dadurch hochkant und quer gleich. */
  read(e) {
    if (e.beta === null || e.gamma === null) return;
    const R = Math.PI / 180, b = e.beta * R, g = e.gamma * R, a = ((screen.orientation && screen.orientation.angle) ?? window.orientation ?? 0) * R;
    const ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b), uz = Math.cos(b) * Math.cos(g);
    this.roll = Math.asin(clamp(ux * Math.cos(a) - uy * Math.sin(a), -1, 1)); this.pitch = Math.atan2(uz, ux * Math.sin(a) + uy * Math.cos(a)); this.seen = performance.now();
    if (!this.mid) { this.mid = [this.roll, this.pitch]; this.x = this.y = 0; }
    const dead = (v, max) => { const q = Math.abs(v), z = .04; return q < z ? 0 : Math.sign(v) * Math.min(1, (q - z) / (max - z)); }, d = this.pitch - this.mid[1];
    this.x = lerp(this.x, dead(this.mid[0] - this.roll, .45), .4); this.y = lerp(this.y, dead(-Math.atan2(Math.sin(d), Math.cos(d)), .36), .4);
  },
  centre() { this.mid = null; this.x = this.y = 0; },
  alive() { return performance.now() - this.seen < 1000; },
  /* Muss direkt aus einem Fingertipp kommen, sonst fragt das iPhone nicht nach Erlaubnis. */
  async enable() {
    try {
      if (this.perms && !this.ok) { await this.perms.request(['motion']); this.ok = await this.perms.state('motion') === 'granted'; }
      const D = window.DeviceOrientationEvent; if (!D) return false;
      if (D.requestPermission && await D.requestPermission() !== 'granted') return false;
      this.listen(); await new Promise(r => setTimeout(r, 1200)); return this.alive();
    } catch (e) { return false; }
  },
};
if (window.claude && window.claude.use) window.claude.use('permissions').then(async p => { if (p) { Tilt.ok = await p.state('motion') === 'granted'; Tilt.perms = p; } }).catch(() => {});
function steerNote(t) { $('steerMsg').textContent = t; $('steerMsg').hidden = !t; if (t) $('steerMsg').scrollIntoView({ block: 'center' }); }
async function chooseSteer(k) {
  if (k !== 'neigen') return steerNote('');
  steerNote('Bewegungssensor wird geprüft …');
  if (await Tilt.enable()) return steerNote(opt.steer === 'neigen' ? 'Neigen ist an. Schalte am besten die automatische Bildschirmdrehung aus.' : '');
  if (opt.steer !== 'neigen') return;
  opt.steer = 'finger'; store.set('opt', opt); buildMenu(); steerNote('Kein Zugriff auf den Bewegungssensor. In der Claude-App ist er gesperrt: Öffne das Spiel in Safari oder Chrome und erlaube die Bewegung.');
}
addEventListener('orientationchange', () => Tilt.centre());
const padWas = {};
function input() {
  const i = { x: (keys.r ? 1 : 0) - (keys.l ? 1 : 0) + touch.x, y: (keys.u ? 1 : 0) - (keys.d ? 1 : 0) + touch.y, boost: keys.boost || btn.boost, brake: keys.brake || btn.brake, fire: keys.fire || btn.fire };
  if (opt.steer === 'neigen' && touch.id === null && Tilt.alive()) { i.x += Tilt.x; i.y += Tilt.y; }
  const g = navigator.getGamepads && [...navigator.getGamepads()].find(q => q && q.connected);
  if (g) {
    const dz = v => Math.abs(v) < .14 ? 0 : v, on = n => g.buttons[n] && g.buttons[n].value > .4, hit = (n, f) => { const v = on(n); if (v && !padWas[n]) f(); padWas[n] = v; };
    i.x += dz(g.axes[0]); i.y -= dz(g.axes[1]); i.fire = i.fire || on(7) || on(0); i.boost = i.boost || on(1) || on(6); i.brake = i.brake || on(3);
    hit(2, launch); hit(4, () => roll(1)); hit(5, () => roll(-1)); hit(9, pause); hit(8, swapCam);
  }
  i.x = clamp(i.x, -1, 1); i.y = clamp(i.y, -1, 1); if (opt.inv) i.y = -i.y; return i;
}
function roll(d) { if (P.spin <= 0 && !P.dead) { P.spin = 1; P.spinDir = d; Snd.hiss(1200, .5, .3); } }
function swapCam() { cam3 = !cam3; }
function mute() { Snd.mute(!Snd.muted); body.classList.toggle('muted', Snd.muted); }

/* ---------- Kampf ---------- */
let lock = null;
function findLock() {
  let b = null, s = .86;
  for (const f of foes) if (f.on) { t1.subVectors(f.p, P.pos); const d = t1.length(), c = t1.dot(P.fwd) / d; if (d < 1500 && c > s) { s = c; b = f; } }
  if (b && b !== lock) Snd.lock(); lock = b;
}
function launch() {
  if (state !== 'fly' || P.dead) return;
  if (P.ammo < 1) return say('Raketen laden nach');
  P.ammo--; Snd.missile(); const m = new THREE.Mesh(missGeo, missMat); m.position.copy(P.pos).addScaledVector(up, -1.6); scene.add(m);
  missiles.push({ m, v: P.fwd.clone().multiplyScalar(P.speed + 60), sp: P.speed + 60, life: 5, to: lock });
}
function stepMissiles(dt) {
  for (let i = missiles.length - 1; i >= 0; i--) {
    const s = missiles[i], p = s.m.position; s.life -= dt; s.sp = Math.min(s.sp + 420 * dt, 720);
    if (s.to && s.to.on) { t1.subVectors(s.to.p, p); const t = t1.length() / s.sp; t1.addScaledVector(s.to.v, t).normalize(); s.v.normalize().lerp(t1, 1 - Math.exp(-7 * dt)); }
    s.v.setLength(s.sp); p.addScaledVector(s.v, dt); s.m.lookAt(t2.copy(p).add(s.v));
    for (let q = 0; q < 2; q++) fx.add(p.x - s.v.x * dt * q / 2, p.y - s.v.y * dt * q / 2, p.z - s.v.z * dt * q / 2, 0, 0, 0, .9, 1.4, 6, .9, .9, .92, .5, 0);
    fx.add(p.x, p.y, p.z, 0, 0, 0, .12, 5, 2, 1, .6, .2, 1, 1);
    const f = foes.find(q => q.on && q.p.distanceTo(p) < 22); if (f) killFoe(f);
    if (f || s.life < 0 || world.solid(p.x, p.y, p.z)) { if (!f) fx.boom(p.x, p.y, p.z, .7); scene.remove(s.m); missiles.splice(i, 1); }
  }
}

/* ---------- Punkte und Meldungen ---------- */
const mult = () => Math.min(10, 1 + Math.floor(G.combo / 3));
function addScore(n) { G.score += n; }
function say(t) { const m = $('msg'); m.textContent = t; m.classList.remove('on'); void m.offsetWidth; m.classList.add('on'); }
function hurt(n) { if (P.safe > 0 || P.spin > 0 || P.dead) return; P.hull -= n; cy.shake = 1; Snd.hit(); if (P.hull <= 0) crash('Abgeschossen'); }
function crash(why) {
  if (P.dead) return; P.dead = 1.7; jet.visible = false; fx.boom(P.pos.x, P.pos.y, P.pos.z, 1.7); Snd.boom(); cy.shake = CALM ? 0 : 2.2; G.combo = 0;
  if (opt.mode === 'mission') { G.time = Math.max(0, G.time - 6); say(why + ': 6 Sekunden Strafe'); } else say(why);
}
function respawn() {
  let z = Math.min(P.pos.z + 60, 120); const k = Math.round((-z - RING_START) / RING_GAP / BRIDGE_EVERY - BRIDGE_AT / BRIDGE_EVERY);
  if (Math.abs(bridgeZ(k) - z) < 160) z = bridgeZ(k) - 160;
  P.pos.set(riverX(z), 112, z); P.yaw = cy.yaw = riverYaw(z); P.pitch = P.roll = cy.pitch = 0; P.speed = CRUISE; P.hull = 100; P.dead = 0; P.safe = 2.5; P.spin = 0; P.fuel = Math.max(P.fuel, .5); P.mach = false;
  while (ringData(G.next).z > z - 60) G.next++;
  layRings(); trails.forEach(t => t.clear()); jet.visible = true;
}

/* ---------- Flug ---------- */
function fly(dt) {
  const i = input();
  if (P.dead) { P.dead -= dt; if (P.dead <= 0) respawn(); return; }
  P.safe = Math.max(0, P.safe - dt);
  const boost = i.boost && P.fuel > 0 && !(P.dry && P.fuel < .15); P.dry = !boost && i.boost;
  P.fuel = clamp(P.fuel + (boost ? -dt / 6 : dt / 9), 0, 1); P.boost = boost ? 1 : 0;
  const goal = boost ? FAST : i.brake ? SLOW : CRUISE;
  P.speed += clamp(goal - P.speed - P.pitch * 14, -95 * dt, (boost ? 80 : 50) * dt);
  P.roll += (-i.x * 1.2 - P.roll) * (1 - Math.exp(-6 * dt));
  P.yaw += P.roll * (i.brake ? 1.15 : .82) * dt;
  P.vp = lerp(P.vp || 0, i.y * (i.brake ? 1.3 : 1.05), 1 - Math.exp(-7 * dt));
  P.pitch = clamp(P.pitch + P.vp * dt, -1.15, 1.15); if (Math.abs(i.y) < .08) P.pitch *= Math.exp(-1.3 * dt);
  if (P.pos.y > CEIL - 150) P.pitch = Math.min(P.pitch, (CEIL - P.pos.y) / 300);
  dirOf(P.yaw, P.pitch, P.fwd); const old = t3.copy(P.pos); P.pos.addScaledVector(P.fwd, P.speed * dt);
  if (P.spin > 0) { P.spin -= dt / .75; const s = Math.sin(clamp(P.spin, 0, 1) * Math.PI) * 62 * dt * P.spinDir; P.pos.x -= Math.cos(P.yaw) * s; P.pos.z += Math.sin(P.yaw) * s; }

  // Schallmauer
  if (P.speed > MACH1 && !P.mach) { P.mach = true; Snd.sonic(); cone.material.uniforms.a.value = 1; cy.shake = Math.max(cy.shake, 1.1); say('Schallmauer durchbrochen'); addScore(50); }
  if (P.speed < MACH1 - 40) P.mach = false;

  // Kollision
  const g = Math.max(0, world.ground(P.pos.x, P.pos.z)); P.agl = P.pos.y - g;
  if (P.safe > 0) { if (P.agl < 25) P.pos.y = g + 25; }
  else if (P.agl < 2.2) crash(g > 0 ? 'Bodenkontakt' : 'Ins Wasser gestürzt');
  else if (world.inBox(P.pos.x, P.pos.y, P.pos.z, 1.6) || world.inBox((P.pos.x + old.x) / 2, (P.pos.y + old.y) / 2, (P.pos.z + old.z) / 2, 1.6)) crash('Kollision');
  if (P.dead) return;

  // Tiefflug-Bonus
  const rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw), close = P.agl < 20 || [-24, 24].some(s => world.solid(P.pos.x + rx * s, P.pos.y, P.pos.z + rz * s));
  if (close && !P.safe) { G.near += dt * 40 * (P.speed / CRUISE); G.nearT = .7; if (world.ground(P.pos.x, P.pos.z) < 1 && P.agl < 16) for (const s of [-3, 3]) fx.add(P.pos.x + rx * s, 1, P.pos.z + rz * s, (Math.random() - .5) * 8 + rx * s * 3, 14 + Math.random() * 10, (Math.random() - .5) * 8, .8, 2, 9, .9, .96, 1, .5, 0); }
  else if (G.near > 0 && (G.nearT -= dt) < 0) { const n = Math.round(G.near / 5) * 5; if (n >= 20) { addScore(n); if (opt.mode === 'mission') say('Tiefflug +' + n); } G.near = 0; }

  // Waffen
  P.gun -= dt; findLock();
  if (i.fire && P.gun <= 0) {
    P.gun = .075; Snd.gun(); t1.copy(P.fwd);
    if (lock) { const d = lock.p.distanceTo(P.pos); t2.copy(lock.v).multiplyScalar(d / (950 + P.speed)).add(lock.p).sub(P.pos).normalize(); if (t2.dot(P.fwd) > .985) t1.copy(t2); }
    P.side = -(P.side || 1); t2.copy(P.pos); t2.x += rx * P.side * 1.6; t2.z += rz * P.side * 1.6; fire(shots, t2, t1.multiplyScalar(950 + P.speed), 1.2);
  }
  if (P.ammo < 4 && (P.reload += dt) > 7) { P.ammo++; P.reload = 0; }

  // Ringe
  const r = rings[0].userData, yaw = riverYaw(r.z), nx = -Math.sin(yaw), nz = -Math.cos(yaw), a = (P.pos.x - r.x) * nx + (P.pos.z - r.z) * nz, b = (old.x - r.x) * nx + (old.z - r.z) * nz;
  if (a >= 0) {
    const t = b < 0 ? -b / (a - b) : 1, d = Math.hypot(lerp(old.x, P.pos.x, t) - r.x, lerp(old.y, P.pos.y, t) - r.y, lerp(old.z, P.pos.z, t) - r.z);
    if (d < r.r + 3) {
      G.combo++; G.rings++; G.maxCombo = Math.max(G.maxCombo, G.combo); const n = 100 * mult(); addScore(n); Snd.ring(G.combo); G.bump = 1; P.fuel = Math.min(1, P.fuel + .25);
      if (opt.mode === 'mission') { G.time = Math.min(60, G.time + Math.max(1.8, 4 - G.rings * .04)); say('+' + n); }
      for (let q = 0; q < 30; q++) { const w = q / 30 * 6.283; fx.add(r.x + Math.cos(w) * r.r * -nz, r.y + Math.sin(w) * r.r, r.z + Math.cos(w) * r.r * nx, P.fwd.x * 90, Math.sin(w) * 25, P.fwd.z * 90, .7, 5, 1, 1, .5, .15, 1, 1); }
    } else { if (G.combo > 2) say('Serie verloren'); G.combo = 0; }
    G.next++; layRings();
  }
  G.top = Math.max(G.top, P.speed);

  if (opt.mode === 'mission') {
    if ((G.spawn -= dt) < 0) { spawnFoe(); G.spawn = Math.max(4, 11 - G.rings * .12); }
    const s = Math.ceil(G.time); G.time -= dt; if (G.time < 6 && Math.ceil(G.time) !== s) Snd.tick(); if (G.time <= 0) finish();
  }
}
function pose(dt) {
  jet.position.copy(P.pos); const s = P.spin > 0 ? (1 - P.spin) ** .9 * Math.PI * 2 * P.spinDir : 0;
  jet.rotation.set(P.pitch + (P.vp || 0) * .12, P.yaw + P.roll * .08, P.roll + s);
  jet.userData.power(lerp(.25, 1, P.boost || 0)); const c = cone.material.uniforms.a; c.value = Math.max(0, c.value - dt * .9); cone.visible = c.value > 0;
  jet.updateMatrixWorld();
  const a = P.dead ? 0 : clamp(Math.abs(P.roll) * .45 + Math.abs(P.vp || 0) * .3 + (P.boost || 0) * .35 - .15, 0, .6);
  t2.set(0, 1, 0).applyQuaternion(jet.quaternion);
  [6.4, -6.4].forEach((x, k) => trails[k].push(t1.set(x, -.06, 4.6).applyMatrix4(jet.matrixWorld), t2, a));
  const g = Math.max(.3, world.ground(P.pos.x, P.pos.z)) + .5, h = P.pos.y - g; shadow.visible = jet.visible && h > 0 && h < 260 && !world.inBox(P.pos.x, g + 6, P.pos.z);
  shadow.position.set(P.pos.x, g, P.pos.z); shadow.scale.setScalar(17 + h * .12); shadow.material.opacity = .75 * (1 - h / 260);
}

/* ---------- Kamera ---------- */
function chase(dt) {
  const k = 1 - Math.exp(-5.5 * dt), por = clamp(1.15 - W / H, 0, .6);
  cy.yaw += (P.yaw - cy.yaw) * k; cy.pitch += (P.pitch - cy.pitch) * k; cy.roll += (P.roll * (cam3 ? .32 : .95) - cy.roll) * k;
  const f = clamp((P.speed - SLOW) / (FAST - SLOW), 0, 1); cy.fov = lerp(cy.fov, 60 + f * 22 + por * 18, 1 - Math.exp(-3 * dt)); cy.dist = lerp(cy.dist, 21 + f * 5 + por * 9, 1 - Math.exp(-3 * dt));
  jet.visible = !P.dead && cam3 && !(P.safe > 0 && P.safe * 8 % 1 < .3);
  if (cam3) {
    dirOf(cy.yaw, cy.pitch * .85, t1); camera.position.copy(P.pos).addScaledVector(t1, -cy.dist); camera.position.y += 6;
    camera.position.y = Math.max(camera.position.y, Math.max(0, world.ground(camera.position.x, camera.position.z)) + 2.5);
    camera.up.copy(up); camera.lookAt(t2.copy(P.pos).addScaledVector(t1, 45).addScaledVector(up, 4.5));
  } else { camera.position.copy(P.pos).addScaledVector(P.fwd, 4); camera.position.y += 1; camera.up.copy(up); camera.lookAt(t2.copy(camera.position).add(P.fwd)); }
  camera.rotateZ(cy.roll);
  cy.shake = Math.max(0, cy.shake - dt * 1.8); const s = CALM ? 0 : cy.shake * cy.shake * .5 + f * f * .035 + (G.near > 0 ? .03 : 0);
  if (s) { camera.position.x += (Math.random() - .5) * s; camera.position.y += (Math.random() - .5) * s; camera.rotateZ((Math.random() - .5) * s * .02); }
  camera.fov = cy.fov; camera.clearViewOffset(); camera.updateProjectionMatrix();
}
function attract(dt) {                         // Vorflug hinter dem Menü
  tMenu += dt; P.speed = 150; P.pos.z -= P.speed * dt; const z = P.pos.z; P.pos.x = riverX(z); P.pos.y = 104 + Math.sin(tMenu * .4) * 7;
  P.yaw = riverYaw(z); P.roll = clamp((riverYaw(z - 60) - P.yaw) * 3.2, -1, 1); P.pitch = Math.cos(tMenu * .4) * .02; P.vp = 0; P.boost = .5; dirOf(P.yaw, 0, P.fwd); jet.visible = true;
  const wide = W > 700 || W > H, a = P.yaw + Math.PI + .3 + Math.sin(tMenu * .13) * .35, d = wide ? 23 : 27;
  camera.position.set(P.pos.x + Math.sin(a + Math.PI) * d, P.pos.y + 6 + Math.sin(tMenu * .19) * 2, P.pos.z + Math.cos(a + Math.PI) * d); camera.up.copy(up); camera.lookAt(P.pos);
  camera.fov = 58; if (wide) camera.setViewOffset(W, H, -Math.min(430, W) * .5, 0, W, H); else camera.setViewOffset(W, H, 0, H * .33, W, H);
  camera.updateProjectionMatrix();
}

/* ---------- Anzeige auf der Leinwand ---------- */
function toScreen(v, o) { o.copy(v).applyMatrix4(camera.matrixWorldInverse); const front = o.z < 0; o.applyMatrix4(camera.projectionMatrix); o.x = (o.x + 1) * W / 2; o.y = (1 - o.y) * H / 2; if (!front) { o.x = W - o.x; o.y = H - o.y; } o.front = front; return o; }
const sp = new V3(), HOT = '#ff7a3a';
function drawHud() {
  hud.clearRect(0, 0, W, H); if (state !== 'fly' || P.dead) return;
  const c = hud, font = n => c.font = `700 ${n}px "Saira Condensed","Arial Narrow",sans-serif`; c.lineWidth = 2; c.strokeStyle = c.fillStyle = '#fff'; c.shadowColor = '#000a'; c.shadowBlur = 5; c.textBaseline = 'middle';
  toScreen(t1.copy(P.pos).addScaledVector(P.fwd, 700), sp); const x = sp.x, y = sp.y;
  c.beginPath(); c.arc(x, y, 13, 0, 7); c.moveTo(x - 26, y); c.lineTo(x - 13, y); c.moveTo(x + 13, y); c.lineTo(x + 26, y); c.moveTo(x, y - 13); c.lineTo(x, y - 21); c.stroke(); c.fillRect(x - 1.5, y - 1.5, 3, 3);
  // künstlicher Horizont
  const gap = Math.min(W * (body.classList.contains('touch') && W > H ? .2 : .3), 215); c.save(); c.translate(W / 2, H * .5); c.rotate(cam3 ? P.roll : cy.roll); c.globalAlpha = .75;
  c.beginPath(); for (const s of [-1, 1]) { c.moveTo(s * gap * .55, P.pitch * 160); c.lineTo(s * gap * .82, P.pitch * 160); c.lineTo(s * gap * .82, P.pitch * 160 + 7); } c.stroke(); c.restore();
  // Tempo und Höhe
  const my = H * .5; c.textAlign = 'right'; font(32); c.fillStyle = P.mach ? '#ffd23f' : '#fff'; c.fillText(Math.round(P.speed * 3.6), W / 2 - gap, my); font(15); c.fillText(P.mach ? 'Mach ' + (P.speed / MACH1).toFixed(2).replace('.', ',') : 'km/h', W / 2 - gap, my + 23);
  c.textAlign = 'left'; font(32); c.fillStyle = P.agl < 25 ? HOT : '#fff'; c.fillText(Math.max(0, Math.round(P.agl)), W / 2 + gap, my); font(15); c.fillText('m Höhe', W / 2 + gap, my + 23); c.fillStyle = '#fff';
  // Ziel markieren
  for (const f of foes) if (f.on) { toScreen(f.p, sp); if (!sp.front) continue; const s = clamp(9000 / f.p.distanceTo(P.pos), 13, 44), on = f === lock; c.strokeStyle = HOT; c.lineWidth = on ? 3 : 1.5; c.beginPath(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { c.moveTo(sp.x + a * s, sp.y + b * s * .5); c.lineTo(sp.x + a * s, sp.y + b * s); c.lineTo(sp.x + a * s * .5, sp.y + b * s); } c.stroke(); if (on) { font(15); c.fillStyle = HOT; c.textAlign = 'center'; c.fillText('Ziel erfasst', sp.x, sp.y - s - 11); } }
  // Weg zum nächsten Ring
  const r = rings[0], d = r.position.distanceTo(P.pos); toScreen(r.position, sp); c.fillStyle = HOT; c.textAlign = 'center'; font(17);
  if (sp.front && sp.x > 30 && sp.x < W - 30 && sp.y > 60 && sp.y < H - 30) { const q = r.scale.x / d / Math.tan(camera.fov * Math.PI / 360) * H / 2; if (d > 90) c.fillText(Math.round(d / 10) * 10 + ' m', sp.x, sp.y - q - 14); }
  else { const a = Math.atan2(sp.y - H / 2, sp.x - W / 2), R = Math.min(W, H) * .3; c.save(); c.translate(W / 2 + Math.cos(a) * R, H / 2 + Math.sin(a) * R); c.rotate(a); c.beginPath(); c.moveTo(18, 0); c.lineTo(-10, -13); c.lineTo(-4, 0); c.lineTo(-10, 13); c.fill(); c.restore(); }
  c.shadowBlur = 0;
}
const seen = {};
const put = (k, v, f) => { if (seen[k] !== v) { seen[k] = v; f(v); } };
function drawDom() {
  put('s', G.score, v => $('score').textContent = v.toLocaleString('de-DE'));
  put('c', mult(), v => $('combo').textContent = v > 1 ? 'Serie ×' + v : '');
  put('t', opt.mode === 'mission' ? Math.max(0, G.time).toFixed(1).replace('.', ',') : '', v => $('time').textContent = v);
  put('tl', opt.mode === 'mission' && G.time < 8, v => $('time').classList.toggle('low', v));
  put('h', Math.max(0, P.hull), v => { $('hull').style.transform = `scaleX(${v / 100})`; $('hull').classList.toggle('low', v < 40); });
  put('f', Math.round(P.fuel * 100), v => $('fuel').style.transform = `scaleX(${v / 100})`);
  put('a', P.ammo, v => $('ammo').innerHTML = [0, 1, 2, 3].map(i => `<s class="${i < v ? '' : 'off'}"></s>`).join(''));
}

/* ---------- Ablauf ---------- */
function clearFight() { foes.forEach(f => { f.on = false; f.m.visible = false; }); missiles.splice(0).forEach(m => scene.remove(m.m)); for (const s of [shots, bolts]) s.l.forEach(b => b.life = 0); }
function loadMap(id) { world.setMap(id); P.pos.set(riverX(0), 104, 0); world.update(P.pos.x, P.pos.z, 24); trails.forEach(t => t.clear()); }
function mode(s) { state = s; body.classList.toggle('menu', s === 'menu'); body.classList.toggle('fly', s === 'fly'); body.classList.toggle('ended', s === 'end' || s === 'pause'); $('panel').hidden = s !== 'end' && s !== 'pause'; rings.forEach(r => r.visible = s !== 'menu'); }
function start() {
  if (opt.steer === 'neigen') { Tilt.centre(); if (!Tilt.alive()) Tilt.enable().then(ok => { if (!ok && state === 'fly') say('Neigen geht hier nicht, lenke mit dem Finger'); }); }
  Snd.init(); clearFight(); Object.assign(G, { time: 35, score: 0, combo: 0, rings: 0, kills: 0, near: 0, next: 0, top: 0, spawn: 7, maxCombo: 0 });
  Object.assign(P, { fuel: 1, ammo: 4, reload: 0, dead: 0, vp: 0, boost: 0 }); P.pos.set(riverX(0), 112, 0); respawn(); G.next = 0; layRings();
  world.update(P.pos.x, P.pos.z, 200); cy.shake = 0; touch.x = touch.y = 0; for (const k in keys) keys[k] = false; for (const k in btn) btn[k] = false;
  mode('fly'); document.activeElement && document.activeElement.blur(); say(opt.mode === 'mission' ? 'Durch die Ringe!' : 'Freier Flug');
}
function panel(title, html, go, f) { $('pTitle').textContent = title; $('pStats').innerHTML = html; $('pGo').textContent = go; $('pGo').onclick = f; if (state === 'pause') $('pGo').focus({ preventScroll: true }); }
function pause() { if (state !== 'fly') return; mode('pause'); Snd.engine(0, 0, false); panel('Pause', '', 'Weiterfliegen', resume); }
function resume() { Tilt.centre(); Snd.init(); mode('fly'); document.activeElement && document.activeElement.blur(); }
function finish() {
  mode('end'); Snd.engine(0, 0, false); const old = best[opt.map] || 0, rec = G.score > old; if (rec) { best[opt.map] = G.score; store.set('best', best); }
  Snd.tone(520, 520, .2, .2); Snd.tone(390, 390, .5, .2, 'sine', .2);
  panel(rec ? 'Neuer Rekord' : 'Zeit abgelaufen', `<b>${G.score.toLocaleString('de-DE')}</b><p>${G.rings} Ringe, ${G.kills} Abschüsse, Spitze ${Math.round(G.top * 3.6).toLocaleString('de-DE')} km/h${rec ? '' : '<br>Rekord: ' + old.toLocaleString('de-DE')}</p>`, 'Nochmal fliegen', start);
}
function toMenu() { clearFight(); mode('menu'); buildMenu(); P.dead = 0; P.spin = 0; P.pos.y = 104; P.pos.x = riverX(P.pos.z); trails.forEach(t => t.clear()); }

/* ---------- Menü ---------- */
const THUMB = {
  gebirge: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 104" preserveAspectRatio="xMidYMid slice"><path fill="#5fa3cf" d="M0 0h180v104H0z"/><path fill="#cfe2ea" d="M0 62h180v42H0z"/><circle cx="60" cy="26" r="11" fill="#fff0c4"/><path fill="#7c93a3" d="M0 66 34 30l22 24 30-34 34 40 26-24 34 34v34H0z"/><path fill="#fff" d="m34 30-13 14 9-2 5 5 6-6 5 3zM86 20 70 38l10-2 6 7 7-7 9 3z"/><path fill="#39493c" d="M0 104V56l26 14 22 34zM180 104V48l-30 20-26 36z"/><path fill="#2b8aa3" d="M48 104 84 72l40 32z"/></svg>',
  stadt: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 104" preserveAspectRatio="xMidYMid slice"><path fill="#15344a" d="M0 0h180v104H0z"/><path fill="#a2553c" d="M0 44h180v60H0z"/><path fill="#e58a4e" d="M0 62h180v42H0z"/><path fill="#1b3140" d="M0 40h20v64H0zM24 24h18v80H24zM46 50h16v54H46zM118 34h18v70h-18zM140 14h20v90h-20zM164 46h16v58h-16zM149 2h2v14h-2z"/><path stroke="#ffc36b" stroke-width="2" stroke-dasharray="3 5" d="M29 30v66M36 34v60M5 46v50M13 50v46M146 20v76M153 24v72M123 40v56M130 44v50M170 52v44M52 56v40"/><path fill="#16384a" d="M62 104 84 68h12l22 36z"/></svg>',
};
function buildMenu() {
  const group = (id, key, items, html, cb) => {
    const el = $(id); el.querySelectorAll('button').forEach(b => b.remove());
    for (const [k, v] of items) {
      const b = document.createElement('button'); b.type = 'button'; b.innerHTML = html(k, v); b.setAttribute('aria-pressed', opt[key] === k); if (id === 'maps') b.style.backgroundImage = `linear-gradient(#0000 30%,#0b2433d9),url("data:image/svg+xml,${encodeURIComponent(THUMB[k])}")`;
      b.onclick = () => { if (opt[key] === k) return; opt[key] = k; store.set('opt', opt); el.querySelectorAll('button').forEach(q => q.setAttribute('aria-pressed', q === b)); cb && cb(k); }; el.append(b);
    }
  };
  group('maps', 'map', Object.entries(MAPS), (k, v) => `${v.name}<small>${best[k] ? 'Rekord ' + (+best[k]).toLocaleString('de-DE') : 'Noch kein Rekord'}</small>`, loadMap);
  group('modes', 'mode', [['mission', ['Mission', 'Ringe und Drohnen auf Zeit']], ['frei', ['Freiflug', 'Ohne Zeit, ohne Gegner']]], (k, v) => `${v[0]}<small>${v[1]}</small>`);
  group('steer', 'steer', [['finger', ['Finger', 'Auf dem Bildschirm ziehen']], ['neigen', ['Neigen', 'Handy bewegen']]], (k, v) => `${v[0]}<small>${v[1]}</small>`, chooseSteer);
  group('paints', 'paint', Object.entries(PAINTS), (k, v) => `<i style="background:linear-gradient(135deg,#${v.body.toString(16).padStart(6, 0)} 50%,#${v.accent.toString(16).padStart(6, 0)} 50%)"></i>${v.name}`, k => jet.userData.paint(PAINTS[k]));
}
$('start').onclick = start; $('pMenu').onclick = toMenu; $('bPause').onclick = pause; $('bCam').onclick = e => { swapCam(); e.currentTarget.blur(); }; $('bMute').onclick = e => { Snd.init(); mute(); e.currentTarget.blur(); };
$('inv').checked = opt.inv; $('inv').onchange = e => { opt.inv = e.target.checked; store.set('opt', opt); };

/* ---------- Hauptschleife ---------- */
let slow = 0, frames = 0;
function step(dt) {
  if (state === 'menu') attract(dt); else if (state === 'fly') fly(dt);
  if (state !== 'pause') {
    U.uTime.value += dt; pose(dt);
    if (state === 'fly') {
      foes.forEach(f => f.on && stepFoe(f, dt)); stepMissiles(dt);
      stepBolts(shots, dt, b => { const f = foes.find(q => q.on && q.p.distanceToSquared(b.p) < 260); if (f) { fx.add(b.p.x, b.p.y, b.p.z, 0, 0, 0, .15, 7, 3, 1, .8, .4, 1, 1); if (--f.hp <= 0) killFoe(f); return true; } if (world.solid(b.p.x, b.p.y, b.p.z)) { fx.add(b.p.x, b.p.y, b.p.z, 0, 8, 0, .4, 3, 9, .6, .55, .5, .6, 0); return true; } }, 1);
      stepBolts(bolts, dt, b => { if (b.p.distanceToSquared(P.pos) < 64) { hurt(14); return true; } }, 1.7);
      rings[0].scale.setScalar(rings[0].userData.r * (1 + Math.sin(U.uTime.value * 6) * .025));
    }
    fx.update(dt);
    if (state !== 'end') world.update(P.pos.x + P.fwd.x * 700, P.pos.z + P.fwd.z * 700, 2);
  }
  if (state === 'fly') chase(dt);
}
function draw() {
  world.sky.position.set(0, 0, 0); camera.updateMatrixWorld();
  const k = clamp((P.speed - 130) / 240, 0, 1) * .05; dustMesh.visible = state !== 'menu' && !P.dead; dustMesh.material.opacity = .06 + k * 5;
  if (dustMesh.visible) for (let i = 0; i < DUST; i++) for (let a = 0; a < 3; a++) { const c = camera.position.getComponent(a), v = ((dust[i][a] - c) % 200 + 200) % 200 - 100 + c; dustPos[i * 6 + a] = v; dustPos[i * 6 + 3 + a] = v + P.fwd.getComponent(a) * P.speed * k; }
  dustGeo.attributes.position.needsUpdate = true;
  fx.mat.uniforms.h.value = H * ratio / 2 / Math.tan(camera.fov * Math.PI / 360);
  renderer.render(scene, camera); drawHud(); if (state === 'fly') { drawDom(); Snd.engine(P.dead ? 0 : P.speed, P.boost || 0, !P.dead); }
}
function loop(t) {
  requestAnimationFrame(loop); const raw = (t - lastT) / 1000; lastT = t; const dt = clamp(raw, .001, .05);
  if (raw < .2) { slow += raw; if (++frames === 90) { const a = slow / 90; if (a > .024) { if (ratio > .75) { ratio = Math.max(.75, ratio * .82); resize(); } else if (world.radius > 4) { world.radius = 4; U.uFog.value = .0006; } } slow = frames = 0; } }
  step(dt); draw();
}
buildMenu(); mode('menu'); layRings(); loadMap(opt.map); world.update(P.pos.x, P.pos.z, 200);
window.__jet = { P, G, step, draw, start, opt, loadMap, foes, world, spawnFoe, ringData, rings, keys, touch, Tilt, launch, renderer, get state() { return state; } };
requestAnimationFrame(loop);
}
