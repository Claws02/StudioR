/** Which of three groups a script belongs to: it runs anywhere, it runs here on StudioR's emulation, or part of it needs Roblox itself. */
export type Kind = 'luau' | 'emulated' | 'roblox';
const ONLY_ROBLOX: [RegExp, string][] = [
  [/\bMarketplaceService\b/, 'purchases'], [/\bBadgeService\b/, 'badges'], [/\bTeleportService\b/, 'teleports'], [/\bTextService\b[\s\S]*Filter|FilterStringAsync|TextChatService/, 'chat and text filtering'], [/\bMemoryStoreService\b/, 'memory stores'],
  [/\b(GetAsync|PostAsync|RequestAsync)\b[\s\S]*|HttpService/, 'web requests'], [/ApplyDescription|HumanoidDescription|GetCharacterAppearance/, 'avatars'], [/rbxassetid:\/\/\d/, 'things stored on Roblox'], [/\brequire\(\s*\d{4,}/, 'modules stored on Roblox'], [/\bInsertService\b|\bLoadAsset/, 'things stored on Roblox'], [/\bVoiceChatService\b|AudioDeviceInput/, 'voice'],
];
const ROBLOX_API = /\b(game|workspace|script|Instance|Enum|task|Vector3|Vector2|CFrame|Color3|UDim2?|TweenInfo|Ray|Region3|NumberRange|BrickColor|Random|warn|tick|time|wait|spawn|delay|plugin)\b/;
export function scriptKind(source: string): { kind: Kind; needs: string[] } {
  const code = source.replace(/--\[(=*)\[[\s\S]*?\]\1\]/g, '').replace(/--.*$/gm, ''), bare = code.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, '""');
  const needs = [...new Set(ONLY_ROBLOX.filter(([r, what]) => (what === 'web requests' ? /\bHttpService\b/.test(code) && /:(GetAsync|PostAsync|RequestAsync)\b/.test(bare) : r.test(code))).map(([, what]) => what))];
  return needs.length ? { kind: 'roblox', needs } : { kind: ROBLOX_API.test(bare) ? 'emulated' : 'luau', needs };
}
export const KIND_WORDS: Record<Kind, string> = { luau: 'Plain Luau: runs the same here as on Roblox', emulated: 'Uses Roblox’s API: runs here on StudioR’s emulation', roblox: 'Partly needs Roblox itself' };
