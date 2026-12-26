import { expect, test } from 'vitest';
import { designFromText, mergeDesign } from '@/ai/design';
import { generateGame, STEPS, type StepState } from '@/ai/generate';
import { openAiProvider } from '@/ai/providers/http';
import { newPlace } from '@/scene/template';
import { context } from './context';
import { mockAi } from './mock';

const ASK = 'Create a multiplayer survival game on a mysterious tropical island. Include resource gathering, crafting, hunger, weather, hostile NPCs, exploration, and player progression.';

test('the example request becomes a playable island with no AI model, through all fifteen steps', async () => {
  const doc = newPlace('T'), { ctx, saved } = context(doc);
  let last: StepState[] = [];
  const r = await generateGame(ASK, { ctx, team: null, onStep: (s) => (last = s) });
  expect(last.map((s) => s.title)).toEqual([...STEPS]);
  expect(last.slice(0, 14).every((s) => s.state === 'done' && s.note)).toBe(true);
  expect(last[14]).toMatchObject({ state: 'waiting', note: expect.stringContaining('Nothing is published') });
  expect(saved).toEqual(['Before generating a game']);
  expect(r.design).toMatchObject({ genre: 'survival', setting: 'island', hunger: true, weather: true });
  expect(r.missing).toEqual([]);
  expect(r.scripts).toEqual([]);
  expect(r.play).toMatchObject({ errors: [], grounded: true });
  expect(r.compat.blockers).toEqual([]);
  expect(r.file!.bytes).toBeGreaterThan(50000);
  for (const w of ['Core loop', 'Crafting', 'Playing together', 'Saving', 'Milestones']) expect(r.document).toContain(w);
  expect(last[10]!.note).toContain('Not tested in Roblox itself');
}, 60000);

test('what no ready-made system covers is reported, not dropped', async () => {
  expect(designFromText('A survival island with pets, fishing and boss fights').notCovered).toEqual(['Pets', 'Fishing', 'Bosses']);
  expect(designFromText('An obby called "Moon Jump" with 5 stages')).toMatchObject({ title: 'Moon Jump', genre: 'obby', stages: 5 });
});

test('a plan from a model is checked and repaired before anything is built', () => {
  const base = designFromText(ASK);
  const { design, notes } = mergeDesign(base, { title: 'Lost Lagoon', size: 9000, genre: 'chess', resources: { Shell: { item: 'Shell', model: 'seashell', count: 9 }, Bad: {} }, recipes: { Knife: { cost: { Shell: 3 }, tool: true, damage: 15 }, Sword: { cost: { Unobtainium: 2 } } }, enemy: { name: 'Crab King', health: -5, count: 3, drop: 'Claw' } });
  expect(design).toMatchObject({ title: 'Lost Lagoon', genre: 'survival', size: 640 });
  expect(Object.keys(design.resources)).toEqual(['Shell']);
  expect(Object.keys(design.recipes)).toEqual(['Knife']);
  expect(design.enemy).toMatchObject({ name: 'Crab King', health: 1, drop: 'Claw' });
  expect(notes.join('\n')).toMatch(/chess[\s\S]*Unobtainium/);
  expect(design.hunger).toBe(false);
  expect(mergeDesign(base, 'hello').notes[0]).toContain('not a JSON object');
});

test('with a model: it designs, and the systems agent adds what is missing', async () => {
  const doc = newPlace('T'), { ctx } = context(doc);
  const ai = await mockAi([
    { text: 'Here you go: {"title": "Tidewild", "enemy": {"name": "Reef Stalker", "count": 4}}' },
    { calls: [['create_script', { name: 'Fishing', source: '--!strict\nprint("fishing is ready")\n' }]] },
    { text: 'Fishing works at the dock.' },
  ]);
  const member = { provider: openAiProvider({ name: 'Mock', url: ai.url }), model: 'big', mode: 'native' as const, context: 32000 };
  const r = await generateGame('A tropical island survival game with crafting and fishing', { ctx, team: { get: () => member }, onStep: () => {} });
  await ai.close();
  expect(r.design).toMatchObject({ title: 'Tidewild', enemy: { name: 'Reef Stalker', count: 4 } });
  expect(r.missing).toEqual([]);
  expect(doc.find('ServerScriptService.Fishing')).toBeDefined();
  expect(r.play!.printed.join()).toContain('fishing is ready');
}, 60000);

test('a model that answers with nonsense does not stop the game being built', async () => {
  const doc = newPlace('T'), { ctx } = context(doc), ai = await mockAi(() => ({ text: 'I am a teapot' }));
  const member = { provider: openAiProvider({ name: 'Mock', url: ai.url }), model: 'm', mode: 'text' as const, context: 8000 };
  let last: StepState[] = [];
  const r = await generateGame('An obby with 4 stages', { ctx, team: { get: () => member }, onStep: (s) => (last = s) });
  await ai.close();
  expect(last[1]!.note).toContain('built-in planner was used');
  expect(r.play!.errors).toEqual([]);
}, 60000);
