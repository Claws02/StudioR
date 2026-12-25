let lib: Promise<typeof import('@johnnymorganz/stylua/web')> | null = null;

/** Formats Luau with StyLua, the formatter most Roblox teams use. Loaded only when first asked for. */
export async function formatLuau(source: string, wasm?: Uint8Array): Promise<string> {
  lib ??= (async () => { const m = await import('@johnnymorganz/stylua/web'); await m.default(wasm ? { module_or_path: wasm } : undefined); return m; })();
  const m = await lib;
  const c = m.Config.new();
  c.syntax = m.LuaVersion.Luau;
  c.indent_type = m.IndentType.Tabs;
  c.column_width = 110;
  return m.formatCode(source, c, undefined, m.OutputVerification.None);
}
