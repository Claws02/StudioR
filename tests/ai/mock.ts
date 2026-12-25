import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export type Reply = { text?: string; calls?: [name: string, args: unknown][]; status?: number; raw?: string };
type Seen = { url: string; body: any; headers: IncomingMessage['headers'] };
/** Stands in for an AI server: speaks OpenAI's streaming format and Ollama's, with scripted answers. No real model is involved. */
export async function mockAi(script: Reply[] | ((body: any, n: number) => Reply)) {
  const seen: Seen[] = [];
  const srv: Server = createServer((q, r) => {
    let raw = '';
    q.on('data', (d) => (raw += d));
    q.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      if (q.method === 'GET') { r.writeHead(200, { 'content-type': 'application/json' }).end(q.url!.includes('tags') ? '{"models":[{"name":"b:7b"},{"name":"a:3b"}]}' : '{"data":[{"id":"z"},{"id":"m"}]}'); return; }
      const a = typeof script === 'function' ? script(body, seen.length) : (script[seen.length] ?? { text: 'Done.' });
      seen.push({ url: q.url!, body, headers: q.headers });
      if (a.status) { r.writeHead(a.status, { 'content-type': 'application/json' }).end(a.raw ?? '{"error":{"message":"nope"}}'); return; }
      if (q.url!.startsWith('/api/chat')) {
        r.writeHead(200, { 'content-type': 'application/x-ndjson' });
        for (const w of (a.text ?? '').match(/[\s\S]{1,7}/g) ?? []) r.write(JSON.stringify({ message: { content: w }, done: false }) + '\n');
        if (a.calls) r.write(JSON.stringify({ message: { content: '', tool_calls: a.calls.map(([name, args]) => ({ function: { name, arguments: args } })) }, done: false }) + '\n');
        r.end(JSON.stringify({ message: { content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 10, eval_count: 5 }) + '\n');
        return;
      }
      r.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (delta: object, finish: string | null = null) => r.write(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: finish }] })}\n\n`);
      for (const w of (a.text ?? '').match(/[\s\S]{1,7}/g) ?? []) send({ content: w });
      a.calls?.forEach(([name, args], i) => {
        send({ tool_calls: [{ index: i, id: `c${seen.length}_${i}`, function: { name, arguments: '' } }] });
        for (const w of (typeof args === 'string' ? args : JSON.stringify(args)).match(/[\s\S]{1,9}/g) ?? []) send({ tool_calls: [{ index: i, function: { arguments: w } }] });
      });
      send({}, a.calls ? 'tool_calls' : 'stop');
      r.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } })}\n\n`);
      r.end('data: [DONE]\n\n');
    });
  });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, seen, close: () => new Promise((ok) => srv.close(ok)) };
}
