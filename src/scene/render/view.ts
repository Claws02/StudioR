import * as THREE from 'three';
import { isA } from '../reflection';
import type { DocChange, Node } from '../doc';
import type { Tree } from '../tree';
import { affected, meshKey } from '../terrain/mesh';
import { VOXEL_PROP, Voxels } from '../terrain/voxels';
import type { CFrameArray, Vec3 } from '../values/types';
import { mul } from '@/shared/cframe';
import { paintGui, type ImageSource } from '../gui/paint';
import { reader } from '../gui/layout';
import { linear, PartsView, toMatrix } from './parts';
import { MaterialAtlas } from './textures';

type Change = Pick<DocChange, 'touched' | 'removed' | 'structural' | 'reset'>;
const MAX_LIGHTS = 10;
const NORMALS: Record<number, Vec3> = { 0: [1, 0, 0], 1: [0, 1, 0], 2: [0, 0, 1], 3: [-1, 0, 0], 4: [0, -1, 0], 5: [0, 0, -1] };

/** Turns a unit plane (facing +Z) onto one face of a part. */
function faceMatrix(out: THREE.Matrix4, cf: CFrameArray, size: Vec3, face: number, lift: number) {
  const n = NORMALS[face]!;
  const up: Vec3 = face === 1 ? [0, 0, -1] : face === 4 ? [0, 0, 1] : [0, 1, 0];
  const right: Vec3 = [up[1] * n[2] - up[2] * n[1], up[2] * n[0] - up[0] * n[2], up[0] * n[1] - up[1] * n[0]];
  const d = Math.abs(n[0]) * size[0] / 2 + Math.abs(n[1]) * size[1] / 2 + Math.abs(n[2]) * size[2] / 2 + lift;
  const local: CFrameArray = [n[0] * d, n[1] * d, n[2] * d, right[0], up[0], n[0], right[1], up[1], n[1], right[2], up[2], n[2]];
  const w = Math.abs(right[0]) * size[0] + Math.abs(right[1]) * size[1] + Math.abs(right[2]) * size[2], h = Math.abs(up[0]) * size[0] + Math.abs(up[1]) * size[1] + Math.abs(up[2]) * size[2];
  toMatrix(out, mul(cf, local), w, h, 1);
  return [w, h] as const;
}

const SKY_V = 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }';
const SKY_F = `varying vec3 vDir; uniform vec3 uSun, uTop, uLow, uGlow; uniform float uNight;
float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main(){ vec3 d = normalize(vDir); float h = max(d.y, 0.0);
  vec3 c = mix(uLow, uTop, pow(h, 0.55)); float s = max(dot(d, uSun), 0.0);
  c += uGlow * (pow(s, 700.0) * 6.0 + pow(s, 12.0) * 0.18); c = mix(c, uLow * 0.82, smoothstep(0.0, -0.25, d.y));
  vec3 g = floor(d * 160.0); c += uNight * step(0.9975, hash(g)) * vec3(0.8) * smoothstep(0.0, 0.25, d.y);
  gl_FragColor = vec4(c, 1.0); 
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface Sign { mesh: THREE.Mesh; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; billboard: boolean; dirty: boolean }
interface Puff { points: THREE.Points; vel: Float32Array; age: Float32Array; life: Float32Array; next: number; owed: number }

/** The three.js side of a world: parts, terrain, light, sky, signs and particles. The editor and the play-test share it. */
export class SceneView {
  readonly scene = new THREE.Scene();
  readonly renderer: THREE.WebGLRenderer;
  readonly parts: PartsView;
  private atlas: MaterialAtlas;
  private sun = new THREE.DirectionalLight(0xffffff, 3);
  private hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1);
  private sky: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private terrain = new Map<string, THREE.Mesh>();
  private terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  private waterMat = new THREE.MeshStandardMaterial({ color: 0x1f7f96, transparent: true, opacity: 0.72, roughness: 0.08, metalness: 0.1, depthWrite: false });
  private lamps: THREE.PointLight[] = [];
  private spots: THREE.SpotLight[] = [];
  private lights = new Set<string>();
  private signs = new Map<string, Sign>();
  private decals = new Map<string, THREE.Mesh>();
  private puffs = new Map<string, Puff>();
  tree!: Tree;
  /** Set false for the plain look used while modelling. */
  shadows = true;
  gridVisible = true;
  image: ImageSource = () => null;
  private envDirty = true;
  private pmrem: THREE.PMREMGenerator | null = null;
  private env: THREE.WebGLRenderTarget | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.atlas = new MaterialAtlas(Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));
    this.parts = new PartsView(this.atlas);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.12;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.ShaderMaterial({ vertexShader: SKY_V, fragmentShader: SKY_F, side: THREE.BackSide, depthWrite: false, depthTest: true, uniforms: { uSun: { value: new THREE.Vector3(0, 1, 0) }, uTop: { value: new THREE.Color() }, uLow: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uNight: { value: 0 } } }));
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.parts.group, this.sun, this.sun.target, this.hemi, this.sky);
    for (let i = 0; i < MAX_LIGHTS; i++) { const l = new THREE.PointLight(0xffffff, 0, 10, 1.4); this.lamps.push(l); this.scene.add(l); }
    for (let i = 0; i < 4; i++) { const l = new THREE.SpotLight(0xffffff, 0, 10, 0.7, 0.4, 1.2); this.spots.push(l); this.scene.add(l, l.target); }
    this.roughnessNoise(this.terrainMat);
  }
  /** Breaks up flat terrain colour with a little world-space grain. */
  private roughnessNoise(m: THREE.MeshStandardMaterial) {
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vW;
float th(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float tn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(mix(th(i),th(i+vec3(1,0,0)),f.x),mix(th(i+vec3(0,1,0)),th(i+vec3(1,1,0)),f.x),f.y),mix(mix(th(i+vec3(0,0,1)),th(i+vec3(1,0,1)),f.x),mix(th(i+vec3(0,1,1)),th(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
        .replace('#include <color_fragment>', '#include <color_fragment>\nfloat fade = clamp(1.0 - length(vViewPosition) / 260.0, 0.0, 1.0);\ndiffuseColor.rgb *= 0.86 + 0.18 * tn(vW * 0.35) + fade * (0.16 * tn(vW * 2.1) + 0.12 * tn(vW * 6.3) - 0.13);');
    };
  }

  bind(tree: Tree, all: Iterable<Node>) {
    this.tree = tree;
    for (const s of this.signs.values()) this.dropMesh(s.mesh);
    for (const d of this.decals.values()) this.dropMesh(d);
    for (const p of this.puffs.values()) { p.points.removeFromParent(); p.points.geometry.dispose(); }
    for (const r of this.ribbons.values()) { r.mesh.removeFromParent(); r.mesh.geometry.dispose(); }
    this.ribbons.clear();
    this.signs.clear(); this.decals.clear(); this.puffs.clear(); this.lights.clear();
    this.sync({ touched: new Set([...all].map((n) => n.id)), removed: new Set(), structural: true, reset: true });
  }
  private dropMesh(m: THREE.Mesh) { m.removeFromParent(); m.geometry.dispose(); const x = m.material as THREE.MeshBasicMaterial; x.map?.dispose(); x.dispose(); }

  sync(c: Change) {
    this.parts.sync(this.tree, c);
    for (const id of c.removed) {
      this.lights.delete(id);
      const s = this.signs.get(id); if (s) { this.dropMesh(s.mesh); this.signs.delete(id); }
      const d = this.decals.get(id); if (d) { this.dropMesh(d); this.decals.delete(id); }
      const p = this.puffs.get(id); if (p) { p.points.removeFromParent(); this.puffs.delete(id); }
      const r = this.ribbons.get(id); if (r) { r.mesh.removeFromParent(); r.mesh.geometry.dispose(); this.ribbons.delete(id); }

      if (this.tree.get(id) === undefined) this.envDirty = true;
    }
    for (const id of c.touched) {
      const n = this.tree.get(id);
      if (!n) continue;
      if (isA(n.cls, 'Light')) this.lights.add(id);
      else if (n.cls === 'Lighting' || n.cls === 'Atmosphere' || n.cls === 'Sky' || isA(n.cls, 'PostEffect')) this.envDirty = true;
      else if (n.cls === 'Decal' || n.cls === 'Texture') this.decal(n);
      else if (n.cls === 'SurfaceGui' || n.cls === 'BillboardGui') this.sign(n);
      else if (['ParticleEmitter', 'Fire', 'Smoke', 'Sparkles', 'Explosion'].includes(n.cls)) this.puff(n);
      else if (n.cls === 'Beam' || n.cls === 'Trail') this.ribbon(n);
      else if (n.cls === 'Terrain') this.syncTerrain(n, c.reset);
      else if (isA(n.cls, 'GuiObject') || isA(n.cls, 'UIBase')) this.markSign(n);
    }
  }
  private markSign(n: Node) {
    for (let x: Node | undefined = n; x; x = x.parent ? this.tree.get(x.parent) : undefined) { const s = this.signs.get(x.id); if (s) { s.dirty = true; return; } }
  }

  // ------------------------------------------------------------ terrain
  private terrainSeen: unknown;
  private syncTerrain(n: Node, force: boolean) {
    const now = n.props[VOXEL_PROP]?.v ?? n.props.SmoothGrid?.v;
    if (!force && now === this.terrainSeen) return;
    this.terrainSeen = now;
    this.setTerrain(Voxels.fromProps(n.props), null);
  }
  /** Call after a brush stroke that has already been drawn, so saving it does not rebuild everything. */
  terrainSaved(v: string) { this.terrainSeen = v; }
  setTerrain(v: Voxels, changed: Iterable<string> | null) {
    const keys = affected(changed ?? v.chunks.keys());
    if (!changed) { for (const m of this.terrain.values()) { m.removeFromParent(); m.geometry.dispose(); } this.terrain.clear(); }
    for (const k of keys) for (const water of [false, true]) {
      const name = k + (water ? 'w' : ''), old = this.terrain.get(name);
      if (old) { old.removeFromParent(); old.geometry.dispose(); this.terrain.delete(name); }
      const m = meshKey(v, k, water);
      if (!m) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
      if (!water) g.setAttribute('color', new THREE.BufferAttribute(m.colors, 3));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      const mesh = new THREE.Mesh(g, water ? this.waterMat : this.terrainMat);
      mesh.castShadow = !water; mesh.receiveShadow = true;
      if (water) mesh.renderOrder = 3;
      this.terrain.set(name, mesh);
      this.scene.add(mesh);
    }
  }

  // ------------------------------------------------------------ light and sky
  sunDirection(): THREE.Vector3 {
    const p = reader(this.tree), l = this.tree.service('Lighting');
    let t = 14;
    if (l) { t = p(l.id, 'ClockTime', NaN); const s = l.props.TimeOfDay?.v; if (!l.props.ClockTime && typeof s === 'string') { const [h, m, sec] = s.split(':').map(Number); t = (h ?? 14) + (m ?? 0) / 60 + (sec ?? 0) / 3600; } if (Number.isNaN(t)) t = 14; }
    const lat = ((l ? p(l.id, 'GeographicLatitude', 41.7) : 41.7) * Math.PI) / 180 * 0.6, a = ((t - 6) / 24) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a), Math.sin(a) * Math.cos(lat), Math.sin(a) * Math.sin(lat) * -1).normalize();
  }
  private environment() {
    this.envDirty = false;
    this.screenEffects();
    const p = reader(this.tree), l = this.tree.service('Lighting'), id = l?.id ?? '';
    const col = (k: string, d: Vec3) => { const v = l ? p<Vec3>(id, k, d) : d; return new THREE.Color(linear(v[0]), linear(v[1]), linear(v[2])); };
    const dir = this.sunDirection(), up = dir.y, day = THREE.MathUtils.smoothstep(up, -0.12, 0.2), low = (1 - THREE.MathUtils.smoothstep(up, 0.04, 0.42)) * day;
    const bright = l ? p(id, 'Brightness', 2) : 2;
    const moon = up < -0.02;
    this.sun.position.copy(moon ? dir.clone().negate() : dir);
    this.sun.color.set(moon ? 0x9db4ff : 0xfff3df).lerp(new THREE.Color(0xff9a55), low * 0.75);
    this.sun.intensity = moon ? 0.35 : bright * 1.55 * Math.max(day, 0.02);
    this.sun.castShadow = this.shadows && (l ? p(id, 'GlobalShadows', true) !== false || !l.props.GlobalShadows : true);
    const out = col('OutdoorAmbient', [0.5, 0.5, 0.5]), amb = col('Ambient', [0.5, 0.5, 0.5]);
    const fill = out.clone().lerp(amb, 0.35);
    this.hemi.color.copy(fill).multiplyScalar(1.25).lerp(new THREE.Color(0.42, 0.6, 1), 0.18 * day);
    this.hemi.groundColor.copy(fill).multiplyScalar(0.95);
    this.hemi.intensity = 3.3 * (0.16 + 0.84 * day);
    const u = this.sky.material.uniforms;
    u.uSun!.value.copy(dir);
    u.uTop!.value.setRGB(0.012, 0.018, 0.05).lerp(new THREE.Color(0.1, 0.29, 0.72), day);
    u.uLow!.value.setRGB(0.03, 0.04, 0.09).lerp(new THREE.Color(0.62, 0.8, 0.95), day).lerp(new THREE.Color(0.95, 0.45, 0.2), low * 0.7);
    u.uGlow!.value.setRGB(1, 0.92, 0.75).lerp(new THREE.Color(1, 0.5, 0.2), low).multiplyScalar(day);
    u.uNight!.value = 1 - day;
    const at = l && this.tree.children(id).find((c) => c.cls === 'Atmosphere');
    if (at) {
      const c = p<Vec3>(at.id, 'Color', [0.78, 0.78, 0.78]), d = p(at.id, 'Density', 0.395);
      const fog = new THREE.Color(linear(c[0]), linear(c[1]), linear(c[2])).lerp(u.uLow!.value as THREE.Color, 0.8).multiplyScalar(0.15 + 0.85 * day);
      this.scene.fog = new THREE.FogExp2(fog, 0.00015 + d * d * 0.0042);
      (u.uLow!.value as THREE.Color).lerp(fog, Math.min(0.7, d));
    } else if (l && p(id, 'FogEnd', 1e5) < 9e4) { const f = col('FogColor', [0.75, 0.75, 0.75]); this.scene.fog = new THREE.Fog(f, p(id, 'FogStart', 0), p(id, 'FogEnd', 1e5)); (u.uLow!.value as THREE.Color).copy(f); } else this.scene.fog = null;
    // A small blurred copy of the sky, so metal and glass have something to reflect.
    this.pmrem ??= new THREE.PMREMGenerator(this.renderer);
    const room = new THREE.Scene(), dome = new THREE.Mesh(this.sky.geometry, this.sky.material);
    room.add(dome);
    this.env?.dispose();
    this.env = this.pmrem.fromScene(room, 0.02, 0.1, 10);
    this.scene.environment = this.env.texture;
    this.scene.environmentIntensity = 0.45;
    this.renderer.toneMappingExposure = 0.95 * 2 ** (l ? p(id, 'ExposureCompensation', 0) : 0);
    this.waterMat.color.setRGB(0.012, 0.16, 0.22).multiplyScalar(0.35 + day * 0.9);
  }
  private worldCF(n: Node): CFrameArray | null {
    const par = n.parent ? this.tree.get(n.parent) : undefined;
    if (!par) return null;
    const own = this.tree.prop(par.id, 'CFrame')?.v as CFrameArray | undefined;
    if (par.cls === 'Attachment') { const up = this.worldCF(par); return up && own ? mul(up, own) : up; }
    return isA(par.cls, 'BasePart') ? (own ?? null) : null;
  }
  private placeLights(eye: THREE.Vector3) {
    const p = reader(this.tree);
    const near: { d: number; id: string; c: CFrameArray; spot: boolean }[] = [];
    for (const id of this.lights) {
      const n = this.tree.get(id);
      if (!n) { this.lights.delete(id); continue; }
      if (!p(id, 'Enabled', true)) continue;
      const c = this.worldCF(n);
      if (c) near.push({ d: (c[0] - eye.x) ** 2 + (c[1] - eye.y) ** 2 + (c[2] - eye.z) ** 2, id, c, spot: n.cls !== 'PointLight' });
    }
    near.sort((a, b) => a.d - b.d);
    let a = 0, b = 0;
    for (const { id, c, spot } of near) {
      const col = p<Vec3>(id, 'Color', [1, 1, 1]), power = p(id, 'Brightness', 1), range = p(id, 'Range', 8);
      if (!spot && a < this.lamps.length) { const l = this.lamps[a++]!; l.position.set(c[0], c[1], c[2]); l.color.setRGB(linear(col[0]), linear(col[1]), linear(col[2])); l.intensity = power * range * 1.5; l.distance = range * 1.15; }
      if (spot && b < this.spots.length) {
        const l = this.spots[b++]!, n = NORMALS[p(id, 'Face', 5)]!, dx = c[3] * n[0] + c[4] * n[1] + c[5] * n[2], dy = c[6] * n[0] + c[7] * n[1] + c[8] * n[2], dz = c[9] * n[0] + c[10] * n[1] + c[11] * n[2];
        l.position.set(c[0], c[1], c[2]); l.target.position.set(c[0] + dx, c[1] + dy, c[2] + dz);
        l.color.setRGB(linear(col[0]), linear(col[1]), linear(col[2])); l.intensity = power * range * 2.4; l.distance = range * 1.15; l.angle = Math.min(1.5, (p(id, 'Angle', 90) * Math.PI) / 360);
      }
    }
    for (; a < this.lamps.length; a++) this.lamps[a]!.intensity = 0;
    for (; b < this.spots.length; b++) this.spots[b]!.intensity = 0;
  }

  // ------------------------------------------------------------ pictures and signs on parts
  private decal(n: Node) {
    let m = this.decals.get(n.id);
    if (!m) {
      m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ transparent: true, polygonOffset: true, polygonOffsetFactor: -2, roughness: 0.8 }));
      m.matrixAutoUpdate = false; m.renderOrder = 1; m.receiveShadow = true;
      this.decals.set(n.id, m);
      this.scene.add(m);
    }
    m.userData.dirty = true;
  }
  private missing: THREE.CanvasTexture | null = null;
  private placeholder() {
    if (!this.missing) {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d')!; g.fillStyle = '#9aa4b2'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#7c8797'; g.fillRect(0, 0, 32, 32); g.fillRect(32, 32, 32, 32);
      this.missing = new THREE.CanvasTexture(c); this.missing.colorSpace = THREE.SRGBColorSpace;
    }
    return this.missing;
  }
  private sign(n: Node) {
    let s = this.signs.get(n.id);
    if (!s) {
      const canvas = document.createElement('canvas'), tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, toneMapped: false }));
      mesh.matrixAutoUpdate = false; mesh.renderOrder = 8; mesh.frustumCulled = false;
      s = { mesh, canvas, tex, billboard: n.cls === 'BillboardGui', dirty: true };
      this.signs.set(n.id, s);
      this.scene.add(mesh);
    }
    s.dirty = true;
  }
  private adornee(n: Node): Node | null {
    const ref = this.tree.prop(n.id, 'Adornee');
    const x = (ref?.t === 'Ref' && ref.v ? this.tree.get(ref.v) : undefined) ?? (n.parent ? this.tree.get(n.parent) : undefined);
    return x ?? null;
  }
  private m4 = new THREE.Matrix4();
  private updateSigns(cam: THREE.PerspectiveCamera | THREE.OrthographicCamera, height: number) {
    const p = reader(this.tree);
    for (const [id, s] of this.signs) {
      const n = this.tree.get(id), on = n && this.adornee(n);
      let part = on; let c: CFrameArray | null = null;
      if (on) { if (isA(on.cls, 'BasePart')) c = this.tree.prop(on.id, 'CFrame')?.v as CFrameArray; else if (on.cls === 'Attachment') { c = this.worldCF({ ...on, parent: on.id } as Node) ?? null; } else if (on.cls === 'Model') { const pp = this.tree.prop(on.id, 'PrimaryPart')?.v as string | null; part = (pp && this.tree.get(pp)) || null; c = part ? (this.tree.prop(part.id, 'CFrame')?.v as CFrameArray) : null; } }
      s.mesh.visible = !!c && p(id, 'Enabled', true);
      if (!c || !part || !s.mesh.visible) continue;
      const size = (this.tree.prop(part.id, 'Size')?.v as Vec3 | undefined) ?? [1, 1, 1];
      let w: number, h: number;
      if (s.billboard) {
        const u = p<[number, number, number, number]>(id, 'Size', [0, 100, 0, 100]), off = p<Vec3>(id, 'StudsOffset', [0, 0, 0]), wo = p<Vec3>(id, 'StudsOffsetWorldSpace', [0, 0, 0]);
        const e = new THREE.Vector3(c[0] + wo[0], c[1] + wo[1], c[2] + wo[2]);
        const dist = e.distanceTo(cam.position), max = p(id, 'MaxDistance', Infinity) || Infinity;
        if (dist > max) { s.mesh.visible = false; continue; }
        const px = cam instanceof THREE.PerspectiveCamera ? (2 * dist * Math.tan((cam.fov * Math.PI) / 360)) / height : (cam.top - cam.bottom) / cam.zoom / height;
        const sw = u[0] + u[1] * px, sh = u[2] + u[3] * px;
        w = Math.max(16, u[1] + u[0] * 50); h = Math.max(16, u[3] + u[2] * 50);
        const q = cam.matrixWorld.elements;
        e.x += q[0]! * off[0] + q[4]! * off[1] + q[8]! * off[2]; e.y += q[1]! * off[0] + q[5]! * off[1] + q[9]! * off[2]; e.z += q[2]! * off[0] + q[6]! * off[1] + q[10]! * off[2];
        s.mesh.matrix.set(q[0]! * sw, q[4]! * sh, q[8]!, e.x, q[1]! * sw, q[5]! * sh, q[9]!, e.y, q[2]! * sw, q[6]! * sh, q[10]!, e.z, 0, 0, 0, 1);
        (s.mesh.material as THREE.MeshBasicMaterial).depthTest = !p(id, 'AlwaysOnTop', false);
      } else {
        const [fw, fh] = faceMatrix(this.m4, c, size, p(id, 'Face', 5), 0.02);
        s.mesh.matrix.copy(this.m4);
        if (p(id, 'SizingMode', 0) === 1) { const k = p(id, 'PixelsPerStud', 50); w = fw * k; h = fh * k; } else [w, h] = p<[number, number]>(id, 'CanvasSize', [800, 600]);
      }
      s.mesh.matrixWorldNeedsUpdate = true;
      const k = Math.min(1, 1024 / Math.max(w, h)) * (s.billboard ? Math.min(2, 1024 / Math.max(w, h)) : 1), cw = Math.round(w * k), ch = Math.round(h * k);
      if (s.canvas.width !== cw || s.canvas.height !== ch) { s.canvas.width = Math.max(1, cw); s.canvas.height = Math.max(1, ch); s.dirty = true; s.tex.dispose(); }
      if (s.dirty) {
        s.dirty = false;
        const g = s.canvas.getContext('2d')!;
        g.setTransform(k, 0, 0, k, 0, 0);
        paintGui(g, this.tree, id, w, h, this.image);
        s.tex.needsUpdate = true;
      }
    }
    for (const [id, m] of this.decals) {
      const n = this.tree.get(id), par = n?.parent ? this.tree.get(n.parent) : undefined;
      const c = par && isA(par.cls, 'BasePart') ? (this.tree.prop(par.id, 'CFrame')?.v as CFrameArray) : null;
      m.visible = !!c;
      if (!c || !par || !n) continue;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (m.userData.dirty) {
        const v = this.tree.prop(id, 'Texture') ?? this.tree.prop(id, 'TextureContent'), uri = typeof v?.v === 'string' ? v.v : v?.t === 'Content' && v.v && 'uri' in v.v ? v.v.uri : '';
        const im = uri ? this.image(uri) : null;
        if (!uri) { m.visible = false; continue; }
        if (im) { const t = new THREE.Texture(im as HTMLImageElement); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; if (mat.map && mat.map !== this.missing) mat.map.dispose(); mat.map = t; } else mat.map = this.placeholder();
        mat.opacity = 1 - p(id, 'Transparency', 0);
        const k = p<Vec3>(id, 'Color3', [1, 1, 1]); mat.color.setRGB(linear(k[0]), linear(k[1]), linear(k[2]));
        mat.needsUpdate = true;
        m.userData.dirty = false;
      }
      const size = this.tree.prop(par.id, 'Size')?.v as Vec3, [w, h] = faceMatrix(this.m4, c, size, p(id, 'Face', 5), 0.01);
      if (n.cls === 'Texture' && mat.map && mat.map !== this.missing) mat.map.repeat.set(w / p(id, 'StudsPerTileU', 2), h / p(id, 'StudsPerTileV', 2));
      m.matrix.copy(this.m4);
      m.matrixWorldNeedsUpdate = true;
    }
  }

  // ------------------------------------------------------------ particles
  private puff(n: Node) {
    if (this.puffs.has(n.id)) return;
    const N = 160, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 4), 4));
    const points = new THREE.Points(g, new THREE.PointsMaterial({ size: 1, vertexColors: true, transparent: true, depthWrite: false, map: this.dot(), blending: n.cls === 'Smoke' ? THREE.NormalBlending : THREE.AdditiveBlending }));
    points.frustumCulled = false; points.renderOrder = 6;
    this.scene.add(points);
    this.puffs.set(n.id, { points, vel: new Float32Array(N * 3), age: new Float32Array(N).fill(1e9), life: new Float32Array(N).fill(1), next: 0, owed: 0 });
  }
  private dotTex: THREE.CanvasTexture | null = null;
  private dot() {
    if (!this.dotTex) { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d')!, r = g.createRadialGradient(16, 16, 0, 16, 16, 16); r.addColorStop(0, '#fff'); r.addColorStop(0.4, '#fffb'); r.addColorStop(1, '#fff0'); g.fillStyle = r; g.fillRect(0, 0, 32, 32); this.dotTex = new THREE.CanvasTexture(c); }
    return this.dotTex;
  }
  private updateParticles(dt: number) {
    const p = reader(this.tree);
    for (const [id, f] of this.puffs) {
      const n = this.tree.get(id), blast = n?.cls === 'Explosion' ? p<Vec3>(id, 'Position', [0, 0, 0]) : null, c: CFrameArray | null | undefined = blast ? [...blast, 1, 0, 0, 0, 1, 0, 0, 0, 1] : n && this.worldCF(n);
      f.points.visible = !!c;
      if (!n || !c) continue;
      const on = blast ? f.next < 90 && f.age[0]! > 1e8 : p(id, 'Enabled', true), size = (this.tree.prop(n.parent!, 'Size')?.v as Vec3 | undefined) ?? [1, 1, 1];
      let rate = 24, life = 1.4, speed = 5, big = 1, rise = 0, colA: Vec3 = [1, 1, 1], colB: Vec3 = [1, 1, 1], alpha = 0.8, spread = 0.35;
      if (n.cls === 'Fire') { big = p(id, 'Size', 5) * 0.55; rate = 30; life = 0.9; speed = p(id, 'Heat', 9) * 0.6; colA = p<Vec3>(id, 'Color', [0.93, 0.55, 0.28]); colB = p<Vec3>(id, 'SecondaryColor', [0.55, 0.27, 0.18]); rise = 3; }
      else if (blast) { const r = p(id, 'BlastRadius', 4); big = r * 0.8; rate = 90 / Math.max(dt, 0.001); life = 0.5; speed = r * 2.2; spread = 3; colA = [1, 0.8, 0.4]; colB = [0.5, 0.2, 0.1]; }
      else if (n.cls === 'Smoke') { big = p(id, 'Size', 1) * 2; rate = 14; life = 3; speed = p(id, 'RiseVelocity', 1) + 1; alpha = p(id, 'Opacity', 0.5) * 0.5; colA = colB = p<Vec3>(id, 'Color', [1, 1, 1]); }
      else if (n.cls === 'Sparkles') { colA = colB = p<Vec3>(id, 'SparkleColor', [0.56, 0.1, 1]); big = 0.5; spread = 1; }
      else {
        rate = Math.min(p(id, 'Rate', 20), 90); const l = p<[number, number]>(id, 'Lifetime', [5, 10]), s = p<[number, number]>(id, 'Speed', [5, 5]);
        life = (l[0] + l[1]) / 2; speed = (s[0] + s[1]) / 2; const sz = p<number[][]>(id, 'Size', [[0, 1, 0]]); big = Math.max(...sz.map((k) => k[1]!));
        const cs = p<number[][]>(id, 'Color', [[0, 1, 1, 1]]); colA = cs[0]!.slice(1, 4) as Vec3; colB = cs[cs.length - 1]!.slice(1, 4) as Vec3; rise = p<Vec3>(id, 'Acceleration', [0, 0, 0])[1];
        spread = Math.max(0.05, p<[number, number]>(id, 'SpreadAngle', [0, 0])[0] / 90); alpha = 1 - (p<number[][]>(id, 'Transparency', [[0, 0, 0]])[0]?.[1] ?? 0);
      }
      const pos = f.points.geometry.attributes.position as THREE.BufferAttribute, col = f.points.geometry.attributes.color as THREE.BufferAttribute, N = f.age.length;
      (f.points.material as THREE.PointsMaterial).size = big;
      f.owed += on ? dt * rate : 0;
      while (f.owed >= 1) {
        f.owed--; const i = f.next; f.next = (f.next + 1) % N;
        const r = () => Math.random() - 0.5, q: Vec3 = [r() * size[0] * 0.8, size[1] * 0.4, r() * size[2] * 0.8];
        pos.setXYZ(i, c[0] + c[3] * q[0] + c[4] * q[1] + c[5] * q[2], c[1] + c[6] * q[0] + c[7] * q[1] + c[8] * q[2], c[2] + c[9] * q[0] + c[10] * q[1] + c[11] * q[2]);
        const d: Vec3 = [r() * 2 * spread, 1, r() * 2 * spread];
        for (let k = 0; k < 3; k++) f.vel[i * 3 + k] = (c[3 + k * 3]! * d[0] + c[4 + k * 3]! * d[1] + c[5 + k * 3]! * d[2]) * speed;
        f.age[i] = 0; f.life[i] = life * (0.7 + Math.random() * 0.6);
      }
      for (let i = 0; i < N; i++) {
        f.age[i]! += dt;
        const t = f.age[i]! / f.life[i]!;
        if (t >= 1) { col.setW(i, 0); continue; }
        f.vel[i * 3 + 1]! += rise * dt;
        pos.setXYZ(i, pos.getX(i) + f.vel[i * 3]! * dt, pos.getY(i) + f.vel[i * 3 + 1]! * dt, pos.getZ(i) + f.vel[i * 3 + 2]! * dt);
        col.setXYZW(i, linear(colA[0] + (colB[0] - colA[0]) * t), linear(colA[1] + (colB[1] - colA[1]) * t), linear(colA[2] + (colB[2] - colA[2]) * t), alpha * Math.min(1, t * 8) * (1 - t));
      }
      pos.needsUpdate = col.needsUpdate = true;
    }
  }

  // ------------------------------------------------------------ drawing
  /** True while something moves by itself and the picture must keep refreshing. */
  get animated() { return this.puffs.size > 0 || [...this.ribbons.values()].some((r) => r.past.length > 0); }

  // ------------------------------------------------------------ beams and trails
  private ribbons = new Map<string, { mesh: THREE.Mesh; past: { a: Vec3; b: Vec3; t: number }[] }>();
  private clock = 0;
  private ribbon(n: Node) {
    if (this.ribbons.has(n.id)) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(66 * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(66 * 4), 4));
    g.setIndex(Array.from({ length: 32 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat());
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    mesh.frustumCulled = false; mesh.renderOrder = 6;
    this.scene.add(mesh);
    this.ribbons.set(n.id, { mesh, past: [] });
  }
  private updateRibbons(eye: THREE.Vector3, dt: number) {
    const p = reader(this.tree);
    this.clock += dt;
    for (const [id, r] of this.ribbons) {
      const n = this.tree.get(id), end = (k: string) => { const a = this.tree.prop(id, k); const at = a?.t === 'Ref' && a.v ? this.tree.get(a.v) : undefined, up = at && this.worldCF(at), own = at && (this.tree.prop(at.id, 'CFrame')?.v as CFrameArray | undefined); return up ? (own ? mul(up, own) : up) : null; };
      const a = n && end('Attachment0'), b = n && end('Attachment1');
      r.mesh.visible = !!a && !!b && p(id, 'Enabled', true);
      if (!n || !a || !b || !r.mesh.visible) { r.past.length = 0; continue; }
      const cs = p<number[][]>(id, 'Color', [[0, 1, 1, 1]]), ts = p<number[][]>(id, 'Transparency', [[0, 0.5, 0]]), mix = (list: number[][], t: number, k: number) => { let i = 0; while (i < list.length - 2 && list[i + 1]![0]! <= t) i++; const x = list[i]!, y = list[Math.min(i + 1, list.length - 1)]!, u = y[0]! > x[0]! ? Math.min(1, Math.max(0, (t - x[0]!) / (y[0]! - x[0]!))) : 0; return x[k]! + (y[k]! - x[k]!) * u; };
      const pos = r.mesh.geometry.attributes.position as THREE.BufferAttribute, col = r.mesh.geometry.attributes.color as THREE.BufferAttribute;
      const put = (i: number, t: number, l: THREE.Vector3, q: THREE.Vector3) => { pos.setXYZ(i * 2, l.x, l.y, l.z); pos.setXYZ(i * 2 + 1, q.x, q.y, q.z); for (const k of [0, 1]) col.setXYZW(i * 2 + k, linear(mix(cs, t, 1)), linear(mix(cs, t, 2)), linear(mix(cs, t, 3)), 1 - mix(ts, t, 1)); };
      if (n.cls === 'Beam') {
        // A cubic curve that leaves each attachment along its X axis, as Roblox documents.
        const c0 = p(id, 'CurveSize0', 0), c1 = p(id, 'CurveSize1', 0), w0 = p(id, 'Width0', 1) / 2, w1 = p(id, 'Width1', 1) / 2, P = [new THREE.Vector3(a[0], a[1], a[2]), new THREE.Vector3(a[0] + a[3] * c0, a[1] + a[6] * c0, a[2] + a[9] * c0), new THREE.Vector3(b[0] - b[3] * c1, b[1] - b[6] * c1, b[2] - b[9] * c1), new THREE.Vector3(b[0], b[1], b[2])] as const, curve = new THREE.CubicBezierCurve3(...P);
        for (let i = 0; i <= 32; i++) { const t = i / 32, at = curve.getPoint(t), side = curve.getTangent(t).cross(eye.clone().sub(at)).normalize().multiplyScalar(w0 + (w1 - w0) * t); put(i, t, at.clone().add(side), at.sub(side)); }
        r.mesh.geometry.setDrawRange(0, 192);
      } else {
        const life = p(id, 'Lifetime', 2), last = r.past.at(-1);
        if (!last || Math.hypot(last.a[0] - a[0], last.a[1] - a[1], last.a[2] - a[2]) > Math.max(0.1, p(id, 'MinLength', 0.1))) r.past.push({ a: [a[0], a[1], a[2]], b: [b[0], b[1], b[2]], t: this.clock });
        while (r.past.length && (this.clock - r.past[0]!.t > life || r.past.length > 300)) r.past.shift();
        const m = Math.min(33, r.past.length);
        for (let i = 0; i < m; i++) { const q = r.past[Math.round((i / Math.max(1, m - 1)) * (r.past.length - 1))]!; put(i, 1 - (this.clock - q.t) / life < 0 ? 1 : (this.clock - q.t) / life, new THREE.Vector3(...q.a), new THREE.Vector3(...q.b)); }
        r.mesh.geometry.setDrawRange(0, Math.max(0, m - 1) * 6);
      }
      pos.needsUpdate = col.needsUpdate = true;
    }
  }
  /** Lighting's colour correction and blur, applied to the finished picture. */
  private screenEffects() {
    const l = this.tree.service('Lighting'), p = reader(this.tree), out: string[] = [];
    if (l) for (const e of this.tree.children(l.id)) {
      if (!p(e.id, 'Enabled', true)) continue;
      if (e.cls === 'ColorCorrectionEffect') { const b = p(e.id, 'Brightness', 0), c = p(e.id, 'Contrast', 0), s = p(e.id, 'Saturation', 0); if (b) out.push(`brightness(${Math.max(0, 1 + b)})`); if (c) out.push(`contrast(${Math.max(0, 1 + c)})`); if (s) out.push(`saturate(${Math.max(0, 1 + s)})`); }
      else if (e.cls === 'BlurEffect') { const s = p(e.id, 'Size', 24); if (s > 0) out.push(`blur(${Math.min(s, 56) / 4}px)`); }
    }
    const f = out.join(' ');
    if (this.canvas.style.filter !== f) this.canvas.style.filter = f;
  }
  invalidateLight() { this.envDirty = true; }
  invalidateImages() { for (const d of this.decals.values()) d.userData.dirty = true; for (const s of this.signs.values()) s.dirty = true; }
  resize(w: number, h: number, ratio: number) { this.renderer.setPixelRatio(ratio); this.renderer.setSize(w, h, false); }
  render(cam: THREE.PerspectiveCamera | THREE.OrthographicCamera, focus: THREE.Vector3, dt: number, reach = 160) {
    if (this.envDirty) this.environment();
    // The shadow box follows what is being looked at, snapped so edges do not crawl.
    const d = this.sun.userData.dir as THREE.Vector3 | undefined ?? new THREE.Vector3();
    d.copy(this.sunDirection()); if (d.y < -0.02) d.negate();
    this.sun.userData.dir = d;
    const grid = reach / 64, f = focus.clone().divideScalar(grid).round().multiplyScalar(grid);
    this.sun.target.position.copy(f);
    this.sun.position.copy(f).addScaledVector(d, 400);
    const s = this.sun.shadow.camera;
    if (s.right !== reach) { s.left = s.bottom = -reach; s.right = s.top = reach; s.near = 1; s.far = 900; s.updateProjectionMatrix(); }
    this.sky.position.copy(cam.position);
    this.placeLights(focus);
    this.updateSigns(cam, this.canvas.clientHeight || 600);
    this.updateParticles(Math.min(dt, 0.1));
    this.updateRibbons(cam.position, Math.min(dt, 0.1));
    this.renderer.render(this.scene, cam);
  }
  dispose() { this.parts.dispose(); this.renderer.dispose(); }
}
