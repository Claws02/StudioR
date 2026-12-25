import { expect, test } from 'vitest';
import { callTool, type LogEntry, TOOLS } from '@/ai/tools';
import { ROLES } from '@/ai/roles';
import { newPlace } from '@/scene/template';
import { SceneDoc } from '@/scene/doc';
import { context } from './context';

/** Every tool the project's specification names. */
const REQUIRED = ['create_part', 'create_model', 'create_folder', 'delete_object', 'duplicate_object', 'move_object', 'rotate_object', 'scale_object', 'set_property', 'create_script', 'edit_script', 'read_script', 'search_project', 'inspect_hierarchy', 'create_material', 'create_light', 'create_spawn_location', 'create_gui', 'create_module', 'run_luau_validation', 'export_project', 'publish_project'];
test('all required tools exist, and every role uses only real ones', () => {
  const names = TOOLS.map((t) => t.name);
  expect(REQUIRED.filter((r) => !names.includes(r))).toEqual([]);
  expect(Object.values(ROLES).flatMap((r) => r.tools.filter((t) => !names.includes(t)))).toEqual([]);
  expect(Object.values(ROLES).filter((r) => r.tools.includes('publish_project'))).toEqual([]);
});

function setup(yes: boolean | ((t: string) => boolean) = true) {
  const doc = newPlace('T'), c = context(doc, yes), log: LogEntry[] = [];
  const call = async (name: string, args: object = {}) => callTool(c.ctx, name, args, (e) => log.push(e));
  const ok = async (name: string, args: object = {}) => { const r = await call(name, args); if (!r.ok) throw new Error(`${name}: ${JSON.stringify(r.error)}`); return r.data as Record<string, any>; };
  return { doc, ...c, log, call, ok };
}

test('building: parts, models, moves, turns, scales, copies, lights, materials, spawns', async () => {
  const { doc, ok, log } = setup();
  const p = await ok('create_part', { name: 'Door', size: [4, 8, 1], position: [10, 4, 0], color: '#cc3344', material: 'Wood' });
  expect(p.path).toBe('Workspace.Door');
  expect((await ok('move_object', { target: 'Workspace.Door', by: [0, 1, 0] })).position).toEqual([10, 5, 0]);
  expect((await ok('rotate_object', { target: 'Workspace.Door', rotation: [0, 90, 0] })).rotation).toEqual([0, 90, 0]);
  const m = await ok('create_model', { name: 'House', objects: ['Workspace.Door'] });
  expect(doc.path(p.id)).toBe('Workspace.House.Door');
  await ok('scale_object', { target: m.id, factor: 2 });
  expect(doc.prop(p.id, 'Size')!.v).toEqual([8, 16, 2]);
  const copies = (await ok('duplicate_object', { target: m.id, count: 3, offset: [20, 0, 0], name: 'Row' })) as unknown as { id: string }[];
  expect(copies.map((c) => (doc.prop(doc.children(c.id)[0]!.id, 'CFrame')!.v as number[])[0])).toEqual([30, 50, 70]);
  expect((await ok('create_light', { parent: p.id, kind: 'SpotLight', range: 30, color: [255, 200, 120] })).class).toBe('SpotLight');
  expect((await ok('create_material', { name: 'Tile', base: 'Concrete', texture: '12345' })).path).toBe('MaterialService.Tile');
  expect((await ok('create_spawn_location', { position: [0, 5, 0] })).class).toBe('SpawnLocation');
  expect((await ok('set_property', { target: p.id, properties: { Transparency: 0.5, Anchored: false, Color: 'Bright red', Position: [1, 2, 3] } })).now).toMatchObject({ Transparency: 0.5, Anchored: false });
  expect((await ok('create_building', { name: 'Shop', size: [30, 14, 24], position: [60, 0, 60], floors: 2, roof: 'gable' })).class).toBe('Model');
  expect((await ok('create_npc', { name: 'Guide', position: [5, 0.5, 5], mode: 'Wander', lines: ['Hello'] })).class).toBe('Model');
  expect(log).toHaveLength(12);
  expect(log.every((e) => e.result.ok && e.by === 'Test' && e.at > 0)).toBe(true);
});

test('bad calls come back as structured errors that say what to do, and change nothing', async () => {
  const { doc, call } = setup(), before = JSON.stringify(doc.toJSON().nodes);
  const code = async (n: string, a: object) => (await call(n, a)).error!;
  expect(await code('make_cheese', {})).toMatchObject({ code: 'unknown_tool' });
  expect((await code('create_part', { size: [1, 1], colour: 1 })).message).toBe('position is required; colour is not an argument. Known: name, shape, size, position, rotation, color, material, anchored, parent, properties');
  expect(await code('create_part', { size: [1, 1], position: [0, 0, 0] })).toMatchObject({ code: 'bad_value', message: 'size must be 3 numbers, such as [0, 0, 0]' });
  expect(await code('create_part', { size: [1, 1, 1], position: [0, 0, 0], material: 'Woood' })).toMatchObject({ code: 'bad_value', hint: expect.stringContaining('Wood') });
  expect(await code('set_property', { target: 'Workspace.Baseplat', name: 'Color', value: 'red' })).toMatchObject({ code: 'not_found', hint: 'Did you mean Workspace.Baseplate?' });
  expect(await code('set_property', { target: 'Workspace.Baseplate', name: 'Colour', value: 'red' })).toMatchObject({ code: 'bad_properties' });
  // One bad property among good ones undoes the whole call.
  expect(await code('create_part', { name: 'Half', size: [1, 1, 1], position: [0, 0, 0], properties: { Transparency: 1, Nope: 2 } })).toMatchObject({ code: 'bad_properties' });
  expect(await code('delete_object', { target: 'Workspace' })).toMatchObject({ code: 'protected' });
  expect(await code('create_instance', { class: 'Teleporter', parent: 'Workspace' })).toMatchObject({ code: 'unknown_class' });
  expect(await code('create_script', { name: 'A', source: 'print(1)', class: 'LocalScript', parent: 'ServerScriptService' })).toMatchObject({ code: 'wrong_place' });
  expect(await code('create_module', { name: 'A', source: 'local x = 1' })).toMatchObject({ code: 'no_return' });
  expect(await code('publish_project', {})).toMatchObject({ code: 'not_connected' });
  expect(JSON.stringify(doc.toJSON().nodes)).toBe(before);
});

test('deleting what the person made asks first; what the run made does not; undo brings both back', async () => {
  const no = setup(false);
  expect((await no.call('delete_object', { target: 'Workspace.Baseplate' })).error!.code).toBe('not_allowed');
  expect(no.asked).toEqual(['Delete Baseplate']);
  expect(no.doc.find('Workspace.Baseplate')).toBeDefined();
  const p = await no.ok('create_part', { name: 'Mine', size: [1, 1, 1], position: [0, 9, 0] });
  await no.ok('delete_object', { target: p.id });
  expect(no.asked).toHaveLength(1);
  const yes = setup(), size = yes.doc.size;
  await yes.ok('delete_object', { target: 'Workspace.Baseplate' });
  expect(yes.doc.size).toBe(size - 1);
  yes.doc.undo();
  expect(yes.doc.find('Workspace.Baseplate')).toBeDefined();
  // Publishing asks even when everything else is allowed.
  let sent = 0;
  const pub = setup(false);
  pub.ctx.publish = async () => { sent++; return { version: '1', url: '' }; };
  expect((await pub.call('publish_project')).error!.code).toBe('not_allowed');
  expect(sent).toBe(0);
});

test('scripts: write, validate, small edits, search, read', async () => {
  const { ok, call, ctx } = setup();
  await ok('create_module', { name: 'Maths', source: '--!strict\nlocal M = {}\nfunction M.double(n: number): number\n\treturn n * 2\nend\nreturn M\n' });
  await ok('create_script', { name: 'Main', source: '--!strict\nlocal Maths = require(game:GetService("ReplicatedStorage").Maths)\nprint(Maths.double("2"))\n' });
  const v = await ok('run_luau_validation');
  expect(v.problems).toHaveLength(1);
  expect(v.problems[0]).toMatchObject({ path: 'ServerScriptService.Main', line: 3 });
  expect((await call('edit_script', { target: 'ServerScriptService.Main', find: 'double(2)', replace: 'x' })).error!.code).toBe('not_found');
  await ok('edit_script', { target: 'ServerScriptService.Main', find: '"2"', replace: '2' });
  expect((await ok('run_luau_validation')).problems).toEqual([]);
  expect((await ok('read_script', { target: 'ServerScriptService.Main', from: 3 })).source).toBe('3\tprint(Maths.double(2))\n4\t');
  expect((await ok('search_project', { query: 'double' })).total).toBe(2);
  expect((await ok('run_playtest', { seconds: 1 })).printed).toEqual(['ServerScriptService.Main: 4']);
  expect((await ok('inspect_hierarchy', { depth: 1 })).tree).toContain('Baseplate (Part)');
  expect(ctx.made.size).toBe(2);
});

test('interfaces are built as trees and checked', async () => {
  const { ok, call, doc } = setup();
  const g = await ok('create_gui', { name: 'Menu', children: [{ class: 'Frame', properties: { Size: [0.5, 0, 0.5, 0], BackgroundColor3: '#112233' }, children: [{ class: 'TextButton', name: 'Play', properties: { Size: [1, 0, 0, 30], Text: 'Play' } }, { class: 'UICorner', properties: { CornerRadius: [0, 8] } }] }] });
  expect(g).toMatchObject({ path: 'StarterGui.Menu', elements: 4, warning: 'Too small to tap: Play' });
  expect((await call('create_gui', { name: 'X', children: [{ class: 'Part' }] })).error!.code).toBe('bad_class');
  expect(doc.find('StarterGui.X')).toBeUndefined();
});

test('the compatibility report finds what would break in Roblox', async () => {
  const { doc, ok } = setup(), empty = new SceneDoc();
  expect((await ok('compatibility_report')).blockers).toEqual([]);
  const p = await ok('create_part', { name: 'Loose', size: [1, 1, 1], position: [0, 5, 0], anchored: false });
  doc.setProp(p.id, 'AssemblyLinearVelocity', null);
  doc.create('LocalScript', doc.service('ServerScriptService')!.id, { props: { Source: { t: 'ProtectedString', v: 'wait(1)' } } });
  doc.remove(doc.find('Workspace.SpawnLocation')!.id);
  const r = await ok('compatibility_report');
  expect(r.blockers).toEqual(['ServerScriptService.LocalScript: a LocalScript never runs there', 'There is no SpawnLocation, so players would appear at the centre of the world']);
  expect(r.notes.join()).toContain('not anchored');
  expect(r.notes.join()).toContain('task.wait');
  expect(empty.size).toBe(0);
  expect((await ok('export_project')).bytes).toBeGreaterThan(500);
});
