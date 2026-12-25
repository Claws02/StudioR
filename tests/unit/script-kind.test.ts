import { expect, test } from 'vitest';
import { luau } from '@/ai/kits/game';
import { scriptKind } from '@/scripting/kind';

test('scripts sort into plain Luau, emulated, and needing Roblox', () => {
  expect(scriptKind('-- uses workspace\nlocal t = {1, 2}\nprint(#t, "game over")')).toEqual({ kind: 'luau', needs: [] });
  expect(scriptKind('workspace.Part.Touched:Connect(print)').kind).toBe('emulated');
  expect(scriptKind(luau('Gathering')).kind).toBe('emulated');
  expect(scriptKind('local h = game:GetService("HttpService")\nprint(h:JSONEncode({}))').kind).toBe('emulated');
  expect(scriptKind('game:GetService("HttpService"):GetAsync(url)').needs).toEqual(['web requests']);
  expect(scriptKind('sound.SoundId = "rbxassetid://12345"\ngame:GetService("BadgeService"):AwardBadgeAsync(1, 2)').needs).toEqual(['badges', 'things stored on Roblox']);
});
