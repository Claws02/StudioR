import type { PropKind } from './kits/build';

/** The plan for a game: everything the builder needs, as plain data. An AI model or the built-in designer fills it in. */
export interface Resource { name: string; model: PropKind; item: string; action: string; amount: number; hits: number; hold: number; regrow: number; xp: number; tool?: string; count: number }
export interface Recipe { cost: Record<string, number>; xp: number; level?: number; fire?: boolean; tool?: boolean; damage?: number; place?: 'Campfire' }
export interface Enemy { name: string; health: number; damage: number; speed: number; sight: number; count: number; drop: string; color: [number, number, number] }
export interface Place { name: string; kind: 'hut' | 'ruin' | 'tower' | 'dock' | 'campfire'; chest: boolean }
export interface GameDesign {
  title: string;
  summary: string;
  genre: 'survival' | 'obby' | 'collector';
  setting: 'island' | 'hills' | 'desert' | 'snow' | 'sky';
  size: number;
  height: number;
  seed: number;
  clock: number;
  goal: string;
  hunger: boolean;
  weather: boolean;
  resources: Record<string, Resource>;
  recipes: Record<string, Recipe>;
  food: Record<string, number>;
  enemy: Enemy | null;
  places: Place[];
  /** Obby */
  stages: number;
  /** Collector */
  coins: number;
  currency: string;
  upgrades: Record<string, { price: number; growth: number; max: number }>;
  /** Asked for, but not something a ready-made system covers. Reported, never dropped quietly. */
  notCovered: string[];
}

const has = (t: string, ...w: string[]) => w.some((x) => new RegExp(`\\b${x}`, 'i').test(t));
const pick = <T>(list: readonly T[], n: number) => list[n % list.length]!;
export function hashText(s: string) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

/** Turns a description into a plan with word rules only. No AI model is involved, and the app says so. */
export function designFromText(text: string): GameDesign {
  const seed = hashText(text.trim().toLowerCase()) % 9000 + 1, t = text;
  const setting: GameDesign['setting'] = has(t, 'desert', 'dune', 'canyon', 'egypt') ? 'desert' : has(t, 'snow', 'ice', 'arctic', 'winter', 'frozen', 'tundra') ? 'snow' : has(t, 'sky', 'space', 'cloud', 'floating') ? 'sky' : has(t, 'island', 'tropical', 'beach', 'ocean', 'pirate', 'shipwreck') ? 'island' : has(t, 'forest', 'hill', 'mountain', 'valley', 'woods') ? 'hills' : 'island';
  const survival = has(t, 'surviv', 'craft', 'gather', 'hunger', 'hostile', 'zombie', 'monster', 'wilderness'), obby = has(t, 'obby', 'obstacle', 'parkour', 'platformer', 'jumping', 'tower of'), collector = has(t, 'coin', 'collect', 'simulator', 'tycoon', 'upgrade', 'clicker');
  const genre: GameDesign['genre'] = obby && !survival ? 'obby' : collector && !survival ? 'collector' : 'survival';
  const num = (re: RegExp, d: number, lo: number, hi: number) => { const m = re.exec(t); return Math.max(lo, Math.min(hi, m ? Number(m[1]) : d)); };
  const named = /(?:called|named|titled)\s+["“']?([^"”'.,\n]{2,40})/i.exec(t)?.[1]?.trim();
  const noEnemy = has(t, 'peaceful', 'no enem', 'no monster', 'friendly', 'cozy', 'relax');
  const wood: PropKind = setting === 'island' ? 'palm' : setting === 'desert' ? 'cactus' : setting === 'snow' ? 'pine' : 'tree';
  const woodName = { palm: 'Palm', cactus: 'Cactus', pine: 'Pine', tree: 'Tree' }[wood as 'palm'], small = setting === 'desert' ? 'Prickly pear' : setting === 'island' ? 'Coconut' : 'Berry';
  const enemyName = has(t, 'zombie') ? 'Zombie' : has(t, 'skeleton', 'pirate') ? 'Skeleton' : has(t, 'robot', 'alien') ? 'Drone' : setting === 'snow' ? 'Frost walker' : setting === 'desert' ? 'Sand stalker' : 'Jungle prowler';
  const covered = /surviv|craft|gather|hunger|weather|storm|day|night|hostile|npc|enem|monster|zombie|skeleton|explor|progress|level|obby|obstacle|checkpoint|coin|collect|shop|upgrade|island|desert|snow|forest/i;
  const features = [...t.matchAll(/\b(?:with|and|including|featuring|,)\s+(?:an?\s+|the\s+)?([a-z][a-z \-]{3,40}?)(?=,|\.|;|\band\b|$)/gi)].map((m) => m[1]!.trim());
  const wanted: [string, RegExp][] = [['Multiplayer teams', /\bteams?\b|\bpvp\b/i], ['Pets', /\bpets?\b/i], ['Vehicles', /\bcars?\b|\bvehicles?\b|\bracing\b|\bboats? you can (drive|sail)/i], ['Quests', /\bquests?\b|\bmissions?\b/i], ['Building your own base', /\bbuild(ing)? (your|a|their) (own )?(base|house|home|shelter)/i], ['Fishing', /\bfish(ing)?\b/i], ['Farming', /\bfarm(ing)?\b/i], ['Paid items', /\brobux\b|\bgame ?pass|\bmonetiz/i], ['Bosses', /\bboss(es)?\b/i], ['Swimming underwater', /\bdiv(e|ing)\b|\bunderwater\b/i]];
  const titleSeed = genre === 'obby' ? ['Skyline Obby', 'Leap of Legends', 'Tower Dash'] : genre === 'collector' ? ['Coin Rush', 'Treasure Trail', 'Golden Grove'] : { island: ['Castaway Shores', 'Driftwood Island', 'Palm Hollow'], hills: ['Wildwood', 'Hollow Pines', 'Greenfall'], desert: ['Sunscorch', 'Dune Drifters', 'Last Oasis'], snow: ['Frostbound', 'White Pass', 'Northern Camp'], sky: ['Cloudbreak', 'Skyward', 'High Isles'] }[setting];
  return {
    title: named ?? pick(titleSeed, seed), genre, setting: genre === 'obby' ? 'sky' : setting === 'sky' ? 'hills' : setting, seed, size: has(t, 'huge', 'large', 'big') ? 512 : has(t, 'small', 'tiny') ? 224 : 352, height: setting === 'desert' ? 40 : 64, clock: has(t, 'sunset') ? 17.6 : has(t, 'night') ? 20 : 10,
    summary: text.trim().slice(0, 400),
    goal: genre === 'obby' ? 'Reach the last checkpoint.' : genre === 'collector' ? 'Collect coins and buy every upgrade.' : 'Stay alive, craft better tools and find every landmark.',
    hunger: genre === 'survival', weather: genre === 'survival' || has(t, 'weather', 'rain', 'storm', 'day'),
    resources: genre !== 'survival' ? {} : {
      Wood: { name: woodName, model: wood, item: 'Wood', action: 'Chop', amount: 2, hits: 3, hold: 0.6, regrow: 45, xp: 4, tool: 'Axe', count: 26 },
      Stone: { name: 'Rock', model: 'rock', item: 'Stone', action: 'Mine', amount: 2, hits: 3, hold: 0.8, regrow: 60, xp: 5, tool: 'Pickaxe', count: 16 },
      Berries: { name: `${small} bush`, model: 'bush', item: small, action: 'Pick', amount: 2, hits: 2, hold: 0.3, regrow: 35, xp: 3, count: 16 },
      Crystal: { name: 'Crystal', model: 'crystal', item: 'Crystal', action: 'Break', amount: 1, hits: 2, hold: 1.2, regrow: 120, xp: 15, count: 5 },
    },
    recipes: genre !== 'survival' ? {} : {
      Axe: { cost: { Wood: 6, Stone: 4 }, xp: 15, tool: true, damage: 18 }, Pickaxe: { cost: { Wood: 5, Stone: 6 }, xp: 15, tool: true, damage: 14 }, Campfire: { cost: { Wood: 8, Stone: 4 }, xp: 10, place: 'Campfire' },
      Spear: { cost: { Wood: 6, Stone: 5, ...(noEnemy ? {} : { Hide: 1 }) }, xp: 25, level: 2, tool: true, damage: 34 }, Stew: { cost: { [small]: 4, Wood: 1 }, xp: 12, fire: true }, 'Crystal blade': { cost: { Wood: 8, Crystal: 4 }, xp: 60, level: 4, tool: true, damage: 60 },
    },
    food: genre !== 'survival' ? {} : { [small]: 14, Stew: 55 },
    enemy: genre !== 'survival' || noEnemy ? null : { name: enemyName, health: 70, damage: 12, speed: 11, sight: 46, count: 7, drop: 'Hide', color: has(t, 'zombie') ? [98, 138, 84] : has(t, 'skeleton', 'pirate') ? [226, 222, 206] : setting === 'snow' ? [168, 202, 226] : setting === 'desert' ? [178, 128, 78] : [84, 62, 92] },
    places: genre === 'obby' ? [] : genre === 'collector' ? [{ name: 'Lookout tower', kind: 'tower', chest: false }, { name: 'Old ruins', kind: 'ruin', chest: false }] : [{ name: 'Starter camp', kind: 'campfire', chest: false }, { name: 'Abandoned hut', kind: 'hut', chest: true }, { name: 'Sunken ruins', kind: 'ruin', chest: true }, { name: 'Lookout tower', kind: 'tower', chest: true }, ...(setting === 'island' ? [{ name: 'Old dock', kind: 'dock' as const, chest: false }] : [])],
    stages: num(/(\d+)\s*(?:stages?|levels?|checkpoints?)/i, 10, 3, 40), coins: num(/(\d+)\s*coins?/i, 60, 10, 300), currency: has(t, 'gem') ? 'Gems' : has(t, 'star') ? 'Stars' : 'Coins',
    upgrades: genre !== 'collector' ? {} : { Speed: { price: 15, growth: 1.7, max: 6 }, Jump: { price: 20, growth: 1.8, max: 5 }, 'Coin value': { price: 40, growth: 2.2, max: 5 } },
    notCovered: [...new Set([...wanted.filter(([, re]) => re.test(t)).map(([n]) => n), ...features.filter((f) => f.split(' ').length <= 4 && !covered.test(f) && /ing$|s$/.test(f) && !wanted.some(([, re]) => re.test(f)) && !/^(it|they|there|players?|lots?)/i.test(f)).slice(0, 4)])],
  };
}

type Check = [ok: boolean, why: string];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Checks a plan written by a model against `base`, fixing what can be fixed. Returns what it had to change. */
export function mergeDesign(base: GameDesign, raw: unknown): { design: GameDesign; notes: string[] } {
  const notes: string[] = [], d = structuredClone(base);
  if (!isObj(raw)) return { design: d, notes: ['The plan was not a JSON object, so the built-in plan was used.'] };
  const text = (k: 'title' | 'summary' | 'goal' | 'currency', max: number) => { const v = raw[k]; if (typeof v === 'string' && v.trim()) d[k] = v.trim().slice(0, max); else if (v !== undefined) notes.push(`${k} was not text`); };
  text('title', 50); text('summary', 600); text('goal', 160); text('currency', 16);
  const choice = <K extends 'genre' | 'setting'>(k: K, list: readonly GameDesign[K][]) => { const v = raw[k]; if (list.includes(v as GameDesign[K])) d[k] = v as GameDesign[K]; else if (v !== undefined) notes.push(`${k} "${String(v)}" is not one of ${list.join(', ')}`); };
  const before = d.genre;
  choice('genre', ['survival', 'obby', 'collector']); choice('setting', ['island', 'hills', 'desert', 'snow', 'sky']);
  if (d.genre !== before) { const words = { survival: 'survival', obby: 'obby', collector: 'collect coins' }[d.genre], alt = designFromText(`${words} ${d.setting}`); Object.assign(d, { resources: alt.resources, recipes: alt.recipes, food: alt.food, enemy: alt.enemy, places: alt.places, upgrades: alt.upgrades, hunger: alt.hunger }); }
  const number = (o: Record<string, unknown>, k: string, lo: number, hi: number, now: number, where = k) => { const v = o[k]; if (v === undefined) return now; const n = Number(v); if (!Number.isFinite(n)) { notes.push(`${where} was not a number`); return now; } if (n < lo || n > hi) notes.push(`${where} ${n} was brought into ${lo} to ${hi}`); return Math.max(lo, Math.min(hi, n)); };
  d.size = Math.round(number(raw, 'size', 160, 640, d.size) / 32) * 32; d.height = number(raw, 'height', 8, 140, d.height); d.clock = number(raw, 'clock', 0, 24, d.clock); d.stages = Math.round(number(raw, 'stages', 3, 40, d.stages)); d.coins = Math.round(number(raw, 'coins', 10, 300, d.coins)); d.seed = Math.round(number(raw, 'seed', 1, 99999, d.seed));
  for (const k of ['hunger', 'weather'] as const) if (typeof raw[k] === 'boolean') d[k] = raw[k];
  const name = (s: string) => s.replace(/[^\w \-']/g, '').trim().slice(0, 28);
  const MODELS = ['palm', 'tree', 'pine', 'cactus', 'rock', 'bush', 'crystal'];
  if (isObj(raw.resources) && d.genre === 'survival') {
    const out: GameDesign['resources'] = {};
    for (const [k, v] of Object.entries(raw.resources).slice(0, 8)) {
      if (!isObj(v) || typeof v.item !== 'string' || !name(k)) { notes.push(`Resource ${k} was left out: it needs an item`); continue; }
      const model = MODELS.includes(String(v.model)) ? (v.model as PropKind) : (notes.push(`Resource ${k}: no model "${String(v.model)}", a rock is used`), 'rock');
      out[name(k)] = { name: name(String(v.name ?? k)), model, item: name(v.item), action: name(String(v.action ?? 'Collect')), amount: number(v, 'amount', 1, 20, 2, `${k} amount`), hits: number(v, 'hits', 1, 20, 3, `${k} hits`), hold: number(v, 'hold', 0, 5, 0.5, `${k} hold`), regrow: number(v, 'regrow', 5, 600, 45, `${k} regrow`), xp: number(v, 'xp', 0, 200, 4, `${k} xp`), count: Math.round(number(v, 'count', 1, 60, 14, `${k} count`)), ...(typeof v.tool === 'string' ? { tool: name(v.tool) } : {}) };
    }
    if (Object.keys(out).length) d.resources = out;
  }
  const costs = (v: unknown) => (isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, n]) => [name(k), Math.round(Number(n))] as const).filter(([k, n]) => k && n > 0 && n < 1000)) : {});
  if (isObj(raw.recipes) && d.genre === 'survival') {
    const out: GameDesign['recipes'] = {};
    for (const [k, v] of Object.entries(raw.recipes).slice(0, 16)) {
      const cost = isObj(v) ? costs(v.cost) : {};
      if (!isObj(v) || !Object.keys(cost).length || !name(k)) { notes.push(`Recipe ${k} was left out: it needs a cost`); continue; }
      out[name(k)] = { cost, xp: number(v, 'xp', 0, 500, 10, `${k} xp`), ...(v.level !== undefined ? { level: Math.round(number(v, 'level', 1, 50, 1, `${k} level`)) } : {}), ...(v.fire === true ? { fire: true } : {}), ...(v.tool === true ? { tool: true } : {}), ...(v.damage !== undefined ? { damage: number(v, 'damage', 0, 500, 10, `${k} damage`) } : {}), ...(v.place === 'Campfire' ? { place: 'Campfire' as const } : {}) };
    }
    if (Object.keys(out).length) d.recipes = out;
  }
  if (isObj(raw.food)) d.food = Object.fromEntries(Object.entries(costs(raw.food)).map(([k, n]) => [k, Math.min(100, n)]));
  if (raw.enemy === null) d.enemy = null;
  else if (isObj(raw.enemy) && d.genre === 'survival') { const e = raw.enemy, b = base.enemy ?? { name: 'Prowler', health: 70, damage: 12, speed: 11, sight: 46, count: 6, drop: 'Hide', color: [90, 70, 90] as [number, number, number] }; const c = Array.isArray(e.color) && e.color.length === 3 && e.color.every((x) => Number.isFinite(x)) ? (e.color.map((x: number) => Math.max(0, Math.min(255, x))) as [number, number, number]) : b.color; d.enemy = { name: name(String(e.name ?? b.name)) || b.name, health: number(e, 'health', 1, 5000, b.health, 'enemy health'), damage: number(e, 'damage', 0, 100, b.damage, 'enemy damage'), speed: number(e, 'speed', 2, 40, b.speed, 'enemy speed'), sight: number(e, 'sight', 5, 200, b.sight, 'enemy sight'), count: Math.round(number(e, 'count', 1, 24, b.count, 'enemy count')), drop: name(String(e.drop ?? b.drop)) || b.drop, color: c }; }
  if (Array.isArray(raw.places)) { const kinds = ['hut', 'ruin', 'tower', 'dock', 'campfire']; const out = raw.places.filter(isObj).slice(0, 8).filter((p) => kinds.includes(String(p.kind)) || (notes.push(`Place "${String(p.name)}" was left out: no kind "${String(p.kind)}"`), false)).map((p) => ({ name: name(String(p.name ?? p.kind)) || String(p.kind), kind: p.kind as 'hut', chest: p.chest === true })); if (out.length) d.places = out; }
  if (isObj(raw.upgrades) && d.genre === 'collector') { const out: GameDesign['upgrades'] = {}; for (const k of ['Speed', 'Jump', 'Coin value']) { const v = raw.upgrades[k]; if (isObj(v)) out[k] = { price: number(v, 'price', 1, 1e6, 20, k), growth: number(v, 'growth', 1, 10, 1.8, k), max: Math.round(number(v, 'max', 1, 100, 5, k)) }; } for (const k of Object.keys(raw.upgrades)) if (!(k in out)) notes.push(`Upgrade "${k}" needs its own script, so it is listed as not covered`), d.notCovered.push(k); if (Object.keys(out).length) d.upgrades = out; }
  return { design: d, notes: [...notes, ...repair(d)] };
}
/** A plan can be valid and still impossible to play: a recipe may need something nobody can get. */
export function repair(d: GameDesign): string[] {
  const notes: string[] = [];
  if (d.genre !== 'survival') return notes;
  for (let again = true; again;) {
    again = false;
    const can = new Set([...Object.values(d.resources).map((r) => r.item), ...Object.keys(d.recipes).filter((k) => !d.recipes[k]!.place), ...(d.enemy ? [d.enemy.drop] : [])]);
    for (const [k, r] of Object.entries(d.recipes)) for (const c of Object.keys(r.cost)) if (!can.has(c) || c === k) { delete r.cost[c]; notes.push(`${k} needed ${c}, which nothing gives. That cost was removed.`); if (!Object.keys(r.cost).length) { delete d.recipes[k]; notes.push(`${k} was left with no cost, so it was removed.`); again = true; } }
    for (const f of Object.keys(d.food)) if (!can.has(f)) { delete d.food[f]; notes.push(`${f} was food, but nothing gives it.`); }
  }
  if (d.hunger && !Object.keys(d.food).length) { const item = Object.values(d.resources).find((r) => r.model === 'bush')?.item; if (item) { d.food[item] = 14; notes.push(`Nothing could be eaten, so ${item} is now food.`); } else { d.hunger = false; notes.push('Hunger was turned off because nothing can be eaten.'); } }
  return notes;
}
export function checkDesign(d: GameDesign): string[] {
  const rules: Check[] = [[!!d.title, 'It has a name'], [d.genre !== 'survival' || Object.keys(d.resources).length > 0, 'Survival games need something to gather'], [d.genre !== 'survival' || Object.keys(d.recipes).length > 0, 'Survival games need something to craft']];
  return rules.filter(([ok]) => !ok).map(([, why]) => why);
}
