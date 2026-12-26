import { expect, test } from 'vitest';
import { humanoid, humanoid15 } from '@/ai/kits/build';
import { useClip } from '@/editor/use-clip';
import { Poser } from '@/preview/pose';
import { addPreset } from '@/scene/anim/clip';
import { jointsOf } from '@/scene/anim/rig';
import { type CFrameArray as CF, pv } from '@/scene/values/types';
import * as M from '@/shared/cframe';
import { play } from './play';
import { world } from './world';

const LOOK = { skin: [245, 205, 48], shirt: [52, 120, 200], legs: [60, 70, 90] } as Parameters<typeof humanoid15>[4];
const src = (s: string) => ({ Source: pv('ProtectedString', s) });
type Session = Awaited<ReturnType<typeof play>>['s'];
/** How far a part is turned from its body, on the player's screen, in degrees about the sideways axis. */
const swing = (s: Session, model: string, part: string) => {
  const t = s.clientTree, c = (n: string) => t.prop(t.childNamed(model, n)!.id, 'CFrame')!.v as CF, r = M.mul(M.inverse(s.serverTree.prop(t.childNamed(model, 'HumanoidRootPart')!.id, 'CFrame')!.v as CF), c(part));
  return Math.round((Math.atan2(r[10], r[11]) * 180) / Math.PI);
};

test('a clip chosen in the editor plays on a standing model, on the player’s screen only', async () => {
  const { doc, s } = world(), rig = humanoid15(doc, s.Workspace!, 'Dancer', M.at([20, 3, 0]), LOOK), clip = addPreset(doc, 'Cheer', jointsOf(doc, rig));
  useClip(doc, clip, 'IdleClip', { model: rig });
  const { s: g, text } = await play(doc, 1.2);
  expect(text()).toEqual([]);
  new Poser(g).update();
  expect(Math.abs(swing(g, rig, 'RightUpperArm'))).toBeGreaterThan(140);
  const arm = g.serverTree.childNamed(rig, 'RightUpperArm')!.id, body = g.serverTree.childNamed(rig, 'HumanoidRootPart')!.id;
  expect(M.mul(M.inverse(g.serverTree.prop(body, 'CFrame')!.v as CF), g.serverTree.prop(arm, 'CFrame')!.v as CF)[7]).toBeCloseTo(1, 3);
});

test('Animator tracks play a clip that has the uploaded id, fire markers and end', async () => {
  const { doc, s } = world(), rig = humanoid(doc, s.Workspace!, 'Guard', M.at([20, 3, 0]), LOOK), clip = addPreset(doc, 'Attack', jointsOf(doc, rig));
  doc.setAttrs(clip, { AssetId: pv('string', '123456') });
  doc.create('KeyframeMarker', doc.children(clip)[2]!.id, { name: 'Hit', props: { Value: pv('string', 'hard') } });
  doc.create('Animation', s.ReplicatedStorage!, { name: 'Swing', props: { AnimationContent: pv('Content', { uri: 'rbxassetid://123456' }) } });
  doc.create('Animator', doc.children(rig).find((c) => c.cls === 'Humanoid')!.id);
  doc.create('LocalScript', s.sps!, { props: src(`
local animator = workspace:WaitForChild("Guard").Humanoid.Animator
local track = animator:LoadAnimation(game.ReplicatedStorage:WaitForChild("Swing"))
print(track.Length, track.Looped, track.IsPlaying)
track:GetMarkerReachedSignal("Hit"):Connect(function(v) print("hit", v) end)
track.Ended:Connect(function() print("ended", track.IsPlaying) end)
track:Play()
print(track.IsPlaying, #animator:GetPlayingAnimationTracks())`) });
  const { s: g, text } = await play(doc, 0.2);
  const p = new Poser(g);
  p.update();
  expect(Math.abs(swing(g, rig, 'Right Arm'))).toBeGreaterThan(60);
  g.run(1);
  p.update(); p.update();
  expect(Math.abs(swing(g, rig, 'Right Arm'))).toBeLessThan(5);
  expect(text().map((t) => t.replace(/\.6\d*/, '.6'))).toEqual(['0.6 false false', 'true 1', 'hit hard', 'ended false']);
});

test('a script can turn joints itself, Transform set on the server stays there, and the player’s own body walks', async () => {
  const { doc, s } = world(), rig = humanoid15(doc, s.Workspace!, 'Robot', M.at([20, 3, 0]), LOOK);
  doc.create('LocalScript', s.sps!, { props: src('local j = workspace:WaitForChild("Robot").Head.Neck\ngame:GetService("RunService").PreSimulation:Connect(function() j.Transform = CFrame.Angles(math.rad(40), 0, 0) end)') });
  doc.create('Script', s.ServerScriptService!, { props: src('workspace.Robot.RightUpperArm.RightShoulder.Transform = CFrame.Angles(math.rad(90), 0, 0)\ngame.Players.PlayerAdded:Connect(function(p) p.CharacterAdded:Connect(function(c) print(c.Humanoid.RigType, c:FindFirstChild("LeftLowerLeg") ~= nil, c.Humanoid.HipHeight) end) end)') });
  const { s: g, text } = await play(doc, 0.5), p = new Poser(g);
  expect(text('server')).toEqual(['Enum.HumanoidRigType.R15 true 2']);
  p.update();
  expect([swing(g, rig, 'Head'), swing(g, rig, 'RightUpperArm')]).toEqual([40, 0]);
  const me = g.character()!, seen: number[] = [];
  for (let i = 0; i < 40; i++) { g.move([0, 0, -1]); g.step(); p.update(); seen.push(swing(g, me.model, 'LeftUpperLeg')); }
  expect(Math.max(...seen)).toBeGreaterThan(20);
  expect(Math.min(...seen)).toBeLessThan(-20);
});
