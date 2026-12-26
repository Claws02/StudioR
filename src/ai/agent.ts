import type { SceneDoc } from '@/scene/doc';
import { scriptsOf } from '@/scripting/project';
import { type ChatMessage, findJson, type Provider, type ToolCall, withoutThinking } from './providers/types';
import { type Role, systemPrompt } from './roles';
import { callTool, type LogEntry, type ToolContext, toolSchemas } from './tools';

/** How a model asks for tools: through its API, or written as JSON in its text for models without that. */
export type ToolMode = 'native' | 'text';
export interface AgentEvents { text?(delta: string): void; tool?(e: LogEntry): void; step?(n: number): void }
export interface AgentRun { text: string; steps: number; calls: number; failed: number; tokensIn: number; tokensOut: number; ended: 'done' | 'limit' | 'stopped'; messages: ChatMessage[] }

/** A few lines on what the project holds, so a model starts with the lay of the land. */
export function summary(doc: SceneDoc): string {
  const top = doc.children('root').filter((s) => s.children.length).map((s) => `${s.name}: ${doc.children(s.id).slice(0, 14).map((c) => `${c.name} (${c.cls})`).join(', ')}${s.children.length > 14 ? `, and ${s.children.length - 14} more` : ''}`);
  const scripts = scriptsOf(doc);
  return `"${doc.meta.name}", ${doc.size} instances.\n${top.join('\n')}\nScripts: ${scripts.slice(0, 40).map((s) => doc.path(s.id)).join(', ') || 'none'}${scripts.length > 40 ? `, and ${scripts.length - 40} more` : ''}`;
}
const RESULT_LIMIT = 9000;
const short = (v: unknown) => { const s = JSON.stringify(v); return s.length > RESULT_LIMIT ? s.slice(0, RESULT_LIMIT) + '… (cut: ask for less)' : s; };

const textTools = (names: string[]) => `\n\nTo use a tool, reply with only one JSON object and nothing else: {"tool": "name", "args": {…}}. You then get its result and can use another. When you are finished, reply in plain words with no JSON.\nTools:\n${toolSchemas(names).map((t) => { const p = t.function.parameters as { properties?: Record<string, { type?: string; enum?: string[]; description?: string }>; required?: string[] }; return `- ${t.function.name}(${Object.entries(p.properties ?? {}).map(([k, v]) => `${k}${p.required?.includes(k) ? '' : '?'}: ${v.enum ? v.enum.join('|') : (v.type ?? 'any')}`).join(', ')}): ${t.function.description}`; }).join('\n')}`;
function textCall(text: string, n: number): ToolCall | null {
  const j = findJson(withoutThinking(text)) as { tool?: unknown; name?: unknown; args?: unknown; arguments?: unknown } | undefined, name = j?.tool ?? (j?.args ?? j?.arguments ? j?.name : undefined);
  return typeof name === 'string' ? { id: `text_${n}`, name, args: j!.args ?? j!.arguments ?? {} } : null;
}
/** Keeps the conversation inside the model's memory: old tool results shrink first, the request and recent steps stay whole. */
export function fit(messages: ChatMessage[], limit: number): ChatMessage[] {
  const size = (m: ChatMessage) => (m.content.length + (m.calls ? JSON.stringify(m.calls).length : 0)) / 3.5 + (m.images?.length ?? 0) * 800;
  let total = messages.reduce((a, m) => a + size(m), 0);
  if (total <= limit) return messages;
  return messages.map((m, i) => {
    if (total <= limit || i >= messages.length - 6 || (m.role !== 'tool' && !(m.calls && JSON.stringify(m.calls).length > 1500))) return m;
    const next: ChatMessage = m.role === 'tool' ? { ...m, content: m.content.slice(0, 160) + '… (older result, shortened)' } : { ...m, calls: m.calls!.map((c) => ({ ...c, args: { note: 'shortened' } })) };
    total -= size(m) - size(next);
    return next;
  });
}

/** Lets one specialist work until it is done, a limit is reached or the person stops it. */
export async function runAgent(o: { provider: Provider; model: string; role: Role; task: string; ctx: ToolContext; mode: ToolMode; context: number; maxSteps?: number; history?: ChatMessage[]; images?: string[]; signal?: AbortSignal; on?: AgentEvents }): Promise<AgentRun> {
  const { role, ctx, mode } = o, max = o.maxSteps ?? 40, out: AgentRun = { text: '', steps: 0, calls: 0, failed: 0, tokensIn: 0, tokensOut: 0, ended: 'limit', messages: [] };
  const system = systemPrompt(role, summary(ctx.doc)) + (mode === 'text' ? textTools(role.tools) : '');
  const messages: ChatMessage[] = [{ role: 'system', content: system }, ...(o.history ?? []), { role: 'user', content: o.task, ...(o.images?.length ? { images: o.images } : {}) }];
  const seen = new Map<string, number>();
  for (let step = 1; step <= max; step++) {
    if (o.signal?.aborted) { out.ended = 'stopped'; break; }
    out.steps = step;
    o.on?.step?.(step);
    const r = await o.provider.chat({ model: o.model, messages: fit(messages, o.context * 0.7), temperature: role.temperature, ...(mode === 'native' ? { tools: toolSchemas(role.tools) } : {}), ...(o.signal ? { signal: o.signal } : {}), onText: (d) => o.on?.text?.(d) });
    out.tokensIn += r.tokensIn ?? 0; out.tokensOut += r.tokensOut ?? 0;
    const inText = r.calls.length ? null : textCall(r.text, step), calls = r.calls.length ? r.calls : inText ? [inText] : [];
    messages.push({ role: 'assistant', content: r.text, ...(r.calls.length ? { calls: r.calls } : {}) });
    if (!calls.length) { out.text = withoutThinking(r.text); out.ended = 'done'; break; }
    for (const c of calls) {
      if (o.signal?.aborted) break;
      const allowed = role.tools.includes(c.name), key = c.name + JSON.stringify(c.args);
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      const result = c.bad ? { ok: false, error: { code: 'bad_json', message: `The arguments were not valid JSON: ${c.bad}` } } : !allowed ? { ok: false, error: { code: 'not_your_tool', message: `The ${role.name} has no tool "${c.name}"`, hint: `Yours: ${role.tools.join(', ')}` } }
        : n > 3 ? { ok: false, error: { code: 'repeated', message: 'You made this exact call three times already', hint: 'Do something else, or finish and say what is stuck' } } : await callTool(ctx, c.name, c.args, o.on?.tool);
      out.calls++;
      if (!result.ok) out.failed++;
      messages.push(r.calls.length ? { role: 'tool', content: short(result), callId: c.id, name: c.name } : { role: 'user', content: `Result of ${c.name}: ${short(result)}` });
    }
  }
  if (out.ended === 'limit') out.text = `Stopped after ${max} steps. The work so far is in the project.`;
  out.messages = messages.slice(1);
  return out;
}
/** Asks for one JSON object, and asks again with the problem when it is not usable. */
export async function askJson<T>(p: Provider, model: string, system: string, user: string, check: (v: unknown) => { value: T } | { problem: string }, signal?: AbortSignal, tries = 3): Promise<T> {
  const messages: ChatMessage[] = [{ role: 'system', content: system }, { role: 'user', content: user }];
  let problem = '';
  for (let i = 0; i < tries; i++) {
    const r = await p.chat({ model, messages, json: true, temperature: 0.4, ...(signal ? { signal } : {}) }), j = findJson(withoutThinking(r.text));
    const c = j === undefined ? { problem: 'That was not JSON' } : check(j);
    if ('value' in c) return c.value;
    problem = c.problem;
    messages.push({ role: 'assistant', content: r.text.slice(0, 4000) }, { role: 'user', content: `${problem}. Reply with only the corrected JSON object.` });
  }
  throw new Error(`The model did not give a usable answer after ${tries} tries: ${problem}`);
}
