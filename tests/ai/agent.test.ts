import { expect, test } from 'vitest';
import { runAgent } from '@/ai/agent';
import { ollamaProvider, openAiProvider } from '@/ai/providers/http';
import { ROLES, roleFor } from '@/ai/roles';
import type { LogEntry } from '@/ai/tools';
import { newPlace } from '@/scene/template';
import { context } from './context';
import { mockAi } from './mock';

test('an agent plans, acts, sees its mistake and corrects it, over an OpenAI-style server', async () => {
  const doc = newPlace('T'), { ctx } = context(doc), log: LogEntry[] = [];
  const ai = await mockAi([
    { calls: [['inspect_hierarchy', { depth: 1 }]] },
    { calls: [['create_script', { name: 'Hello', source: '--!strict\nlocal n: number = "one"\nprint(n)' }], ['run_luau_validation', {}]] },
    { calls: [['edit_script', { target: 'ServerScriptService.Hello', find: '"one"', replace: '1' }]] },
    { calls: [['run_luau_validation', {}]] },
    { text: 'Hello is written and checks clean.' },
  ]);
  let streamed = '';
  const run = await runAgent({ provider: openAiProvider({ name: 'Mock', url: `${ai.url}/v1` }), model: 'm', role: ROLES.programmer, task: 'Say hello', ctx, mode: 'native', context: 32000, on: { tool: (e) => log.push(e), text: (d) => (streamed += d) } });
  await ai.close();
  expect(run).toMatchObject({ ended: 'done', steps: 5, calls: 5, failed: 0, text: 'Hello is written and checks clean.', tokensIn: 50 });
  expect(streamed).toBe(run.text);
  expect((log[2]!.result.data as { errors: number }).errors + (log[2]!.result.data as { warnings: number }).warnings).toBeGreaterThan(0);
  expect((log[4]!.result.data as { problems: unknown[] }).problems).toEqual([]);
  // The model really saw the result of its own call, linked by id.
  const third = ai.seen[2]!.body.messages;
  expect(third.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'c2_1' });
  expect(third.at(-1).content).toContain('ServerScriptService.Hello');
  expect(ai.seen[0]!.body.tools.map((t: { function: { name: string } }) => t.function.name)).toEqual(expect.arrayContaining(['create_script', 'edit_script']));
  expect(ai.seen[0]!.headers.authorization).toBeUndefined();
  expect(doc.history.slice(1).every((h) => h.source === 'Test')).toBe(true);
});

test('Ollama: its own API, with the context length set', async () => {
  const doc = newPlace('T'), { ctx } = context(doc);
  const ai = await mockAi([{ calls: [['create_part', { name: 'Box', size: [2, 2, 2], position: [0, 1, 0] }]] }, { text: '<think>hm</think>Made a box.' }]);
  const p = ollamaProvider({ name: 'Ollama', url: ai.url, context: 16384 });
  expect(await p.models()).toEqual(['a:3b', 'b:7b']);
  const run = await runAgent({ provider: p, model: 'a:3b', role: ROLES.world, task: 'A box', ctx, mode: 'native', context: 16384 });
  await ai.close();
  expect(run.text).toBe('Made a box.');
  expect(ai.seen[0]!.url).toBe('/api/chat');
  expect(ai.seen[0]!.body.options).toMatchObject({ num_ctx: 16384 });
  expect(doc.find('Workspace.Box')).toBeDefined();
});

test('models without tool support can write calls as JSON text', async () => {
  const doc = newPlace('T'), { ctx } = context(doc);
  const ai = await mockAi([{ text: 'Sure! ```json\n{"tool": "place_prop", "args": {"kind": "tree", "position": [5, 0, 5]}}\n```' }, { text: 'There is a tree now.' }]);
  const run = await runAgent({ provider: openAiProvider({ name: 'Mock', url: ai.url }), model: 'm', role: ROLES.world, task: 'A tree', ctx, mode: 'text', context: 8000 });
  await ai.close();
  expect(run).toMatchObject({ ended: 'done', calls: 1, failed: 0 });
  expect(ai.seen[0]!.body.tools).toBeUndefined();
  expect(ai.seen[0]!.body.messages[0].content).toContain('place_prop(kind:');
  expect(doc.find('Workspace.Tree')).toBeDefined();
});

test('guards: tools outside the role, broken JSON, endless repeats, the step limit, a stop, and server errors', async () => {
  const doc = newPlace('T'), { ctx } = context(doc), log: LogEntry[] = [];
  const ai = await mockAi((_b, n) => (n === 0 ? { calls: [['delete_object', { target: 'Workspace.Baseplate' }]] } : n === 1 ? { calls: [['create_script', '{"name": "A", "source": ']] } : { calls: [['search_project', { query: 'x' }]] }));
  const p = openAiProvider({ name: 'Mock', url: ai.url });
  const run = await runAgent({ provider: p, model: 'm', role: ROLES.programmer, task: 'x', ctx, mode: 'native', context: 8000, maxSteps: 7, on: { tool: (e) => log.push(e) } });
  expect(run).toMatchObject({ ended: 'limit', steps: 7, failed: 4 });
  expect(log).toHaveLength(3);
  expect(doc.find('Workspace.Baseplate')).toBeDefined();
  const contents = run.messages.filter((m) => m.role === 'tool').map((m) => m.content).join('\n');
  expect(contents).toContain('not_your_tool'); expect(contents).toContain('bad_json'); expect(contents).toContain('three times already');
  const stop = new AbortController(); stop.abort();
  expect((await runAgent({ provider: p, model: 'm', role: ROLES.qa, task: 'x', ctx, mode: 'native', context: 8000, signal: stop.signal })).ended).toBe('stopped');
  await ai.close();
  const down = await mockAi([{ status: 429 }]);
  await expect(runAgent({ provider: openAiProvider({ name: 'Mock', url: down.url }), model: 'm', role: ROLES.qa, task: 'x', ctx, mode: 'native', context: 8000 })).rejects.toThrow('Mock answered 429: nope');
  await down.close();
  await expect(p.models()).rejects.toThrow(/did not answer/);
});

test('requests go to the right specialist without a model', () => {
  expect(roleFor('Build a castle with a bridge')).toBe('world');
  expect(roleFor('Fix the error in my door script')).toBe('programmer');
  expect(roleFor('Make a main menu with a play button')).toBe('interface');
  expect(roleFor('Add a shop with currency and saving')).toBe('systems');
  expect(roleFor('Check my game for exploits')).toBe('qa');
});
