import type { SceneDoc } from '@/scene/doc';
import { isA } from '@/scene/reflection';
import { scriptsOf } from '@/scripting/project';
import { askJson, type AgentEvents, runAgent, type ToolMode } from './agent';
import { checkDesign, designFromText, type GameDesign, mergeDesign, repair } from './design';
import { addHud, addSystems, addTools, buildWorld, systemsFor } from './kits/game';
import type { Provider } from './providers/types';
import { type CompatReport, compatibility } from './report';
import { ROLES, type RoleId } from './roles';
import type { PlayReport, ScriptProblem, ToolContext } from './tools';

/** From one sentence to a playable project, in the fifteen steps of the plan. Every step says how it was done. */
export const STEPS = ['Analyze the request', 'Write the design document', 'Break the game into systems', 'Make the development plan', 'Build the world', 'Set up the object hierarchy', 'Create the scripts', 'Connect the systems', 'Create the interface', 'Check object references', 'Run local tests', 'Look for what is missing', 'Write the compatibility report', 'Prepare the Roblox file', 'Wait for your go-ahead to publish'] as const;
export interface StepState { title: string; state: 'waiting' | 'working' | 'done' | 'failed' | 'skipped'; note: string; by: 'built in' | RoleId | '' }
export interface Team { get(role: RoleId): { provider: Provider; model: string; mode: ToolMode; context: number } | null }
export interface GameReport { design: GameDesign; document: string; steps: StepState[]; missing: string[]; compat: CompatReport; scripts: ScriptProblem[]; play: PlayReport | null; file: { name: string; bytes: number; notes: string[] } | null; model: string }

const list = (a: string[]) => a.map((x) => `- ${x}`).join('\n');
const cost = (c: Record<string, number>) => Object.entries(c).map(([k, n]) => `${n} ${k}`).join(', ');
/** The design document, written from the plan so the two can never disagree. */
export function designDocument(d: GameDesign, by: string): string {
  const survival = d.genre === 'survival';
  return `# ${d.title}

${d.summary}

**Kind:** ${d.genre}. **World:** ${d.setting}, ${d.genre === 'obby' ? `${d.stages} stages` : `${d.size} studs wide`}. **Goal:** ${d.goal}

## Core loop
${survival ? list(['Gather materials from the land', 'Craft tools that gather faster and hit harder', d.hunger ? 'Eat before hunger costs health' : 'Explore further', ...(d.enemy ? [`Fight or avoid each ${d.enemy.name}, and use fires to keep them away`] : []), 'Level up to unlock better recipes, then explore further']) : d.genre === 'obby' ? list(['Jump, balance and time your way across a stage', 'Touch the checkpoint to keep your place', 'Each stage is a little harder']) : list([`Explore to find ${d.currency.toLowerCase()}`, 'Spend them on speed, jump and value', 'Reach places you could not reach before'])}

## Systems
${list(systemsFor(d).map((s) => SYSTEM_NOTES[s] ?? s))}
${survival ? `
## Resources
${list(Object.values(d.resources).map((r) => `${r.name}: ${r.action.toLowerCase()} for ${r.amount} ${r.item}, ${r.hits} times, grows back in ${r.regrow} s${r.tool ? `, twice as much with a ${r.tool}` : ''}`))}

## Crafting
${list(Object.entries(d.recipes).map(([k, r]) => `${k}: ${cost(r.cost)}${r.level ? `, level ${r.level}` : ''}${r.fire ? ', at a campfire' : ''}${r.damage ? `, ${r.damage} damage` : ''}`))}
` : ''}${d.enemy ? `
## Hostile characters
${d.enemy.name}: ${d.enemy.health} health, ${d.enemy.damage} damage, sees ${d.enemy.sight} studs. Faster at night, afraid of fire.
` : ''}
## Playing together
Everyone shares one server and one world. The server decides gathering, crafting, damage and purchases, and tells each player's device what changed. Resources are shared, progress is personal.

## Saving
Items, experience, level and discoveries, per player, every two minutes and on leaving. A save that failed to load is never overwritten.

## Money
None by default. ${survival ? 'Cosmetic items would suit it without making the game unfair.' : 'Nothing here needs it.'}

## Milestones
1. The core loop works alone. (This build)
2. Two or more people test it together in Roblox.
3. Numbers in ReplicatedStorage.Config tuned from that test.
4. First public version.
${d.notCovered.length ? `
## Asked for, not built yet
${list(d.notCovered)}
` : ''}
_Plan by ${by}._
`;
}
const SYSTEM_NOTES: Record<string, string> = { PlayerData: 'Player data: items, experience and levels, saved', Gathering: 'Gathering: things to collect that grow back', Crafting: 'Crafting: recipes checked by the server', Hunger: 'Hunger: falls over time, food fills it', Weather: 'Weather: day, night and storms', Enemies: 'Hostile characters: wander, chase, attack, respawn', Exploration: 'Exploration: landmarks and chests', Coins: 'Pickups: worth more with upgrades', Shop: 'Shop: upgrades with rising prices', Checkpoints: 'Checkpoints: keep progress, plus moving platforms and hazards' };

const DESIGN_PROMPT = `You design Roblox games as JSON. Reply with one JSON object using any of these keys; leave out what you do not want to change:
title, summary, goal (text); genre ("survival" | "obby" | "collector"); setting ("island" | "hills" | "desert" | "snow"); size (160-640 studs); height (8-140); clock (0-24); hunger, weather (true/false);
resources: {Kind: {name, model ("palm"|"tree"|"pine"|"cactus"|"rock"|"bush"|"crystal"), item, action, amount, hits, hold, regrow, xp, tool, count}};
recipes: {Name: {cost: {Item: n}, xp, level, fire, tool, damage, place ("Campfire")}}; food: {Item: hunger points};
enemy: {name, health, damage, speed, sight, count, drop, color [r,g,b]} or null; places: [{name, kind ("hut"|"ruin"|"tower"|"dock"|"campfire"), chest}];
stages (obby); coins, currency, upgrades {Speed|Jump|"Coin value": {price, growth, max}} (collector); notCovered: [features asked for that none of this covers].
Every item a recipe costs must come from a resource, another recipe or the enemy's drop. Make it original and fair.`;

export interface GenerateOptions { ctx: ToolContext; team: Team | null; signal?: AbortSignal; onStep(steps: StepState[]): void; events?: (role: RoleId) => AgentEvents }
export async function generateGame(request: string, o: GenerateOptions): Promise<GameReport> {
  const { ctx } = o, doc = ctx.doc, steps: StepState[] = STEPS.map((title) => ({ title, state: 'waiting', note: '', by: '' }));
  const show = () => o.onStep(steps.map((s) => ({ ...s })));
  const step = async <T>(i: number, by: StepState['by'], fn: () => Promise<[T, string]> | [T, string]): Promise<T> => {
    if (o.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    const s = steps[i - 1]!;
    s.state = 'working'; s.by = by; show();
    // Lets the page draw before a step that keeps it busy.
    await new Promise((r) => setTimeout(r, 0));
    try { const [v, note] = await fn(); s.note = note; s.state = 'done'; show(); return v; } catch (e) { s.state = 'failed'; s.note = e instanceof Error ? e.message : String(e); show(); throw e; }
  };
  const edit = <T>(label: string, fn: () => T): T => doc.transact(label, fn, ctx.source);
  const architect = o.team?.get('architect') ?? null;
  await ctx.checkpoint?.('Before generating a game');

  let design = await step(1, 'built in', () => { const d = designFromText(request); return [d, `A ${d.genre} game, ${d.setting} world`]; });
  design = await step(2, architect ? 'architect' : 'built in', async () => {
    if (!architect) { repair(design); return [design, 'Written from the built-in planner, with no AI model']; }
    try {
      const r = await askJson<ReturnType<typeof mergeDesign>>(architect.provider, architect.model, DESIGN_PROMPT, `The request: ${request}\n\nA starting plan you may change: ${JSON.stringify({ ...design, notCovered: undefined })}`, (v) => { const m = mergeDesign(design, v), bad = checkDesign(m.design); return bad.length ? { problem: bad.join('; ') } : { value: m }; }, o.signal);
      return [r.design, r.notes.length ? `By the model, with ${r.notes.length} fixes: ${r.notes.slice(0, 3).join(' ')}` : 'By the model, checked'];
    } catch (e) { if ((e as Error).name === 'AbortError') throw e; return [design, `The model's plan could not be used (${(e as Error).message}). The built-in planner was used`]; }
  });
  const systems = await step(3, 'built in', () => { const s = systemsFor(design); return [s, s.join(', ')]; });
  const document = await step(4, 'built in', () => [designDocument(design, steps[1]!.note.startsWith('By the model') ? `${architect!.model}, checked by StudioR` : 'StudioR\'s built-in planner'), `${systems.length} systems, then tests. Saved with the project`]);
  await step(5, 'built in', () => { edit('Build the world', () => buildWorld(doc, design)); for (const n of doc.walk(doc.service('Workspace')!.id)) ctx.made.add(n.id); ctx.made.add('terrain'); let parts = 0; for (const n of doc.all()) if (isA(n.cls, 'BasePart')) parts++; return [null, `${parts} parts${design.genre === 'obby' ? '' : ' and terrain'}`]; });
  await step(6, 'built in', () => { edit('Set up the hierarchy', () => { doc.meta.name = design.title; addTools(doc, design); }); return [null, 'World, Remotes, Services and Tools folders']; });
  await step(7, 'built in', () => { const made = edit('Create the scripts', () => addSystems(doc, design)); for (const id of made) ctx.made.add(id); return [null, `${made.length} scripts from tested building blocks`]; });
  await step(8, 'built in', () => [null, 'Every system starts from Main and reads its numbers from Config']);
  await step(9, 'built in', () => { const id = edit('Create the interface', () => addHud(doc, design)); for (const n of doc.walk(id)) ctx.made.add(n.id); return [null, design.genre === 'survival' ? 'Bars, backpack and crafting' : design.genre === 'collector' ? 'Counter and shop' : 'Stage messages']; });
  const broken = await step(10, 'built in', () => { const c = compatibility(doc); return [c.blockers, c.blockers.length ? `${c.blockers.length} to fix` : 'All references point at real things']; });
  let play: PlayReport | null = null;
  let scripts = await step(11, 'built in', async () => {
    const p = await ctx.validate(), errors = p.filter((x) => x.severity === 'error').length;
    play = (await ctx.playTest?.(4)) ?? null;
    return [p, `${scriptsOf(doc).length} scripts checked, ${errors} errors.${play ? ` Played ${play.seconds} s in the preview, ${play.errors.length} errors.` : ''} Not tested in Roblox itself`];
  });
  const coder = o.team?.get('systems') ?? null;
  const missing = await step(12, coder && (design.notCovered.length || broken.length || scripts.length) ? 'systems' : 'built in', async () => {
    let left = [...design.notCovered];
    if (coder && (left.length || broken.length || scripts.some((s) => s.severity === 'error'))) {
      const run = await runAgent({ ...coder, role: ROLES.systems, ctx, task: `The game "${design.title}" was just built from tested pieces. ${left.length ? `Add what was asked for but is not there yet: ${left.join(', ')}.` : ''} ${broken.length ? `Fix: ${broken.join('; ')}.` : ''} The request was: ${request}`, ...(o.signal ? { signal: o.signal } : {}), ...(o.events ? { on: o.events('systems') } : {}) });
      scripts = await ctx.validate();
      play = (await ctx.playTest?.(4)) ?? play;
      if (run.ended === 'done' && run.calls > run.failed) left = [];
      return [left, `${run.calls} actions by the Game Systems agent. ${run.text.slice(0, 260)}`];
    }
    return [left, left.length ? `Not built: ${left.join(', ')}` : 'Nothing that was asked for is missing'];
  });
  const compat = await step(13, 'built in', () => { const c = compatibility(doc); return [c, `${c.blockers.length} blockers, ${c.notes.length} notes`]; });
  const file = await step(14, 'built in', () => { const f = ctx.exportPlace?.('rbxl') ?? null; return [f, f ? `${f.name}, ${(f.bytes / 1024).toFixed(0)} KB` : 'Export when you are ready']; });
  steps[14]!.note = 'Nothing is published until you say so, in Publish'; steps[14]!.state = 'waiting'; show();
  return { design, document, steps, missing, compat, scripts, play, file, model: architect?.model ?? '' };
}

/** Shows the project's design document in the project itself, where Roblox ignores it. */
export function keepDocument(doc: SceneDoc, text: string, source: string) {
  doc.transact('Save the design document', () => {
    const ss = doc.service('ServerStorage')!, had = doc.childNamed(ss.id, 'DesignDocument');
    if (had) doc.setProp(had.id, 'Value', { t: 'string', v: text }); else doc.create('StringValue', ss.id, { name: 'DesignDocument', props: { Value: { t: 'string', v: text } } });
  }, source);
}
