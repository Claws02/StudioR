import { source } from '@/ai/kits/build';
import { luau } from '@/ai/kits/game';
import { clipFolder } from '@/scene/anim/clip';
import type { SceneDoc } from '@/scene/doc';
import { pv } from '@/scene/values/types';

/** Puts the two small scripts that play clips into the game, once. */
export function installPlayer(doc: SceneDoc) {
  const rs = doc.service('ReplicatedStorage')?.id ?? doc.create('ReplicatedStorage', 'root'), sp = doc.service('StarterPlayer')?.id ?? doc.create('StarterPlayer', 'root');
  const sps = doc.children(sp).find((c) => c.cls === 'StarterPlayerScripts')?.id ?? doc.create('StarterPlayerScripts', sp);
  if (!doc.children(rs).some((c) => c.name === 'Clips')) doc.create('ModuleScript', rs, { name: 'Clips', props: { Source: source(luau('Clips')) } });
  if (!doc.children(sps).some((c) => c.name === 'PlayClips')) doc.create('LocalScript', sps, { name: 'PlayClips', props: { Source: source(luau('PlayClips')) } });
  clipFolder(doc);
}
/** Chooses the clip a model, or every player, uses while walking or standing. */
export function useClip(doc: SceneDoc, clip: string, when: 'WalkClip' | 'IdleClip', who: { model: string } | 'players') {
  doc.transact('Use animation', () => {
    installPlayer(doc);
    const n = doc.need(clip), folder = clipFolder(doc), to = who === 'players' ? folder : who.model;
    if (n.parent !== folder) doc.move(clip, folder);
    doc.setAttrs(to, { [when]: pv('string', n.name) });
    if (who !== 'players') { const m = doc.need(to); if (!m.tags.includes('Animated')) doc.setTags(to, [...m.tags, 'Animated']); }
  });
}
