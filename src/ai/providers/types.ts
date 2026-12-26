/** One shape for every AI service, local or remote. Nothing above this file knows which one is in use. */
export interface ToolCall { id: string; name: string; args: unknown; /** Set when the model's arguments were not valid JSON. */ bad?: string }
export interface ChatMessage { role: 'system' | 'user' | 'assistant' | 'tool'; content: string; images?: string[]; calls?: ToolCall[]; callId?: string; name?: string }
export interface ToolSpec { type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }
export interface ChatRequest { model: string; messages: ChatMessage[]; tools?: ToolSpec[]; json?: boolean; temperature?: number; maxTokens?: number; signal?: AbortSignal; onText?(delta: string): void }
export interface ChatReply { text: string; calls: ToolCall[]; tokensIn?: number; tokensOut?: number; stop?: string }
export interface Provider { chat(r: ChatRequest): Promise<ChatReply>; models(): Promise<string[]> }
export type ProviderKind = 'ollama' | 'openai' | 'server' | 'device';
/** What is saved for a connection. There is no place for a key here, on purpose: keys live on the person's own StudioR server. */
export interface Connection { id: string; name: string; kind: ProviderKind; url: string; context: number }
export class AiError extends Error { constructor(message: string, readonly hint = '') { super(message); } }

export const PRESETS: { name: string; kind: ProviderKind; url: string; note: string }[] = [
  { name: 'Ollama', kind: 'ollama', url: 'http://localhost:11434', note: 'Free. Runs on a Mac, PC or Linux computer.' },
  { name: 'llama.cpp server', kind: 'openai', url: 'http://localhost:8080/v1', note: 'Free. Start it with llama-server --jinja, so tools work.' },
  { name: 'LM Studio', kind: 'openai', url: 'http://localhost:1234/v1', note: 'Free app for Mac and PC. Turn on its local server and CORS.' },
  { name: 'My StudioR server', kind: 'server', url: '', note: 'For services that need a key. The key stays on your server.' },
  { name: 'On this device', kind: 'device', url: '', note: 'Runs a small model file inside the browser. Experimental.' },
];

export function parseArgs(raw: unknown): { args: unknown; bad?: string } {
  if (typeof raw !== 'string') return { args: raw ?? {} };
  if (!raw.trim()) return { args: {} };
  try { return { args: JSON.parse(raw) }; } catch { const j = findJson(raw); return j === undefined ? { args: {}, bad: raw.slice(0, 400) } : { args: j }; }
}
/** The first complete JSON value inside a text. Small models like to wrap their JSON in words. */
export function findJson(text: string): unknown {
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '{' && text[i] !== '[') continue;
    let depth = 0, str = false;
    for (let j = i; j < text.length; j++) {
      const c = text[j]!;
      if (str) { if (c === '\\') j++; else if (c === '"') str = false; continue; }
      if (c === '"') str = true; else if (c === '{' || c === '[') depth++; else if ((c === '}' || c === ']') && --depth === 0) { try { return JSON.parse(text.slice(i, j + 1)); } catch { break; } }
    }
  }
  return undefined;
}
/** Hides the reasoning some models print before their answer. */
export const withoutThinking = (s: string) => s.replace(/<think(?:ing)?>[\s\S]*?(<\/think(?:ing)?>|$)/gi, '').trim();
