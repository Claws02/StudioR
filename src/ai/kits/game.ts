import type { SceneDoc } from '@/scene/doc';
import { groundHeight, type Landscape } from '@/scene/terrain/landscape';
import { terrainOf } from './build';
import { type Props, pv, type Vec3 } from '@/scene/values/types';
import * as M from '@/shared/cframe';
import type { GameDesign } from '../design';
import { col, humanoid, landscape, part, PROPS, random, scatter, source, udim2 } from './build';

const files = import.meta.glob<string>('./luau/*.luau', { query: '?raw', import: 'default', eager: true });
export const luau = (name: string) => { const s = files[`./luau/${name}.luau`]; if (!s) throw new Error(`No built-in script ${name}`); return s; };
export const BUILT_IN_SCRIPTS = Object.keys(files).map((f) => /(\w+)\.luau$/.exec(f)![1]!);

/** Writes a plain value as Luau source. */
export function toLuau(v: unknown, pad = ''): string {
  if (typeof v === 'string') return JSON.stringify(v).replace(/\\u([0-9a-f]{4})/gi, '\\u{$1}');
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v === null || v === undefined) return 'nil';
  const inner = pad + '\t';
  if (Array.isArray(v)) return v.length ? `{ ${v.map((x) => toLuau(x, inner)).join(', ')} }` : '{}';
  const rows = Object.entries(v as object).filter(([, x]) => x !== undefined).map(([k, x]) => `${/^[A-Za-z_]\w*$/.test(k) ? k : `[${JSON.stringify(k)}]`} = ${toLuau(x, inner)}`);
  const one = `{ ${rows.join(', ')} }`;
  return !rows.length ? '{}' : one.length < 90 && !one.includes('\n') ? one : `{\n${rows.map((r) => `${inner}${r},\n`).join('')}${pad}}`;
}

const svc = (doc: SceneDoc, cls: string) => doc.service(cls)?.id ?? doc.create(cls, 'root');
const under = (doc: SceneDoc, parent: string, cls: string, name: string, props: Props = {}) => { const had = doc.children(parent).find((c) => c.name === name && c.cls === cls); if (had) { doc.setProps(had.id, props); return had.id; } return doc.create(cls, parent, { name, props }); };

export type SystemName = 'PlayerData' | 'Gathering' | 'Crafting' | 'Hunger' | 'Weather' | 'Enemies' | 'Exploration' | 'Coins' | 'Shop' | 'Checkpoints';
export const systemsFor = (d: GameDesign): SystemName[] => ['PlayerData', ...(d.genre === 'survival' ? ['Gathering', 'Crafting'] as const : []), ...(d.hunger ? ['Hunger'] as const : []), ...(d.weather ? ['Weather'] as const : []), ...(d.enemy ? ['Enemies'] as const : []), ...(d.places.length ? ['Exploration'] as const : []), ...(d.genre === 'collector' ? ['Coins', 'Shop'] as const : []), ...(d.genre === 'obby' ? ['Checkpoints'] as const : [])];

export function configSource(d: GameDesign): string {
  const e = d.enemy;
  const board = d.genre === 'survival' ? ['Level'] : d.genre === 'obby' ? ['Stage'] : [d.currency, 'Level'];
  return `--!strict
-- Every number worth tuning, in one place. Change these and press Play.
export type Resource = { name: string, item: string, action: string, amount: number, hits: number, hold: number, regrow: number, xp: number, tool: string? }
export type Recipe = { cost: { [string]: number }, xp: number, level: number?, fire: boolean?, tool: boolean?, damage: number?, place: string? }
export type Upgrade = { price: number, growth: number, max: number }

local Config = {
	Title = ${toLuau(d.title)},
	Goal = ${toLuau(d.goal)},

	-- Saving. Changing SaveName starts everyone fresh.
	SaveName = "Progress_v1",
	AutosaveSeconds = 120,
	StartingItems = {} :: { [string]: number },
	Leaderboard = ${toLuau(board)},
	XpPerLevel = 60,

	Resources = ${toLuau(Object.fromEntries(Object.entries(d.resources).map(([k, { model: _m, count: _c, ...r }]) => [k, r])), '\t')} :: { [string]: Resource },
	Recipes = ${toLuau(d.recipes, '\t')} :: { [string]: Recipe },
	Food = ${toLuau(d.food, '\t')} :: { [string]: number },

	HungerPerSecond = 0.35,
	StarveDamage = 3,
	DayMinutes = 8,
	WeatherSeconds = NumberRange.new(60, 140),

	Enemy = ${e ? toLuau({ name: e.name, health: e.health, damage: e.damage, speed: e.speed, sight: e.sight, reach: 5, cooldown: 1.2, respawn: 20, fireRadius: 16, xp: 20, drop: e.drop }, '\t') : '{ name = "", health = 0, damage = 0, speed = 0, sight = 0, reach = 0, cooldown = 1, respawn = 10, fireRadius = 0, xp = 0, drop = "" }'},
	ChestReward = ${toLuau(Object.fromEntries(Object.values(d.resources).slice(0, 3).map((r, i) => [r.item, 6 - i * 2]).concat(d.genre === 'collector' ? [[d.currency, 25]] : [])), '\t')} :: { [string]: number },

	Currency = ${toLuau(d.currency)},
	CoinRespawn = 20,
	Upgrades = ${toLuau(d.upgrades, '\t')} :: { [string]: Upgrade },
}

return Config
`;
}

/** Remotes, shared settings and the chosen server systems. Safe to run again: it updates what is there. */
export function addSystems(doc: SceneDoc, d: GameDesign, names = systemsFor(d)): string[] {
  const rs = svc(doc, 'ReplicatedStorage'), sss = svc(doc, 'ServerScriptService'), made: string[] = [];
  const put = (id: string) => { made.push(id); return id; };
  put(under(doc, rs, 'ModuleScript', 'Config', { Source: source(configSource(d)) }));
  const remotes = under(doc, rs, 'Folder', 'Remotes');
  for (const n of ['StateChanged', 'Notify', 'UseItem']) under(doc, remotes, 'RemoteEvent', n);
  under(doc, remotes, 'RemoteFunction', 'Craft');
  put(under(doc, sss, 'Script', 'Main', { Source: source(luau('Main')) }));
  const services = under(doc, sss, 'Folder', 'Services');
  for (const n of names) put(under(doc, services, 'ModuleScript', n, { Source: source(luau(n)) }));
  return made;
}

export function addTools(doc: SceneDoc, d: GameDesign): string | null {
  const list = Object.entries(d.recipes).filter(([, r]) => r.tool);
  if (!list.length) return null;
  const folder = under(doc, svc(doc, 'ReplicatedStorage'), 'Folder', 'Tools');
  for (const [name, r] of list) {
    if (doc.childNamed(folder, name)) continue;
    const t = doc.create('Tool', folder, { name, attrs: { Damage: pv('double', r.damage ?? 10) }, props: { ToolTip: pv('string', name), Grip: pv('CFrame', M.at([0, -0.9, 0])) } });
    const long = /spear|staff|pole/i.test(name), blade = /sword|blade|knife/i.test(name), pick = /pick/i.test(name), metal: Vec3 = /crystal/i.test(name) ? [100, 200, 255] : [160, 166, 172], shine = /crystal/i.test(name) ? 'Neon' : 'Slate';
    const h = part(doc, t, 'Handle', { size: [0.35, long ? 6 : blade ? 1.3 : 3.6, 0.35], at: [0, 0, 0], color: [120, 84, 52], material: 'Wood', loose: true, solid: false });
    const add = (n: string, size: Vec3, at: Vec3, turn = 0) => { const id = part(doc, t, n, { size, at: M.withPos(M.axisAngle([1, 0, 0], turn), at), color: metal, material: shine, loose: true, solid: false }); doc.create('WeldConstraint', h, { props: { Part0: pv('Ref', h), Part1: pv('Ref', id) } }); };
    if (long) { add('Tip', [0.3, 1.1, 0.5], [0, 3.4, 0]); add('Tip', [0.28, 0.5, 0.5], [0, 3.95, 0], Math.PI / 4); }
    else if (blade) { add('Blade', [0.2, 3.4, 0.6], [0, 2.3, 0]); add('Guard', [0.4, 0.3, 1.5], [0, 0.7, 0]); }
    else if (pick) { add('Head', [0.4, 0.5, 1.6], [0, 1.6, -0.8], 0.35); add('Head', [0.4, 0.5, 1.6], [0, 1.6, 0.8], -0.35); }
    else { add('Head', [0.35, 1.2, 1], [0, 1.4, -0.6]); add('Edge', [0.15, 1.5, 0.3], [0, 1.4, -1.15]); }
  }
  return folder;
}

export function addHud(doc: SceneDoc, d: GameDesign): string {
  const sg = svc(doc, 'StarterGui'), old = doc.childNamed(sg, 'GameHud');
  if (old) doc.remove(old.id);
  const gui = doc.create('ScreenGui', sg, { name: 'GameHud', props: { ResetOnSpawn: pv('bool', false), IgnoreGuiInset: pv('bool', false) } });
  const DARK = col([24, 30, 36]), LIGHT = col([245, 247, 250]);
  const font = pv('Font', { family: 'rbxasset://fonts/families/GothamSSm.json', weight: 600, style: 'Normal', cached: '' });
  const round = (id: string, k = 0.2) => doc.create('UICorner', id, { props: { CornerRadius: pv('UDim', [k, 0]) } });
  const label = (parent: string, name: string, text: string, size: ReturnType<typeof udim2>, at: ReturnType<typeof udim2>, extra: Props = {}, cls = 'TextLabel') => doc.create(cls, parent, { name, props: { Size: size, Position: at, Text: pv('string', text), TextColor3: LIGHT, BackgroundColor3: DARK, BackgroundTransparency: pv('float', 1), BorderSizePixel: pv('int', 0), TextScaled: pv('bool', true), FontFace: font, ...extra } });
  const limit = (id: string, max: number) => doc.create('UITextSizeConstraint', id, { props: { MaxTextSize: pv('int', max), MinTextSize: pv('int', 9) } });
  if (d.genre === 'survival') {
    const bars = doc.create('Frame', gui, { name: 'Bars', props: { Size: udim2(0, 320, 0, 18), Position: udim2(0.5, 0, 0, 46), AnchorPoint: pv('Vector2', [0.5, 0]), BackgroundTransparency: pv('float', 1) } });
    doc.create('UIListLayout', bars, { props: { Padding: pv('UDim', [0, 8]), SortOrder: pv('token', 2), FillDirection: pv('token', 0), HorizontalAlignment: pv('token', 0) } });
    ([['Health', [92, 200, 110]], ...(d.hunger ? [['Hunger', [240, 160, 62]]] : [])] as [string, Vec3][]).forEach(([n, c], i) => {
      const b = doc.create('Frame', bars, { name: n, props: { Size: udim2(0.5, -4, 1, 0), BackgroundColor3: DARK, BackgroundTransparency: pv('float', 0.25), BorderSizePixel: pv('int', 0), LayoutOrder: pv('int', i) } }); round(b, 0.5);
      const f = doc.create('Frame', b, { name: 'Fill', props: { Size: udim2(1, 0, 1, 0), BackgroundColor3: col(c), BorderSizePixel: pv('int', 0) } }); round(f, 0.5);
      limit(label(b, 'Title', n, udim2(1, -12, 1, -4), udim2(0, 6, 0, 2), { TextXAlignment: pv('token', 0), TextStrokeTransparency: pv('float', 0.6) }), 13);
    });
    // The hunger bar is looked up by name, so games without hunger still have a hidden one.
    if (!d.hunger) { const b = doc.create('Frame', bars, { name: 'Hunger', props: { Visible: pv('bool', false) } }); doc.create('Frame', b, { name: 'Fill' }); }
  }
  const top = label(gui, 'Level', d.title, udim2(0, 230, 0, 30), udim2(0.5, 0, 0, 10), { AnchorPoint: pv('Vector2', [0.5, 0]), BackgroundTransparency: pv('float', 0.25) }); round(top, 0.4); limit(top, 16);
  const toast = label(gui, 'Toast', '', udim2(0, 340, 0, 38), udim2(0.5, 0, 0.2, 0), { AnchorPoint: pv('Vector2', [0.5, 0]), BackgroundTransparency: pv('float', 0.15), Visible: pv('bool', false) }); round(toast, 0.4); limit(toast, 18);
  if (d.genre !== 'obby') {
    const b = label(gui, 'PackButton', d.genre === 'collector' ? 'Shop' : 'Backpack', udim2(0, 108, 0, 44), udim2(1, -16, 0.5, 0), { AnchorPoint: pv('Vector2', [1, 0.5]), BackgroundTransparency: pv('float', 0.15) }, 'TextButton'); round(b, 0.25); limit(b, 16);
  } else label(gui, 'PackButton', '', udim2(0, 0, 0, 0), udim2(0, 0, 0, 0), { Visible: pv('bool', false) }, 'TextButton');
  const pack = doc.create('Frame', gui, { name: 'Pack', props: { Size: udim2(0, 330, 0.66, 0), Position: udim2(0.5, 0, 0.53, 0), AnchorPoint: pv('Vector2', [0.5, 0.5]), BackgroundColor3: DARK, BackgroundTransparency: pv('float', 0.08), BorderSizePixel: pv('int', 0), Visible: pv('bool', false) } }); round(pack, 0.03);
  limit(label(pack, 'Heading', d.genre === 'collector' ? 'Shop' : 'Backpack and crafting', udim2(1, -24, 0, 28), udim2(0, 12, 0, 8), { TextXAlignment: pv('token', 0) }), 18);
  const list = doc.create('ScrollingFrame', pack, { name: 'List', props: { Size: udim2(1, -16, 1, -50), Position: udim2(0, 8, 0, 42), BackgroundTransparency: pv('float', 1), BorderSizePixel: pv('int', 0), ScrollBarThickness: pv('int', 6), CanvasSize: udim2(0, 0, 0, 0), AutomaticCanvasSize: pv('token', 2) } });
  doc.create('UIListLayout', list, { props: { Padding: pv('UDim', [0, 6]), SortOrder: pv('token', 2) } });
  const row = doc.create('Frame', pack, { name: 'Row', props: { Size: udim2(1, -8, 0, 52), BackgroundColor3: col([48, 57, 66]), BorderSizePixel: pv('int', 0), Visible: pv('bool', false) } }); round(row, 0.14);
  limit(label(row, 'Title', '', udim2(0.66, -10, 0, 22), udim2(0, 10, 0, 6), { TextXAlignment: pv('token', 0) }), 16);
  limit(label(row, 'Detail', '', udim2(0.66, -10, 0, 17), udim2(0, 10, 0, 29), { TextXAlignment: pv('token', 0), TextColor3: col([178, 190, 200]) }), 13);
  const act = label(row, 'Action', '', udim2(0.3, 0, 0, 38), udim2(1, -7, 0.5, 0), { AnchorPoint: pv('Vector2', [1, 0.5]), BackgroundTransparency: pv('float', 0), BackgroundColor3: col([42, 122, 206]) }, 'TextButton'); round(act, 0.2); limit(act, 15);
  doc.create('LocalScript', gui, { name: 'Hud', props: { Source: source(luau(d.genre === 'survival' ? 'SurvivalHud' : 'ScoreHud')) } });
  return gui;
}

const landKind = (d: GameDesign): Landscape => ({ kind: d.setting === 'sky' ? 'hills' : d.setting, size: d.size, height: d.height, seed: d.seed });
export interface Built { folder: string; spawn: string }

/** Empties a place of the ready-made starting pieces before a generated world goes in. */
export function clearStarter(doc: SceneDoc) {
  const ws = doc.service('Workspace')!;
  for (const c of doc.children(ws.id)) if ((c.name === 'Baseplate' && c.cls === 'Part') || c.cls === 'SpawnLocation' || c.name === 'World') doc.remove(c.id);
}
export function lighting(doc: SceneDoc, d: GameDesign) {
  const l = svc(doc, 'Lighting');
  doc.setProps(l, { ClockTime: pv('float', d.clock), Brightness: pv('float', 3), Ambient: pv('Color3', [0.24, 0.26, 0.32]), OutdoorAmbient: pv('Color3', [0.48, 0.5, 0.56]), GlobalShadows: pv('bool', true), EnvironmentDiffuseScale: pv('float', 1), EnvironmentSpecularScale: pv('float', 1) });
  under(doc, l, 'Sky', 'Sky');
  under(doc, l, 'Atmosphere', 'Atmosphere', { Density: pv('float', d.setting === 'desert' ? 0.36 : 0.28), Offset: pv('float', 0.2), Color: col(d.setting === 'desert' ? [224, 202, 170] : [199, 214, 226]) });
}

function spawnPad(doc: SceneDoc, parent: string, p: Vec3): string {
  return doc.create('SpawnLocation', parent, { props: { Size: pv('Vector3', [10, 1, 10]), CFrame: pv('CFrame', M.at([p[0], p[1] + 0.3, p[2]])), Anchored: pv('bool', true), Neutral: pv('bool', true), Color: pv('Color3uint8', [205, 180, 130]), Material: pv('token', 528), TopSurface: pv('token', 0), BottomSurface: pv('token', 0) } });
}

/** Terrain, spawn, landmarks, resources and enemy camps. */
export function buildWorld(doc: SceneDoc, d: GameDesign): Built {
  clearStarter(doc);
  lighting(doc, d);
  if (d.genre === 'obby') return buildObby(doc, d);
  const ws = doc.service('Workspace')!.id, l = landKind(d), r = random(d.seed);
  landscape(doc, l);
  const folder = doc.create('Folder', ws, { name: 'World' }), taken: Vec3[] = [];
  const dry = d.setting === 'island' ? 4 : -100;
  // The flattest dry spot near the middle is where players start.
  let best: Vec3 = [0, groundHeight(l, 0, 0), 0], flat = Infinity;
  for (let i = 0; i < 240; i++) { const a = i * 2.4, rad = Math.sqrt(i / 240) * l.size * 0.3, x = Math.cos(a) * rad, z = Math.sin(a) * rad, h = groundHeight(l, x, z); if (h < dry + 2) continue; let s = 0; for (const [dx, dz] of [[8, 0], [-8, 0], [0, 8], [0, -8]] as const) s += Math.abs(groundHeight(l, x + dx, z + dz) - h); if (s < flat) { flat = s; best = [x, h, z]; } }
  taken.push(best, [best[0] + 9, 0, best[2]], [best[0] - 9, 0, best[2]]);
  const spawn = spawnPad(doc, folder, best);
  const marks = doc.create('Folder', folder, { name: 'Landmarks' });
  for (const p of d.places) {
    let spot: Vec3 | undefined, turn = r() * 6.28;
    if (p.kind === 'campfire') spot = scatter(l, r, 1, (h, s, x, z) => h > dry && s < 0.3 && Math.hypot(x - best[0], z - best[2]) < 28, taken, 7)[0];
    else if (p.kind === 'dock') { for (let a = 0; a < 6.28 && !spot; a += 0.13) for (let k = 0.2; k < 1.05; k += 0.01) { const x = Math.cos(a) * k * l.size / 2, z = Math.sin(a) * k * l.size / 2; if (groundHeight(l, x, z) < 1.6 && k > 0.4) { spot = [x, 0, z]; turn = -a - Math.PI / 2; break; } } }
    else spot = scatter(l, r, 1, (h, s, x, z) => h > dry + 1 && s < 0.32 && Math.hypot(x - best[0], z - best[2]) > l.size * 0.16, taken, p.kind === 'ruin' ? 26 : 20)[0];
    spot ??= scatter(l, r, 1, (h, s) => h > dry && s < 0.6, taken, 14)[0];
    if (!spot) continue;
    const at = M.yaw(spot, turn);
    PROPS[p.kind](doc, marks, at, r, { name: p.name });
    part(doc, marks, `${p.name} marker`, { size: [2, 2, 2], at: [spot[0], spot[1] + 3, spot[2]], color: [255, 255, 255], solid: false, props: { Transparency: pv('float', 1), CanTouch: pv('bool', false), CanQuery: pv('bool', false) }, attrs: { Place: pv('string', p.name) }, tags: ['Landmark'] });
    if (p.chest) { const off: Record<string, Vec3> = { hut: [0, 2, 4], ruin: [0, 1.2, -2], tower: [0, 22.5, 3], dock: [0, 2.6, -28], campfire: [5, 0, 0] }; PROPS.chest(doc, marks, M.mul(at, M.at(off[p.kind]!)), r, { attrs: { Place: pv('string', p.name) } }); }
  }
  if (d.genre === 'survival') {
    const nature = doc.create('Folder', folder, { name: 'Resources' });
    for (const [kind, res] of Object.entries(d.resources)) {
      const high = res.model === 'crystal', rocky = res.model === 'rock';
      const spots = scatter(l, r, res.count, (h, s) => h > dry - (res.model === 'palm' ? 1 : 0) && s < (rocky || high ? 1.1 : 0.6) && (!high || h > l.height * 0.22), taken, high ? 9 : 7);
      if (spots.length < res.count) spots.push(...scatter(l, r, res.count - spots.length, (h, s) => h > dry && s < 1.3, taken, 5));
      for (const p of spots) PROPS[res.model](doc, nature, M.yaw([p[0], p[1] - 0.3, p[2]], r() * 6.28), r, { name: res.name, attrs: { Kind: pv('string', kind) }, tags: ['Resource'] });
    }
  } else {
    const nature = doc.create('Folder', folder, { name: 'Nature' }), kind = d.setting === 'island' ? 'palm' : d.setting === 'desert' ? 'cactus' : d.setting === 'snow' ? 'pine' : 'tree';
    for (const p of scatter(l, r, 34, (h, s) => h > dry && s < 0.7, taken, 9)) PROPS[kind](doc, nature, M.yaw([p[0], p[1] - 0.3, p[2]], r() * 6.28), r, {});
    for (const p of scatter(l, r, 14, (h, s) => h > dry && s < 1.1, taken, 7)) PROPS.rock(doc, nature, M.yaw([p[0], p[1] - 0.3, p[2]], r() * 6.28), r, {});
    const coins = doc.create('Folder', folder, { name: d.currency });
    for (const p of scatter(l, r, d.coins, (h, s) => h > dry && s < 0.8, taken, 6)) PROPS.coin(doc, coins, M.yaw(p, r() * 6.28), r, { name: 'Coin', attrs: { Worth: pv('double', r() > 0.9 ? 5 : 1) }, ...(r() > 0.9 ? { color: [120, 220, 255] as Vec3 } : {}) });
  }
  if (d.enemy) {
    const camps = doc.create('Folder', folder, { name: 'Enemy camps' }), far = l.size * 0.17;
    for (const p of scatter(l, r, d.enemy.count, (h, s, x, z) => h > dry && s < 0.6 && Math.hypot(x - best[0], z - best[2]) > far, taken, 12)) part(doc, camps, 'Camp', { size: [4, 1, 4], at: p, color: [160, 60, 60], solid: false, props: { Transparency: pv('float', 1), CanQuery: pv('bool', false) }, tags: ['EnemySpawn'] });
    const ss = svc(doc, 'ServerStorage'), old = doc.childNamed(ss, 'EnemyTemplate');
    if (old) doc.remove(old.id);
    const c = d.enemy.color, dark = (k: number): Vec3 => [c[0] * k, c[1] * k, c[2] * k];
    humanoid(doc, ss, 'EnemyTemplate', M.at([0, 200, 0]), { skin: c, shirt: dark(0.62), legs: dark(0.45), eyes: [255, 70, 50] });
  }
  if (d.enemy) { const sps = doc.children(svc(doc, 'StarterPlayer')).find((c) => c.cls === 'StarterPlayerScripts')?.id ?? doc.create('StarterPlayerScripts', svc(doc, 'StarterPlayer')); under(doc, sps, 'LocalScript', 'NpcMotion', { Source: source(luau('NpcMotion')) }); }
  return { folder, spawn };
}

/** A floating obstacle course: each stage ends on a checkpoint, and stages get harder. */
export function buildObby(doc: SceneDoc, d: GameDesign): Built {
  const ws = doc.service('Workspace')!.id, r = random(d.seed), folder = doc.create('Folder', ws, { name: 'World' });
  doc.setProps(terrainOf(doc).id, { StudioRVoxels: null, SmoothGrid: null, PhysicsGrid: null });
  const palette: Vec3[] = [[236, 94, 94], [244, 158, 66], [240, 205, 74], [104, 196, 110], [76, 176, 220], [124, 120, 230], [204, 104, 206]];
  let p: Vec3 = [0, 60, 0], heading = Math.PI;
  const dir = (): Vec3 => [Math.sin(heading), 0, Math.cos(heading)], step = (n: number, up = 0) => { const v = dir(); p = [p[0] + v[0] * n, p[1] + up, p[2] + v[2] * n]; };
  part(doc, folder, 'Start', { size: [26, 2, 26], at: [p[0], p[1] - 1, p[2]], color: [240, 240, 245], material: 'SmoothPlastic' });
  const spawn = spawnPad(doc, folder, p);
  PROPS.sign(doc, folder, M.yaw([p[0] - 9, p[1], p[2] - 9], 0), r, { text: d.title });
  step(13);
  for (let i = 1; i <= d.stages; i++) {
    const stage = doc.create('Folder', folder, { name: `Stage ${i}` }), color = palette[(i - 1) % palette.length]!, hard = Math.min(1, i / 14), kind = i === 1 ? 0 : Math.floor(r() * 5);
    const turned = () => M.yaw(p, heading), n = 4 + Math.floor(hard * 3);
    if (kind === 0) for (let k = 0; k < n; k++) { step(8.5 + hard * 2, r() * 2.2); const w = 5.5 - hard * 2; part(doc, stage, 'Step', { size: [w, 1.4, w], at: M.mul(turned(), M.at([(r() - 0.5) * 5, -0.7, 0])), color }); }
    else if (kind === 1) { step(3); const len = 34; for (const s of [-1, 1]) part(doc, stage, 'Beam', { size: [1.6 - hard * 0.5, 1.2, len], at: M.mul(turned(), M.at([s * 2.4, -0.6, len / 2])), color }); for (let k = 0; k < 3 + hard * 2; k++) part(doc, stage, 'Laser', { size: [9, 0.9, 0.9], at: M.mul(turned(), M.at([0, 0.8, 6 + k * (24 / (3 + hard * 2))])), color: [255, 50, 60], material: 'Neon', solid: false, tags: ['Hazard'] }); step(len); }
    else if (kind === 2) for (let k = 0; k < 3; k++) { step(12); const side = M.rotate(turned(), [12, 0, 0]); part(doc, stage, 'Moving platform', { size: [7 - hard * 2, 1.4, 7 - hard * 2], at: M.mul(turned(), M.at([-6, -0.7, 0])), color, attrs: { Travel: pv('Vector3', [side[0], 0, side[2]]), Seconds: pv('double', 3.4 - hard * 1.2 + k * 0.3) }, tags: ['Mover'] }); }
    else if (kind === 3) { step(12); part(doc, stage, 'Disc', { shape: 'Cylinder', size: [1.6, 24, 24], at: M.withPos(M.axisAngle([0, 0, 1], Math.PI / 2), [p[0], p[1] - 0.8, p[2]]), color }); part(doc, stage, 'Sweeper', { size: [22, 1.4, 1.2], at: [p[0], p[1] + 0.9, p[2]], color: [255, 60, 60], material: 'Neon', solid: false, attrs: { Speed: pv('double', 1.1 + hard * 1.2) }, tags: ['Spinner', 'Hazard'] }); step(12); }
    else { step(4); for (let k = 0; k < n + 1; k++) { step(4.4, 3.2); part(doc, stage, 'Stair', { size: [8 - hard * 2, 1, 3.6], at: M.mul(turned(), M.at([k % 2 ? 2 : -2, -0.5, 0])), color }); } step(2); }
    step(11, 0.5);
    part(doc, stage, 'Checkpoint', { size: [12, 1.6, 12], at: M.mul(turned(), M.at([0, -0.8, 0])), color: i === d.stages ? [255, 205, 60] : [250, 250, 252], material: 'Neon', attrs: { Stage: pv('double', i) }, tags: ['Checkpoint'] });
    part(doc, stage, 'Number', { size: [6, 3, 0.4], at: M.mul(turned(), M.at([0, 6, 5])), color, solid: false, props: { CanTouch: pv('bool', false) } });
    const plate = doc.children(stage).find((c) => c.name === 'Number')!, g = doc.create('SurfaceGui', plate.id, { props: { Face: pv('token', 5), CanvasSize: pv('Vector2', [300, 150]) } });
    doc.create('TextLabel', g, { props: { Size: udim2(1, 0, 1, 0), BackgroundTransparency: pv('float', 1), Text: pv('string', i === d.stages ? 'Finish' : String(i)), TextScaled: pv('bool', true), TextColor3: col([255, 255, 255]) } });
    step(6); if (i % 3 === 0) heading += (r() > 0.5 ? 1 : -1) * Math.PI / 2; if (i % 3 === 0) step(6);
  }
  doc.setProps(ws, { FallenPartsDestroyHeight: pv('float', 10) });
  return { folder, spawn };
}

/** The whole game in one go. The staged workflow in generate.ts calls the same pieces one at a time. */
export function buildGame(doc: SceneDoc, d: GameDesign) { const b = buildWorld(doc, d); addTools(doc, d); addSystems(doc, d); addHud(doc, d); return b; }
