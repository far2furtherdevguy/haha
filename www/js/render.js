import * as THREE from "three";
import { carMesh, wheelMesh, WHEEL_X, FRONT_Y, REAR_Y, WHEEL_R, Mesh, MATTE, EMIT } from "./geo.js";
import { THEMES, buildSky } from "./scenery.js";
import { clamp } from "./util.js";

const VERT = `
attribute vec4 mcol;
varying vec4 vcol; varying vec3 vnrm; varying vec3 vpos; varying vec3 opos;
void main() {
  opos = position;
  vec4 vp = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * vp;
  vpos = vp.xyz; vnrm = normalMatrix * normal; vcol = mcol;
}`;
// vertex alpha encodes material: 1 matte, .8 gloss paint, .7 glass, .4 emissive
const FRAG = `
uniform vec3 sunView, sunCol, ambCol, gndCol, fogCol, upView;
uniform vec2 fogRange;
uniform float opacity, skyMode, headAmt, cloudAmt;
uniform vec3 headPos, headDir;
varying vec4 vcol; varying vec3 vnrm; varying vec3 vpos; varying vec3 opos;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(i, 289.0), b = mod(i + 1.0, 289.0);     // wrap both corners, or a seam shows at zero
  return mix(mix(hash(a), hash(vec2(b.x, a.y)), f.x), mix(hash(vec2(a.x, b.y)), hash(b), f.x), f.y);
}
void main() {
  float m = vcol.a; vec3 base = vcol.rgb, col;
  vec3 N = normalize(vnrm), V = normalize(-vpos);
  if (skyMode > 0.5) {
    float s = max(dot(-V, sunView), 0.0);
    col = base + sunCol * (pow(s, 12.0) * 0.18 + pow(s, 200.0) * 0.55);
    vec3 d = normalize(opos);
    if (cloudAmt > 0.0 && d.z > 0.03) {
      vec2 p = d.xy / (d.z + 0.18) * 2.2;
      float c = noise(p) * 0.6 + noise(p * 2.7) * 0.28 + noise(p * 6.3) * 0.12;
      c = smoothstep(0.52, 0.8, c) * smoothstep(0.03, 0.2, d.z) * cloudAmt;
      col = mix(col, fogCol * 0.4 + sunCol * 0.62, c);
    }
    gl_FragColor = vec4(col, 1.0); return;
  }
  // grain so tarmac, grass and gravel are not flat colour; fades out before it can shimmer
  if (m > 0.95) {
    float near = 1.0 - smoothstep(25.0, 110.0, length(vpos));
    base *= 1.0 + (noise(opos.xy * 7.0) - 0.5) * 0.34 * near + (noise(opos.xy * 0.35) - 0.5) * 0.22;
  }
  if (m < 0.55) col = base * 1.15;
  else {
    float ndl = max(dot(N, sunView), 0.0), hemi = clamp(dot(N, upView) * 0.5 + 0.5, 0.0, 1.0);
    col = base * (mix(gndCol, ambCol, hemi) + sunCol * ndl);
    if (m < 0.9) {
      float sp = pow(max(dot(N, normalize(sunView + V)), 0.0), 48.0);
      float fr = pow(1.0 - max(dot(N, V), 0.0), 3.0);
      float rh = clamp(dot(reflect(-V, N), upView) * 0.5 + 0.5, 0.0, 1.0);
      col += sunCol * sp * (m < 0.75 ? 1.2 : 0.7);
      col += mix(gndCol * 1.5, ambCol * 1.6, rh) * fr * (m < 0.75 ? 0.55 : 0.28);
    }
  }
  if (headAmt > 0.0 && m > 0.55) {
    vec3 L = vpos - headPos; float dist = length(L), cone = smoothstep(0.82, 0.97, dot(L / max(dist, 0.01), headDir));
    col += base * vec3(1.0, 0.94, 0.78) * cone * headAmt * 2.6 * (1.0 - smoothstep(12.0, 55.0, dist));
  }
  col = col * col * (3.0 - 2.0 * col) * 0.22 + col * 0.78;     // gentle contrast
  float f = clamp((length(vpos) - fogRange.x) / (fogRange.y - fogRange.x), 0.0, 1.0);
  gl_FragColor = vec4(mix(col, fogCol, f * (m < 0.55 ? 0.6 : 1.0)), opacity);
}`;

export class View {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.4, 4500);
    this.camera.up.set(0, 0, 1);
    const v3 = () => ({ value: new THREE.Vector3() });
    this.uniforms = { sunView: v3(), sunCol: v3(), ambCol: v3(), gndCol: v3(), fogCol: v3(), upView: v3(),
      fogRange: { value: new THREE.Vector2(1, 2) },
      headPos: v3(), headDir: v3(), headAmt: { value: 0 }, cloudAmt: { value: 0 } };
    this.mat = this.material(1, 0);
    this.ghostMat = this.material(0.35, 0);
    this.ghostMat.transparent = true; this.ghostMat.depthWrite = false;
    this.skyMat = this.material(1, 1);
    this.skyMat.depthTest = false; this.skyMat.depthWrite = false;
    this.shadowMat = this.material(0.42, 0);
    this.shadowMat.transparent = true; this.shadowMat.depthWrite = false;
    this.skidMat = this.material(0.5, 0);
    this.skidMat.transparent = true; this.skidMat.depthWrite = false;
    this.head = null;
    this.sun = new THREE.Vector3();
    this.sky = null;
  }
  material(opacity, sky) {
    return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { ...this.uniforms, opacity: { value: opacity }, skyMode: { value: sky } } });
  }
  mesh(mb, mat = this.mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(mb.P, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(mb.N, 3));
    g.setAttribute("mcol", new THREE.Float32BufferAttribute(mb.C, 4));
    g.setIndex(mb.T);
    g.computeBoundingSphere();
    return new THREE.Mesh(g, mat);
  }
  dispose(obj) {
    obj.removeFromParent();
    obj.traverse((o) => o.geometry?.dispose());
  }
  setTheme(name) {
    const th = THEMES[name], u = this.uniforms;
    this.renderer.setClearColor(new THREE.Color().setRGB(...th.fog, THREE.SRGBColorSpace));
    for (const [k, from] of [["sunCol", "sunCol"], ["ambCol", "amb"], ["gndCol", "gnd"]]) u[k].value.set(...th[from]);
    u.fogCol.value.set(...th.fog);
    u.fogRange.value.set(...th.fogRange);
    this.sun.set(...th.sun).normalize();
    this.uniforms.cloudAmt.value = th.night ? 0 : name === "day" ? 0.9 : 0.7;
    if (this.sky) this.dispose(this.sky);
    this.sky = this.mesh(buildSky(name), this.skyMat);
    this.sky.renderOrder = -1;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
  }
  headlights(on, car) {
    this.uniforms.headAmt.value = on;
    this.head = on ? { x: car.x, y: car.y, z: car.z, th: car.th } : null;
  }
  resize(quality) {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, [1, 1.5, 2][quality]));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
  // vertical fov that keeps at least `deg` across the narrower screen side
  setMinFov(deg) {
    const a = this.camera.aspect;
    this.camera.fov = a >= 1 ? deg : 2 * Math.atan(Math.tan(deg * Math.PI / 360) / a) * 180 / Math.PI;
    this.camera.updateProjectionMatrix();
  }
  render() {
    this.sky.position.copy(this.camera.position);
    this.camera.updateMatrixWorld();
    this.uniforms.sunView.value.copy(this.sun).transformDirection(this.camera.matrixWorldInverse);
    this.uniforms.upView.value.set(0, 0, 1).transformDirection(this.camera.matrixWorldInverse);
    const h = this.head;
    if (h) {
      const fx = Math.cos(h.th), fy = Math.sin(h.th), x = h.x + fx * 1.4, y = h.y + fy * 1.4, z = h.z + 1.5;
      this.uniforms.headPos.value.set(x, y, z).applyMatrix4(this.camera.matrixWorldInverse);
      this.uniforms.headDir.value.set(fx, fy, -0.14).transformDirection(this.camera.matrixWorldInverse);
    }
    this.renderer.render(this.scene, this.camera);
  }
}

export class CarVisual {
  constructor(view, parent, body, color, mat) {
    this.view = view;
    this.root = new THREE.Group();
    this.root.rotation.order = "ZXY";
    this.root.add(view.mesh(carMesh(body, color), mat));
    const wm = wheelMesh(body === 6 ? 0.36 : 0.26);
    this.wheels = [[-1, FRONT_Y], [1, FRONT_Y], [-1, REAR_Y], [1, REAR_Y]].map(([sx, y]) => {
      const pivot = new THREE.Group(), w = view.mesh(wm, mat);
      pivot.position.set(sx * WHEEL_X * (body === 6 ? 1.1 : 1), y, WHEEL_R);
      pivot.add(w);
      this.root.add(pivot);
      return { pivot, w, front: y > 0 };
    });
    parent.add(this.root);
    const blob = new Mesh(), ring = Array.from({ length: 10 }, (_, i) => [Math.cos(i * Math.PI / 5) * 1.25, Math.sin(i * Math.PI / 5) * 2.5, 0]);
    blob.poly(ring, [0, 0, 0], [0, 0, 1]);
    this.shadow = view.mesh(blob, view.shadowMat);
    this.shadow.rotation.order = "ZXY";
    parent.add(this.shadow);
    const fire = new Mesh();
    for (const x of [-0.45, 0.45]) {
      fire.box(x, -2.4, 0.5, 0.15, 0.4, 0.13, [0.25, 0.65, 1], EMIT);
      fire.box(x, -2.72, 0.5, 0.08, 0.3, 0.07, [1, 0.6, 0.15], EMIT);
    }
    this.flame = view.mesh(fire, mat);
    this.flame.visible = false;
    this.root.add(this.flame);
  }
  shade(ground, x = 0, y = 0, th = Math.PI / 2, slope = 0) {
    this.shadow.position.set(x, y, ground + 0.04);
    this.shadow.rotation.set(Math.atan(slope), 0, th - Math.PI / 2);
  }
  update(car, slope, ground = car.z) {
    this.pose(car.x, car.y, car.z, car.th, slope);
    this.shade(ground, car.x, car.y, car.th, car.air ? 0 : slope);
    this.flame.visible = (car.nitroOn && car.nitro > 0) || car.padT > 0;
    for (const { pivot, w, front } of this.wheels) {
      pivot.rotation.z = front ? clamp(car.steer, -0.6, 0.6) : 0;
      w.rotation.x = -car.wheelRot;
    }
  }
  pose(x, y, z, th, slope = 0) {
    this.root.position.set(x, y, z);
    this.root.rotation.set(Math.atan(slope), 0, th - Math.PI / 2);
  }
  destroy() { this.view.dispose(this.root); this.view.dispose(this.shadow); }
}

// tyre marks: a fixed ring of quads, oldest overwritten first
export class Skids {
  constructor(view, parent, count) {
    const mb = new Mesh();
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 4; k++) mb.vert([0, 0, -1000], [0, 0, 1], [0.01, 0.01, 0.012], MATTE);
      const a = i * 4;
      mb.T.push(a, a + 1, a + 2, a, a + 2, a + 3);
    }
    this.count = count; this.next = 0; this.last = new Map();
    this.mesh = view.mesh(mb, view.skidMat);
    this.mesh.frustumCulled = false;
    this.attr = this.mesh.geometry.attributes.position;
    parent.add(this.mesh);
  }
  track(id, c, on) {
    if (!on) { this.last.delete(id); return; }
    const ct = Math.cos(c.th), st = Math.sin(c.th);
    const now = [-0.8, 0.8].map((s) => [c.x - ct * 1.35 - st * s, c.y - st * 1.35 + ct * s, c.z + 0.025]);
    const was = this.last.get(id);
    if (was && Math.hypot(now[0][0] - was[0][0], now[0][1] - was[0][1]) < 0.6) return;
    this.last.set(id, now);
    if (!was || Math.hypot(now[0][0] - was[0][0], now[0][1] - was[0][1]) > 4) return;
    const P = this.attr.array;
    for (let w = 0; w < 2; w++) {
      const a = was[w], b = now[w], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / l * 0.14, ny = (b[0] - a[0]) / l * 0.14;
      // counter-clockwise seen from above
      P.set([a[0] - nx, a[1] - ny, a[2], b[0] - nx, b[1] - ny, b[2], b[0] + nx, b[1] + ny, b[2], a[0] + nx, a[1] + ny, a[2]], this.next * 12);
      this.next = (this.next + 1) % this.count;
    }
    this.attr.needsUpdate = true;
  }
}

export class Smoke {
  constructor(parent, count) {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d"), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(220,220,225,.8)"); grad.addColorStop(1, "rgba(220,220,225,0)");
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    this.tex = new THREE.CanvasTexture(c);
    this.items = Array.from({ length: count }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthWrite: false }));
      s.visible = false;
      parent.add(s);
      return { s, life: 0, vx: 0, vy: 0 };
    });
    this.next = 0;
  }
  emit(x, y, z, vx, vy) {
    const p = this.items[this.next++ % this.items.length];
    p.s.position.set(x, y, z); p.s.visible = true;
    Object.assign(p, { life: 0.9, vx: vx * 0.25, vy: vy * 0.25 });
  }
  update(dt) {
    for (const p of this.items) {
      if (!p.s.visible) continue;
      p.life -= dt;
      if (p.life <= 0) { p.s.visible = false; continue; }
      p.s.position.x += p.vx * dt; p.s.position.y += p.vy * dt; p.s.position.z += 0.6 * dt;
      p.s.scale.setScalar(1 + (0.9 - p.life) * 3);
      p.s.material.opacity = p.life * 0.5;
    }
  }
  dispose() { this.items.forEach((p) => p.s.material.dispose()); this.tex.dispose(); }
}
