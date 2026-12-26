import { deviceProvider } from './device';
import { ollamaProvider, openAiProvider } from './http';
import type { Connection, Provider } from './types';

export * from './types';
export function provider(c: Connection, server?: { url: string; headers: Record<string, string> }): Provider {
  if (c.kind === 'ollama') return ollamaProvider(c);
  if (c.kind === 'device') return deviceProvider();
  if (c.kind === 'server') return openAiProvider({ name: c.name, url: `${(server?.url ?? '').replace(/\/+$/, '')}/api/ai/${encodeURIComponent(c.url)}` }, server?.headers, 'include');
  return openAiProvider(c);
}
