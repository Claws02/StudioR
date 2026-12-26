import type { Wllama } from '@wllama/wllama';
import { AiError, type ChatReply, type ChatRequest, type Provider, type ToolCall, parseArgs } from './types';
import { toOpenAi } from './http';

/** llama.cpp inside the page (wllama, MIT). The model file comes from the person; StudioR ships none. */
let engine: Wllama | null = null;
export let loaded = '';
export async function loadModel(from: File | string, context: number, progress: (share: number) => void): Promise<{ name: string; gpu: boolean; threads: number }> {
  const { Wllama: W, LoggerWithoutDebug } = await import('@wllama/wllama'), wasm = (await import('@wllama/wllama/esm/wasm/wllama.wasm?url')).default;
  await unloadModel();
  const w = new W({ default: wasm }, { logger: LoggerWithoutDebug });
  try {
    if (typeof from === 'string') await w.loadModelFromUrl(from, { n_ctx: context, progressCallback: ({ loaded: a, total }: { loaded: number; total: number }) => progress(total ? a / total : 0) });
    else { progress(0.5); await w.loadModel([from], { n_ctx: context }); }
  } catch (e) { await w.exit().catch(() => {}); throw new AiError(`The model did not load: ${e instanceof Error ? e.message : String(e)}`, 'It may be too large for this device. Try a smaller file, such as a 1 to 2 GB Q4 model.'); }
  engine = w;
  loaded = typeof from === 'string' ? from.split('/').pop()! : from.name;
  progress(1);
  return { name: loaded, gpu: w.isSupportWebGPU(), threads: w.getNumThreads() };
}
export async function unloadModel() { const w = engine; engine = null; loaded = ''; await w?.exit().catch(() => {}); }
export const deviceProvider = (): Provider => ({
  models: async () => (loaded ? [loaded] : []),
  async chat(q: ChatRequest): Promise<ChatReply> {
    if (!engine) throw new AiError('No model is loaded on this device', 'Choose a .gguf model file in AI settings.');
    const base = { messages: q.messages.map(toOpenAi), max_tokens: q.maxTokens ?? 2048, ...(q.temperature !== undefined ? { temperature: q.temperature } : {}), ...(q.tools?.length ? { tools: q.tools } : {}), ...(q.signal ? { abortSignal: q.signal } : {}) };
    const stream = (await engine.createChatCompletion({ ...base, stream: true } as never)) as unknown as AsyncIterable<{ choices: { delta?: { content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string | null }[] }>;
    let text = '', stop = '';
    const calls: { id: string; name: string; raw: string }[] = [];
    for await (const j of stream) {
      const ch = j.choices[0], d = ch?.delta;
      if (ch?.finish_reason) stop = ch.finish_reason;
      if (d?.content) { text += d.content; q.onText?.(d.content); }
      d?.tool_calls?.forEach((t, i) => { const k = (calls[t.index ?? i] ??= { id: '', name: '', raw: '' }); if (t.id) k.id = t.id; if (t.function?.name) k.name += t.function.name; if (t.function?.arguments) k.raw += t.function.arguments; });
    }
    return { text, stop, calls: calls.filter((k) => k?.name).map((k, i): ToolCall => ({ id: k.id || `call_${i}`, name: k.name, ...parseArgs(k.raw) })) };
  },
});
