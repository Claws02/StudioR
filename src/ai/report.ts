import type { SceneDoc } from '@/scene/doc';
import { classExists, isA, isCreatable, isDeprecated, isService, propInfo } from '@/scene/reflection';
import { VOXEL_PROP } from '@/scene/terrain/voxels';
import { isScript, sourceOf } from '@/scripting/project';

export interface CompatReport {
  instances: number;
  classes: Record<string, number>;
  /** Things that will not work in Roblox until someone fixes them. */
  blockers: string[];
  /** Things to know: carried over, but different, or needing an upload. */
  notes: string[];
  /** What only the real Roblox engine can confirm. */
  unverified: string[];
}
const count = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
/** Checks a project against what Roblox accepts. It reads only the project: nothing here runs in Roblox. */
export function compatibility(doc: SceneDoc): CompatReport {
  const classes = new Map<string, number>(), blockers: string[] = [], notes: string[] = [], old = new Map<string, number>(), local = new Map<string, number>(), unknown = new Map<string, number>(), assets = new Set<string>();
  let parts = 0, loose = 0, spawns = 0, api = 0, http = 0, market = 0, emptyRefs = 0;
  for (const n of doc.all()) {
    if (!n.parent) continue;
    count(classes, n.cls);
    if (!classExists(n.cls)) { count(unknown, n.cls); continue; }
    if (isDeprecated(n.cls)) count(old, n.cls);
    if (isService(n.cls) && doc.need(n.parent).cls !== 'DataModel') blockers.push(`${doc.path(n.id)}: a ${n.cls} service must sit directly under the game`);
    if (!isCreatable(n.cls) && !isService(n.cls) && !['Terrain', 'StarterPlayerScripts', 'StarterCharacterScripts', 'Camera'].includes(n.cls) && doc.need(n.parent).cls === 'DataModel') continue;
    if (isA(n.cls, 'BasePart') && n.cls !== 'Terrain') {
      parts++;
      if (n.props.Anchored?.v !== true) loose++;
      const s = doc.prop(n.id, 'Size')?.v as number[] | undefined;
      if (s?.some((x) => x > 2048)) blockers.push(`${doc.path(n.id)}: Roblox parts are at most 2048 studs long`);
      if (n.cls === 'SpawnLocation') spawns++;
    }
    for (const [k, v] of Object.entries(n.props)) {
      if (v.t === 'Ref' && v.v && !doc.has(v.v)) blockers.push(`${doc.path(n.id)}.${k} points at something that no longer exists`);
      const uri = v.t === 'ContentId' ? v.v : v.t === 'Content' && v.v && 'uri' in v.v ? v.v.uri : '';
      if (uri.startsWith('studior://')) count(local, uri); else if (/^rbxassetid:\/\/\d+/.test(uri)) assets.add(uri);
      if (v.t === 'RawXml') notes.push(`${doc.path(n.id)}.${k}: a value newer than StudioR, kept word for word`);
      else if (k !== VOXEL_PROP && !propInfo(n.cls, k) && classExists(n.cls)) count(unknown, `${n.cls}.${k}`);
    }
    if ((isA(n.cls, 'JointInstance') || n.cls === 'WeldConstraint') && (!n.props.Part0?.v || !n.props.Part1?.v)) emptyRefs++;
    if (isA(n.cls, 'Constraint') && (!n.props.Attachment0?.v || !n.props.Attachment1?.v)) emptyRefs++;
    if (isScript(n.cls)) {
      const src = sourceOf(doc, n.id), where = doc.path(n.id);
      if (/DataStoreService/.test(src)) api++;
      if (/HttpService/.test(src) && /(GetAsync|PostAsync|RequestAsync)/.test(src)) http++;
      if (/MarketplaceService/.test(src)) market++;
      if (n.cls === 'LocalScript' && /^(ServerScriptService|ServerStorage|Workspace|ReplicatedStorage)\b/.test(where)) blockers.push(`${where}: a LocalScript never runs there`);
      if (n.cls === 'Script' && /^(StarterGui|StarterPlayer|ReplicatedStorage)\b/.test(where) && (n.props.RunContext?.v ?? 0) === 0) blockers.push(`${where}: a server Script does not run there`);
      if (/\b(loadstring)\s*\(/.test(src)) notes.push(`${where} uses loadstring, which Roblox turns off by default`);
      if (/\b(wait|spawn|delay)\s*\(/.test(src.replace(/[.:]\s*(wait|spawn|delay)/g, ''))) notes.push(`${where} uses wait, spawn or delay. Roblox replaced them with task.wait, task.spawn and task.delay`);
      if (src.length > 199999) blockers.push(`${where} is longer than the 200,000 characters Roblox allows`);
    }
  }
  if (!spawns) blockers.push('There is no SpawnLocation, so players would appear at the centre of the world');
  if (emptyRefs) notes.push(`${emptyRefs} joints or constraints are missing a part or attachment and will do nothing`);
  if (loose > 0) notes.push(`${loose} of ${parts} parts are not anchored and will fall if nothing holds them`);
  if (parts > 10000) notes.push(`${parts} parts is a lot for phones. Under 10,000 is a common target (a rule of thumb, not a Roblox limit)`);
  if (local.size) notes.push(`${local.size} pictures are only on this device. Publishing uploads them first`);
  if (assets.size) notes.push(`${assets.size} Roblox assets are used by id. They show in Roblox if your account may use them, and as a plain surface here`);
  for (const [c, n] of old) notes.push(`${n} × ${c}: deprecated, still works`);
  for (const [c, n] of unknown) notes.push(`${n} × ${c}: newer than StudioR's class list, exported unchanged`);
  const ws = doc.service('Workspace'), ter = ws && doc.children(ws.id).find((c) => c.cls === 'Terrain');
  if (ter?.props[VOXEL_PROP]) notes.push('Terrain is exported as a script that builds it when the game starts, because Roblox does not document its terrain file format');
  if (api) notes.push('Saving uses data stores, which work only after the place is published');
  if (http) notes.push('Web requests need "Allow HTTP Requests" turned on in the experience settings');
  if (market) notes.push('Purchases need products set up on the Roblox Creator Dashboard');
  return { instances: doc.size, classes: Object.fromEntries([...classes].sort((a, b) => b[1] - a[1])), blockers, notes, unverified: ['How physics, lighting and character movement feel', 'Performance with many players', 'Data stores, purchases, chat filtering and anything else that lives on Roblox\'s servers'] };
}
