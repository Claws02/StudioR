import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { SceneDoc } from '@/scene/doc';
import { memoryStore, type OutLine, PlaySession } from '@/preview/session';
import { type CFrameArray, pv, type Vec3 } from '@/scene/values/types';

const wasm = new Uint8Array(readFileSync(fileURLToPath(new URL('../../src/luau-wasm/luau-vm.wasm', import.meta.url))));

export function world() {
  const doc = new SceneDoc();
  const s: Record<string, string> = {};
  for (const c of ['Workspace', 'Players', 'Lighting', 'ReplicatedStorage', 'ServerScriptService', 'ServerStorage', 'StarterGui', 'StarterPack', 'StarterPlayer']) s[c] = doc.create(c, 'root');
  s.sps = doc.create('StarterPlayerScripts', s.StarterPlayer!);
  part(doc, s.Workspace!, 'Baseplate', [0, -8, 0], [512, 16, 512]);
  doc.create('SpawnLocation', s.Workspace!, { props: { Size: pv('Vector3', [12, 1, 12]), CFrame: cf([0, 0.5, 0]), Anchored: pv('bool', true) } });
  return { doc, s };
}
const cf = (p: Vec3) => pv('CFrame', [...p, 1, 0, 0, 0, 1, 0, 0, 0, 1] as CFrameArray);
export function part(doc: SceneDoc, parent: string, name: string, at: Vec3, size: Vec3, anchored = true) {
  return doc.create('Part', parent, { name, props: { Size: pv('Vector3', size), CFrame: cf(at), Anchored: pv('bool', anchored) } });
}
const script = (doc: SceneDoc, cls: string, parent: string, src: string, name = cls) => doc.create(cls, parent, { name, props: { Source: pv('ProtectedString', src) } });

async function play(doc: SceneDoc, seconds: number, runOnly = false) {
  const lines: OutLine[] = [];
  const s = await PlaySession.start(doc, { out: (l) => lines.push(l), store: memoryStore() }, { wasm, seed: 1, runOnly });
  s.run(seconds);
  return { s, lines, text: (side?: string) => lines.filter((l) => l.level !== 'info' && (!side || l.side === side)).map((l) => l.text) };
}

test('scripts see Roblox types, services and errors with Roblox wording', async () => {
  const { doc, s } = world();
  script(doc, 'Script', s.ServerScriptService!, `
print(typeof(workspace), workspace.Baseplate.Size, Vector3.new(1,2,3) * 2, CFrame.new(1,2,3).Position, Color3.fromRGB(255,0,0))
print(game:GetService("Players").Name, workspace:FindFirstChild("Nope"), Enum.Material.Grass, typeof(Enum.Material.Grass))
local ok, err = pcall(function() return workspace.Nope end)
print(err)
local ok2, err2 = pcall(function() workspace.Baseplate.Size = 5 end)
print(err2)
print({1, 2, a = true})
task.spawn(function() error("boom") end)
print(string.format("%d", 3), math.clamp(5, 1, 3), table.concat({"a","b"}, "-"))
local t = os.clock()
print(task.wait(0.5) >= 0.5)
`);
  const { text, lines } = await play(doc, 1, true);
  expect(text().slice(0, 9)).toEqual([
    'Instance 512, 16, 512 2, 4, 6 1, 2, 3 1, 0, 0', 'Players nil Enum.Material.Grass EnumItem', expect.stringContaining('Nope is not a valid member of Workspace "Workspace"'),
    expect.stringContaining('Unable to assign property Size. Vector3 expected, got number'), expect.stringContaining('["a"] = true'), expect.stringContaining('boom'), '3 3 a-b', 'true',
  ].slice(0, 8));
  expect(lines.find((l) => l.level === 'error')!.script).toBe('ServerScriptService.Script');
});

test('physics: a part falls, lands, and Touched fires', async () => {
  const { doc, s } = world();
  part(doc, s.Workspace!, 'Box', [30, 20, 0], [4, 4, 4], false);
  script(doc, 'Script', s.ServerScriptService!, `workspace.Box.Touched:Once(function(o) print("hit", o.Name) end)`);
  const { s: ses, text } = await play(doc, 3, true);
  expect(text()).toEqual(['hit Baseplate']);
  const id = [...ses.serverTree.walk()].find((n) => n.name === 'Box')!.id;
  expect((ses.serverTree.prop(id, 'CFrame')!.v as number[])[1]).toBeCloseTo(2, 0);
});

test('a player joins, walks, jumps, collects a coin and sees the score on the client', async () => {
  const { doc, s } = world();
  const coin = part(doc, s.Workspace!, 'Coin', [0, 3, -20], [2, 2, 2]);
  doc.setProp(coin, 'CanCollide', pv('bool', false));
  doc.create('RemoteEvent', s.ReplicatedStorage!, { name: 'Collected' });
  script(doc, 'Script', s.ServerScriptService!, `
local Players = game:GetService("Players")
local ev = game.ReplicatedStorage.Collected
Players.PlayerAdded:Connect(function(p)
  local ls = Instance.new("Folder") ls.Name = "leaderstats" ls.Parent = p
  local c = Instance.new("IntValue") c.Name = "Coins" c.Parent = ls
  p.CharacterAdded:Connect(function(ch) print("character", ch:WaitForChild("Humanoid").WalkSpeed) end)
end)
workspace.Coin.Touched:Connect(function(hit)
  local p = Players:GetPlayerFromCharacter(hit.Parent)
  if p and workspace:FindFirstChild("Coin") then
    p.leaderstats.Coins.Value += 1
    workspace.Coin:Destroy()
    ev:FireClient(p, "gold", 5, {bonus = Vector3.new(1,2,3)})
  end
end)`);
  script(doc, 'LocalScript', s.sps!, `
local p = game.Players.LocalPlayer
print("client", p.Name, game:GetService("RunService"):IsClient())
game.ReplicatedStorage.Collected.OnClientEvent:Connect(function(kind, n, t)
  print("got", kind, n, t.bonus, p:WaitForChild("leaderstats").Coins.Value, workspace:FindFirstChild("Coin"))
end)`);
  const { s: ses, text } = await play(doc, 1);
  expect(text()).toEqual(['character 16', 'client Player1 true']);
  const c = ses.character()!;
  expect(c.grounded).toBe(true);
  const y0 = c.body.translation().y;
  ses.jump(); ses.run(0.25);
  expect(c.body.translation().y).toBeGreaterThan(y0 + 4);
  ses.run(1);
  ses.move([0, 0, -1]); ses.run(1);
  const z = c.body.translation().z;
  expect(z).toBeLessThan(-12);
  ses.run(0.6); ses.move([0, 0, 0]); ses.run(0.2);
  expect(text('client')).toContain('got gold 5 1, 2, 3 1 nil');
});

test('walls stop the player, steps do not, and falling out respawns', async () => {
  const { doc, s } = world();
  part(doc, s.Workspace!, 'Wall', [0, 10, -15], [40, 20, 1]);
  part(doc, s.Workspace!, 'Step', [20, 0.75, 0], [10, 1.5, 40]);
  const { s: ses } = await play(doc, 0.5);
  ses.move([0, 0, -1]); ses.run(2);
  expect(ses.character()!.body.translation().z).toBeGreaterThan(-14.6);
  ses.move([1, 0, 0]); ses.run(1.2);
  expect(ses.character()!.body.translation().y).toBeGreaterThan(4);
  ses.eval('game.Players.Player1.Character:PivotTo(CFrame.new(0, -600, 0))');
  ses.move([0, 0, 0]);
  ses.run(1);
  expect(ses.eval('game.Players.Player1.Character.Humanoid.Health')).toBe('0');
  ses.run(6);
  expect(ses.eval('game.Players.Player1.Character.Humanoid.Health')).toBe('100');
  expect(ses.character()!.body.translation().y).toBeGreaterThan(2);
});

test('raycasts, tweens, tags, attributes, data stores, remote functions, modules and path finding', async () => {
  const { doc, s } = world();
  doc.create('RemoteFunction', s.ReplicatedStorage!, { name: 'Ask' });
  script(doc, 'ModuleScript', s.ReplicatedStorage!, 'local M = {} function M.double(n) return n * 2 end return M', 'Util');
  part(doc, s.Workspace!, 'Door', [40, 5, 0], [4, 10, 1]);
  part(doc, s.Workspace!, 'Fence', [60, 5, 0], [2, 10, 40]);
  script(doc, 'Script', s.ServerScriptService!, `
local Util = require(game.ReplicatedStorage.Util)
print(Util.double(21))
local r = workspace:Raycast(Vector3.new(40, 50, 0), Vector3.new(0, -100, 0))
print(r.Instance.Name, r.Position.Y, r.Normal)
game.ReplicatedStorage.Ask.OnServerInvoke = function(p, q) return p.Name .. q, Util.double(4) end
local CS = game:GetService("CollectionService")
CS:GetInstanceAddedSignal("Hot"):Connect(function(i) print("tag", i.Name) end)
CS:AddTag(workspace.Door, "Hot")
workspace.Door:SetAttribute("Level", 3)
print(workspace.Door:GetAttribute("Level"), #CS:GetTagged("Hot"))
local tw = game:GetService("TweenService"):Create(workspace.Door, TweenInfo.new(0.5, Enum.EasingStyle.Linear), {Position = Vector3.new(40, 15, 0), Transparency = 1})
tw:Play() tw.Completed:Wait()
print("door", workspace.Door.Position, workspace.Door.Transparency)
local ds = game:GetService("DataStoreService"):GetDataStore("Coins")
ds:SetAsync("a", {n = 1})
print(ds:UpdateAsync("a", function(v) v.n += 1 return v end).n, ds:GetAsync("a").n, ds:GetAsync("zz"))
local ok, e = pcall(function() ds:SetAsync("b", workspace) end) print(ok, e)
local path = game:GetService("PathfindingService"):CreatePath()
path:ComputeAsync(Vector3.new(50, 1, 0), Vector3.new(70, 1, 0))
print(path.Status, #path:GetWaypoints() > 4)
local far = 0 for _, w in path:GetWaypoints() do far = math.max(far, math.abs(w.Position.Z)) end print(far > 20)
print(pcall(function() game:GetService("HttpService"):GetAsync("https://example.com") end))
`);
  script(doc, 'LocalScript', s.sps!, 'print(game.ReplicatedStorage:WaitForChild("Ask"):InvokeServer("?"))');
  const { text } = await play(doc, 2);
  expect(text('client')).toEqual(['Player1? 8']);
  expect(text('server')).toEqual(['42', 'Door 10 0, 1, 0', 'tag Door', '3 1', 'door 40, 15, 0 1', '2 2 nil', expect.stringContaining('false 104: Cannot store Instance'), 'Enum.PathStatus.Success true', 'true', expect.stringContaining('Http requests are not enabled')]);
});

test('NPCs walk, take damage and die; server-only things stay hidden; runaway scripts are stopped', async () => {
  const { doc, s } = world();
  script(doc, 'Script', s.ServerStorage!, 'print("never")');
  script(doc, 'Script', s.ServerScriptService!, `
local npc = Instance.new("Model") npc.Name = "Zombie"
local root = Instance.new("Part") root.Name = "HumanoidRootPart" root.Size = Vector3.new(2, 2, 1) root.Position = Vector3.new(30, 4, 30) root.Parent = npc
local head = Instance.new("Part") head.Name = "Head" head.Size = Vector3.new(1, 1, 1) head.Position = Vector3.new(30, 5.5, 30) head.Parent = npc
local w = Instance.new("WeldConstraint") w.Part0 = root w.Part1 = head w.Parent = root
local h = Instance.new("Humanoid") h.HipHeight = 1 h.Parent = npc
npc.PrimaryPart = root
npc.Parent = workspace
h.Died:Connect(function() print("dead") end)
h:MoveTo(Vector3.new(30, 0, 10))
print("arrived", h.MoveToFinished:Wait(), math.abs(root.Position.Z - 10) < 1.5, (head.Position - root.Position).Magnitude < 1.6)
h:TakeDamage(60) print(h.Health) h:TakeDamage(60)
`);
  script(doc, 'Script', s.ServerScriptService!, 'while true do end', 'Runaway');
  script(doc, 'LocalScript', s.sps!, 'print(game:GetService("ServerStorage"):FindFirstChildOfClass("Script"), #game:GetService("ServerScriptService"):GetChildren())');
  const { text } = await play(doc, 3);
  expect(text('server')).toEqual([expect.stringContaining('exhausted allowed execution time'), 'arrived true true true', '40', 'dead']);
  expect(text('client')).toEqual(['nil 0']);
});
