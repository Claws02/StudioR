import { SceneDoc } from './doc';
import { type CFrameArray, pv, type Props, type Vec3 } from './values/types';

const cf = (p: Vec3): CFrameArray => [p[0], p[1], p[2], 1, 0, 0, 0, 1, 0, 0, 0, 1];

/** The services a new Roblox place has. */
export function addServices(doc: SceneDoc) {
  const make = (cls: string, parent = 'root', props: Props = {}) => doc.service(cls) && parent === 'root' ? doc.service(cls)!.id : doc.create(cls, parent, { props });
  const ws = make('Workspace', 'root', { Gravity: pv('float', 196.2) });
  if (!doc.children(ws).some((c) => c.cls === 'Camera')) doc.create('Camera', ws, { props: { CFrame: pv('CFrame', cf([0, 20, 40])) } });
  if (!doc.children(ws).some((c) => c.cls === 'Terrain')) doc.create('Terrain', ws, { props: { Anchored: pv('bool', true) } });
  for (const c of ['Players', 'Lighting', 'ReplicatedFirst', 'ReplicatedStorage', 'ServerScriptService', 'ServerStorage', 'StarterGui', 'StarterPack']) make(c);
  const sp = make('StarterPlayer');
  for (const c of ['StarterPlayerScripts', 'StarterCharacterScripts']) if (!doc.children(sp).some((k) => k.cls === c)) doc.create(c, sp);
  for (const c of ['Teams', 'SoundService', 'TextChatService']) make(c);
}

/** Studio's Baseplate: a floor, a spawn and afternoon light. */
export function newPlace(name: string, baseplate = true): SceneDoc {
  const doc = new SceneDoc();
  doc.meta.name = name;
  doc.transact('New place', () => {
    addServices(doc);
    const l = doc.service('Lighting')!.id;
    doc.setProps(l, { Ambient: pv('Color3', [0.27, 0.27, 0.27]), OutdoorAmbient: pv('Color3', [0.5, 0.5, 0.5]), Brightness: pv('float', 3), ClockTime: pv('float', 14.5), GlobalShadows: pv('bool', true), EnvironmentDiffuseScale: pv('float', 1), EnvironmentSpecularScale: pv('float', 1) });
    doc.create('Sky', l);
    doc.create('Atmosphere', l, { props: { Density: pv('float', 0.3), Offset: pv('float', 0.25), Color: pv('Color3', [0.78, 0.78, 0.78]) } });
    if (baseplate) {
      const ws = doc.service('Workspace')!.id;
      doc.create('Part', ws, { name: 'Baseplate', props: { Size: pv('Vector3', [512, 16, 512]), CFrame: pv('CFrame', cf([0, -8, 0])), Anchored: pv('bool', true), Locked: pv('bool', true), Color: pv('Color3uint8', [91, 154, 76]), Material: pv('token', 1280), TopSurface: pv('token', 0), BottomSurface: pv('token', 0) } });
      doc.create('SpawnLocation', ws, { props: { Size: pv('Vector3', [12, 1, 12]), CFrame: pv('CFrame', cf([0, 0.5, 0])), Anchored: pv('bool', true), Neutral: pv('bool', true), Color: pv('Color3uint8', [99, 111, 125]), Material: pv('token', 272), TopSurface: pv('token', 0), BottomSurface: pv('token', 0) } });
    }
  });
  return doc;
}
