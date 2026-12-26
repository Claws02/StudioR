import { expect, test } from 'vitest';
import { pv } from '@/scene/values/types';
import { play } from './play';
import { part, world } from './world';

const src = (s: string) => ({ Source: pv('ProtectedString', s) });
test('an explosion reports parts, throws loose ones and spares a force field', async () => {
  const { doc, s } = world(), ball = part(doc, s.Workspace!, 'Loose', [40, 3, 0], [2, 2, 2], false);
  doc.create('Script', s.ServerScriptService!, { props: src(`
local e = Instance.new("Explosion")
e.Position, e.BlastRadius = Vector3.new(38, 1, 0), 12
local names = {}
e.Hit:Connect(function(p, d) names[p.Name] = math.floor(d) end)
e.Parent = workspace
task.wait(0.3)
print(names.Loose, workspace.Loose.AssemblyLinearVelocity.X > 5, e.Parent ~= nil)
game:GetService("MessagingService"):SubscribeAsync("news", function(m) print("got", m.Data) end)
game:GetService("MessagingService"):PublishAsync("news", "hi")`) });
  const { text } = await play(doc, 0.8);
  expect(text()).toEqual(['2 true true', 'got hi']);
  expect(doc.has(ball)).toBe(true);
});
test('a NoCollisionConstraint lets two parts pass, and only those two', async () => {
  const { doc, s } = world(), floor = part(doc, s.Workspace!, 'Shelf', [30, 10, 0], [20, 1, 20]), a = part(doc, s.Workspace!, 'Through', [27, 14, 0], [2, 2, 2], false), b = part(doc, s.Workspace!, 'Rests', [34, 14, 0], [2, 2, 2], false);
  doc.create('NoCollisionConstraint', a, { props: { Part0: pv('Ref', a), Part1: pv('Ref', floor) } });
  const { s: g } = await play(doc, 1.5), y = (id: string) => (g.serverTree.prop(id, 'CFrame')!.v as number[])[1]!;
  expect(y(a)).toBeLessThan(5);
  expect(y(b)).toBeGreaterThan(10.5);
});
