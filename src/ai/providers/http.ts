import { AiError, type ChatMessage, type ChatReply, type ChatRequest, type Connection, parseArgs, type Provider, type ToolCall } from './types';

async function ask(url: string, init: RequestInit, name: string): Promise<Response> {
  let r: Response;
  try { r = await fetch(url, init); } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    const u = new URL(url), blocked = typeof location !== 'undefined' && location.protocol === 'https:' && u.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    throw new AiError(`${name} did not answer at ${u.origin}`, blocked ? 'This page is secure (https) and that address is not, so the browser blocks it. Open StudioR from your own StudioR server instead, or give the AI server an https address.' : 'Check that it is running and lets this page in. For Ollama, set OLLAMA_ORIGINS to this page\'s address and restart it.');
  }
  if (r.ok) return r;
  const body = await r.text().catch(() => ''), msg = /"(?:message|error)"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(body)?.[1] ?? body.slice(0, 200);
  throw new AiError(`${name} answered ${r.status}${msg ? `: ${msg}` : ''}`, r.status === 401 || r.status === 403 ? 'It did not accept the request. Check the key on your StudioR server, or which pages it lets in.' : r.status === 404 ? 'Check the address and that the model is installed.' : r.status === 429 ? 'It is getting too many requests. Wait a moment.' : '');
}
async function* lines(r: Response): AsyncGenerator<string> {
  const reader = r.body!.getReader(), dec = new TextDecoder();
  let rest = '';
  for (;;) {
    const { done, value } = await reader.read();
    rest += dec.decode(value ?? new Uint8Array(), { stream: !done });
    const parts = rest.split('\n');
    rest = done ? '' : parts.pop()!;
    for (const p of parts) if (p.trim()) yield p.trim();
    if (done) return;
  }
}
const json = (body: unknown, signal?: AbortSignal, headers: Record<string, string> = {}): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), ...(signal ? { signal } : {}) });

type OaMessage = { role: string; content: unknown; tool_calls?: unknown[]; tool_call_id?: string };
export const toOpenAi = (m: ChatMessage): OaMessage => ({
  role: m.role,
  content: m.images?.length ? [{ type: 'text', text: m.content }, ...m.images.map((url) => ({ type: 'image_url', image_url: { url } }))] : m.content,
  ...(m.calls?.length ? { tool_calls: m.calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) } })) } : {}),
  ...(m.callId ? { tool_call_id: m.callId } : {}),
});

/** Anything that speaks OpenAI's chat completions: llama.cpp, LM Studio, vLLM, hosted services, or the StudioR server that adds the key. */
export function openAiProvider(c: Pick<Connection, 'name' | 'url'>, headers: Record<string, string> = {}, credentials?: RequestCredentials): Provider {
  const base = c.url.replace(/\/+$/, ''), extra = credentials ? { credentials } : {};
  return {
    async models() { const r = await ask(`${base}/models`, { headers, ...extra }, c.name), j = (await r.json()) as { data?: { id: string }[] }; return (j.data ?? []).map((m) => m.id).sort(); },
    async chat(q: ChatRequest): Promise<ChatReply> {
      const r = await ask(`${base}/chat/completions`, { ...json({ model: q.model, messages: q.messages.map(toOpenAi), stream: true, stream_options: { include_usage: true }, ...(q.tools?.length ? { tools: q.tools } : {}), ...(q.json ? { response_format: { type: 'json_object' } } : {}), ...(q.temperature !== undefined ? { temperature: q.temperature } : {}), ...(q.maxTokens ? { max_tokens: q.maxTokens } : {}) }, q.signal, headers), ...extra }, c.name);
      type Msg = { content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] };
      type Chunk = { choices?: { delta?: Msg; message?: Msg; finish_reason?: string | null }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } | null; error?: { message?: string } };
      let text = '', stop: string | undefined, usage: Chunk['usage'];
      const calls: { id: string; name: string; raw: string }[] = [];
      const take = (j: Chunk) => {
        if (j.error) throw new AiError(`${c.name}: ${j.error.message ?? 'failed while answering'}`);
        usage = j.usage ?? usage;
        const ch = j.choices?.[0], d = ch?.delta ?? ch?.message;
        if (ch?.finish_reason) stop = ch.finish_reason;
        if (d?.content) { text += d.content; q.onText?.(d.content); }
        d?.tool_calls?.forEach((t, i) => { const at = t.index ?? i, k = (calls[at] ??= { id: '', name: '', raw: '' }); if (t.id) k.id = t.id; if (t.function?.name) k.name += t.function.name; if (t.function?.arguments) k.raw += t.function.arguments; });
      };
      if ((r.headers.get('content-type') ?? '').includes('application/json')) take((await r.json()) as Chunk);
      else for await (const l of lines(r)) { if (!l.startsWith('data:')) continue; const d = l.slice(5).trim(); if (d === '[DONE]') break; take(JSON.parse(d) as Chunk); }
      return { text, calls: calls.filter((k) => k?.name).map((k, i): ToolCall => ({ id: k.id || `call_${Date.now().toString(36)}_${i}`, name: k.name, ...parseArgs(k.raw) })), ...(stop ? { stop } : {}), ...(usage?.prompt_tokens !== undefined ? { tokensIn: usage.prompt_tokens } : {}), ...(usage?.completion_tokens !== undefined ? { tokensOut: usage.completion_tokens } : {}) };
    },
  };
}

/** Ollama's own API. Unlike its OpenAI-style one, it lets us set the context length, which otherwise cuts long projects short. */
export function ollamaProvider(c: Pick<Connection, 'name' | 'url' | 'context'>): Provider {
  const base = c.url.replace(/\/+$/, '').replace(/\/v1$/, '');
  return {
    async models() { const r = await ask(`${base}/api/tags`, {}, c.name), j = (await r.json()) as { models?: { name: string }[] }; return (j.models ?? []).map((m) => m.name).sort(); },
    async chat(q: ChatRequest): Promise<ChatReply> {
      const messages = q.messages.map((m) => ({ role: m.role, content: m.content, ...(m.images?.length ? { images: m.images.map((i) => i.replace(/^data:[^,]*,/, '')) } : {}), ...(m.calls?.length ? { tool_calls: m.calls.map((k) => ({ function: { name: k.name, arguments: k.args ?? {} } })) } : {}), ...(m.role === 'tool' && m.name ? { tool_name: m.name } : {}) }));
      const r = await ask(`${base}/api/chat`, json({ model: q.model, messages, stream: true, ...(q.tools?.length ? { tools: q.tools } : {}), ...(q.json ? { format: 'json' } : {}), options: { num_ctx: c.context, ...(q.temperature !== undefined ? { temperature: q.temperature } : {}), ...(q.maxTokens ? { num_predict: q.maxTokens } : {}) } }, q.signal), c.name);
      let text = '', out: ChatReply = { text: '', calls: [] };
      const calls: ToolCall[] = [];
      for await (const l of lines(r)) {
        const j = JSON.parse(l) as { message?: { content?: string; tool_calls?: { function: { name: string; arguments: unknown } }[] }; error?: string; done?: boolean; done_reason?: string; prompt_eval_count?: number; eval_count?: number };
        if (j.error) throw new AiError(`${c.name}: ${j.error}`, /not support tools/.test(j.error) ? 'This model cannot use tools. Set "How it uses tools" to "Written in text".' : '');
        if (j.message?.content) { text += j.message.content; q.onText?.(j.message.content); }
        for (const t of j.message?.tool_calls ?? []) calls.push({ id: `call_${calls.length}_${Date.now().toString(36)}`, name: t.function.name, ...parseArgs(t.function.arguments) });
        if (j.done) out = { text: '', calls: [], ...(j.done_reason ? { stop: j.done_reason } : {}), ...(j.prompt_eval_count !== undefined ? { tokensIn: j.prompt_eval_count } : {}), ...(j.eval_count !== undefined ? { tokensOut: j.eval_count } : {}) };
      }
      return { ...out, text, calls };
    },
  };
}
