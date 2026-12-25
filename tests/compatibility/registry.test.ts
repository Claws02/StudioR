// Writes docs/compatibility/registry.md and preview.md from the code itself, and fails when they are out of date.
// Refresh them with: npx vitest run tests/compatibility -u
import { expect, test } from 'vitest';
import members from '@/preview/members.json';
import { ancestry, classExists, classNames, isCreatable, isDeprecated, isService, propsOf, REFLECTION_VERSION } from '@/scene/reflection';
import { covered, insertable, type Level, supportOf } from '@/scene/compat';
import { play } from '../preview/play';
import { world } from '../preview/world';

const WORD: Record<Level, string> = { works: 'Works', partly: 'Partly', kept: 'Kept' };
test('the registry names only real classes and matches its document', async () => {
  for (const c of covered()) expect(classExists(c), c).toBe(true);
  const all = classNames(), use = insertable(all), of = (l: Level) => use.filter((c) => supportOf(c).level === l).sort(), saved = all.reduce((n, c) => n + propsOf(c).filter((p) => p.serializes).length, 0);
  const doc = `<!-- Written by tests/compatibility/registry.test.ts. Change src/scene/compat.ts, then run: npx vitest run tests/compatibility -u -->
# Compatibility registry

StudioR knows the ${all.length} classes and ${saved} saved properties of Roblox ${REFLECTION_VERSION}. **All of them are read, shown in Properties and written back**, and classes or properties newer than that are kept word for word. How that is tested: [serialization.md](serialization.md).

This page is about the rest: what you see in the editor and what happens in the play-test. It covers the ${use.length} classes you can insert that Roblox has not deprecated.

| | Classes | Meaning |
|---|---:|---|
| Works | ${of('works').length} | Shown and behaves as Roblox documents, checked by tests or by eye. Never the same as testing in Roblox |
| Partly | ${of('partly').length} | Shown or simulated with the gaps named below |
| Kept | ${of('kept').length} | Safe in the file and editable, with no effect here |

## Works

${of('works').map((c) => `- **${c}:** ${supportOf(c).note}`).join('\n')}

## Partly

${of('partly').map((c) => `- **${c}:** ${supportOf(c).note}`).join('\n')}

## Kept

${of('kept').filter((c) => /^Kept/.test(supportOf(c).note) && !supportOf(c).note.startsWith('Kept, editable')).map((c) => `- **${c}:** ${supportOf(c).note}`).join('\n')}

Also: ${of('kept').filter((c) => supportOf(c).note.startsWith('Kept, editable')).join(', ')}
`;
  await expect(doc).toMatchFileSnapshot('../../docs/compatibility/registry.md');
  expect(WORD.works).toBe('Works');
  expect(all.filter((c) => isCreatable(c) && !isService(c) && isDeprecated(c)).length).toBeGreaterThan(10);
});

test('the preview’s own list of emulated methods matches its document', async () => {
  const { s } = await play(world().doc, 0.05), have = s.coverage(), list = members as unknown as Record<string, [string[], string[]]>;
  const rows: [string, number, number, string[]][] = [], heads = ['Instance', 'Players', 'Player', 'Humanoid', 'Animator', 'AnimationTrack', 'BasePart', 'Model', 'Tool', 'Workspace', 'WorldRoot', 'Terrain', 'RunService', 'TweenService', 'Tween', 'UserInputService', 'ContextActionService', 'CollectionService', 'Debris', 'DataStoreService', 'GlobalDataStore', 'DataStore', 'OrderedDataStore', 'MemoryStoreService', 'MessagingService', 'HttpService', 'MarketplaceService', 'TeleportService', 'PathfindingService', 'Path', 'PhysicsService', 'SoundService', 'Sound', 'TextChatService', 'BadgeService', 'GuiService', 'GuiObject', 'RemoteEvent', 'RemoteFunction', 'BindableEvent', 'BindableFunction'];
  for (const c of heads) {
    if (!list[c]) continue;
    const real = list[c][0], done = real.filter((m) => [...ancestry(c)].some((a) => have.methods[a]?.includes(m)));
    if (real.length) rows.push([c, done.length, real.length, real.filter((m) => !done.includes(m))]);
  }
  const events = Object.entries(list).flatMap(([c, [, e]]) => e.map((x) => `${c}.${x}`)), fires = events.filter((e) => have.events.includes(e.split('.')[1]!));
  await expect(`<!-- Written by tests/compatibility/registry.test.ts. Refresh with: npx vitest run tests/compatibility -u -->
# What the play-test emulates

Play runs your scripts on Roblox's own open-source Luau VM, twice: once as the server and once as one player's device, with separate copies of the game and RemoteEvents between them. Everything around the VM is StudioR's work: instances, services, physics (Rapier), characters, interface and terrain. **It is an approximation, not the Roblox engine.**

- A method with no code behind it stops with "needs the Roblox engine and is not emulated in StudioR's preview", so a script never passes here by accident.
- An event that never fires says so once in Output. ${fires.length} of ${events.length} documented events can fire.
- One player, no network delay beyond one frame, no lag compensation, no streaming.
- Data stores are real within a project on this device, and separate from the ones on Roblox.
- Purchases, badges, teleports, text filtering and web requests answer without contacting anyone, or explain that they need Roblox.
- Physics uses the same gravity, density, friction and bounce numbers, but a different solver: stacks, vehicles and fast parts will behave differently.
- The player is the plain R15 body joined with Motor6Ds. New places on Roblox use AnimationConstraints for player characters (StarterPlayer.AvatarJointUpgrade), so find joints by both classes, as the bundled Clips module does.

For the real engine without Studio, use **Publish > Check it in the real engine**, or publish the place privately and open it in the Roblox app. See [limits](../limits/README.md#5-testing-in-the-real-engine).

| Class | Methods emulated | Not emulated |
|---|---:|---|
${rows.map(([c, a, b, no]) => `| ${c} | ${a} of ${b} | ${no.length > 24 ? `${no.slice(0, 24).join(', ')} and ${no.length - 24} more` : no.join(', ') || 'None missing'} |`).join('\n')}
`).toMatchFileSnapshot('../../docs/compatibility/preview.md');
});
