import { useSyncExternalStore } from 'react';
import { checkpoint, exportFile } from '@/app/project';
import { loadIndex, loadPage } from '@/components/Docs';
import { editor } from '@/editor/editor';
import { checker } from '@/scripting/checker';
import { kv } from '@/storage/db';
import { runAgent, type ToolMode } from './agent';
import { type GameReport, generateGame, keepDocument, type StepState, type Team } from './generate';
import { type Connection, type ChatMessage, provider, AiError } from './providers';
import { type RoleId, ROLES, roleFor } from './roles';
import { type LogEntry, TOOLS, type PlayReport, type ToolContext } from './tools';

/** The assistant as the app sees it: settings, the conversation, running work and permission questions. */
export interface Assignment { connection: string; model: string; mode: ToolMode }
export interface AiSettings { connections: Connection[]; main: Assignment | null; roles: Partial<Record<RoleId, Assignment>>; allowDeletes: boolean }
export interface Entry { id: number; who: 'you' | 'ai' | 'note'; role?: RoleId; text: string; tools: LogEntry[]; steps?: StepState[]; report?: GameReport; error?: { text: string; hint: string }; undo?: number; tokens?: number }
export interface Question { title: string; detail: string; answer(yes: boolean): void }

const DEFAULTS: AiSettings = { connections: [], main: null, roles: {}, allowDeletes: false };
class Studio {
  settings: AiSettings = DEFAULTS;
  log: Entry[] = [];
  question: Question | null = null;
  working: { role: RoleId | 'generate'; abort: AbortController } | null = null;
  private history: ChatMessage[] = [];
  private next = 1;
  private version = 0;
  private listeners = new Set<() => void>();
  private loadedFor: string | null | undefined;
  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  get = () => this.version;
  bump() { this.version++; for (const l of [...this.listeners]) l(); }

  async load() {
    if (this.loadedFor === undefined) this.settings = { ...DEFAULTS, ...((await kv.get<AiSettings>('ai').catch(() => undefined)) ?? {}) };
    if (this.loadedFor !== editor.projectId) { this.loadedFor = editor.projectId; this.log = (await kv.get<Entry[]>(`chat:${editor.projectId}`).catch(() => undefined)) ?? []; this.next = Math.max(0, ...this.log.map((e) => e.id)) + 1; this.history = []; }
    this.bump();
  }
  private keep() { void kv.set(`chat:${editor.projectId}`, this.log.slice(-60).map((e) => ({ ...e, tools: e.tools.map((t) => ({ ...t, result: t.result.ok ? { ok: true } : t.result, args: null })) }))).catch(() => {}); }
  async save(s: Partial<AiSettings>) { this.settings = { ...this.settings, ...s }; this.bump(); await kv.set('ai', this.settings); }
  clear() { this.log = []; this.history = []; this.keep(); this.bump(); }

  /** The model for a role: its own if one is set, otherwise the main one. */
  member(role: RoleId) {
    const a = this.settings.roles[role] ?? this.settings.main, c = a && this.settings.connections.find((x) => x.id === a.connection);
    return a && c && a.model ? { provider: provider(c, serverInfo()), model: a.model, mode: a.mode, context: c.context } : null;
  }
  get connected() { return this.member('architect') !== null; }
  private add(e: Omit<Entry, 'id' | 'tools'>): Entry { const x: Entry = { id: this.next++, tools: [], ...e }; this.log.push(x); this.bump(); return x; }

  context(source: string, made = new Set<string>()): ToolContext {
    const doc = editor.doc;
    return {
      doc, source, made,
      approve: (r) => (r.tool === 'delete_object' && this.settings.allowDeletes ? Promise.resolve(true) : new Promise((ok) => { this.question = { title: r.title, detail: r.detail, answer: (yes) => { this.question = null; this.bump(); ok(yes); } }; editor.set({ panel: 'ai' }); this.bump(); })),
      validate: async () => (await checker.checkAll(doc)).flatMap((s) => s.problems.map((p) => ({ path: s.path, line: p.l0 + 1, severity: p.severity, message: p.message }))),
      playTest: (seconds) => playTest(seconds),
      exportPlace: (f) => { const r = exportFile(f); return { name: r.name, bytes: r.bytes.length, notes: r.notes }; },
      docs: lookup,
      checkpoint: (label) => checkpoint(label, true),
      ...(publisher ? { publish: publisher } : {}),
    };
  }

  /** Runs one request. `role` picks a specialist; without one, the words decide. */
  async send(text: string, role?: RoleId, images?: string[]) {
    if (this.working || !text.trim()) return;
    this.add({ who: 'you', text });
    const id = role ?? roleFor(text), m = this.member(id);
    if (!m) { this.add({ who: 'note', text: 'No AI model is connected, so this kind of request cannot run yet. "Make a game" works without one, and so does every other part of StudioR.' }); this.keep(); return; }
    const abort = new AbortController(), doc = editor.doc;
    this.working = { role: id, abort };
    const e = this.add({ who: 'ai', role: id, text: '' }), before = doc.undoDepth;
    try {
      await checkpoint(`Before: ${text.slice(0, 40)}`, true);
      const run = await runAgent({ ...m, role: ROLES[id], task: text, ctx: this.context(ROLES[id].name), history: this.history.slice(-8), ...(images?.length ? { images } : {}), signal: abort.signal, on: { text: (d) => { e.text += d; this.bump(); }, step: () => { e.text = ''; this.bump(); }, tool: (l) => { e.tools.push(l); this.bump(); } } });
      e.text = run.text || (run.ended === 'stopped' ? 'Stopped.' : 'Done.');
      e.tokens = run.tokensIn + run.tokensOut;
      this.history.push({ role: 'user', content: text }, { role: 'assistant', content: e.text });
    } catch (x) { this.fail(e, x); }
    if (doc.undoDepth > before) e.undo = doc.undoDepth - before;
    this.working = null;
    this.keep();
    this.bump();
  }

  /** The whole workflow. Works with no model; uses the connected ones where they help. */
  async generate(request: string) {
    if (this.working || !request.trim()) return;
    this.add({ who: 'you', text: request });
    const abort = new AbortController(), doc = editor.doc, team: Team | null = this.connected ? { get: (r) => this.member(r) } : null;
    this.working = { role: 'generate', abort };
    const e = this.add({ who: 'ai', role: 'manager', text: '' }), before = doc.undoDepth;
    try {
      const r = await generateGame(request, { ctx: this.context('Game generator'), team, signal: abort.signal, onStep: (s) => { e.steps = s; this.bump(); }, events: () => ({ tool: (l) => { e.tools.push(l); this.bump(); } }) });
      keepDocument(doc, r.document, 'Game generator');
      e.report = r;
      e.text = `${r.design.title} is ready to play.${r.missing.length ? ` Not built yet: ${r.missing.join(', ')}.` : ''}`;
      const spawn = [...doc.all()].find((n) => n.cls === 'SpawnLocation');
      if (spawn) { editor.select([]); editor.focusView([spawn.id], r.design.genre === 'obby' ? 110 : 90); }
    } catch (x) { this.fail(e, x); }
    if (doc.undoDepth > before) e.undo = doc.undoDepth - before;
    this.working = null;
    this.keep();
    this.bump();
  }
  stop() { this.working?.abort.abort(); this.question?.answer(false); }
  undo(e: Entry) { for (let i = 0; i < (e.undo ?? 0); i++) editor.doc.undo(); delete e.undo; this.add({ who: 'note', text: 'Those changes are undone.' }); this.keep(); }
  private fail(e: Entry, x: unknown) {
    if ((x as Error).name === 'AbortError') { e.text ||= 'Stopped. What was finished is still in the project.'; return; }
    e.error = { text: x instanceof Error ? x.message : String(x), hint: x instanceof AiError ? x.hint : '' };
  }
}
export const studio = new Studio();
export const useStudio = () => useSyncExternalStore(studio.subscribe, studio.get, studio.get);

/** Set by the Roblox side once an account is connected. */
let publisher: ToolContext['publish'];
export const setPublisher = (p: ToolContext['publish']) => { publisher = p; };
let serverInfo: () => { url: string; headers: Record<string, string> } = () => ({ url: '', headers: {} });
export const serverConnection = () => serverInfo();
export const setServerInfo = (f: typeof serverInfo) => { serverInfo = f; };

/** Plays the project without a screen and reports what happened. */
export async function playTest(seconds: number): Promise<PlayReport> {
  const { PlaySession, memoryStore } = await import('@/preview/session'), lines: { level: string; text: string; script: string }[] = [];
  const s = await PlaySession.start(editor.doc, { out: (l) => lines.push(l), store: memoryStore() }, { seed: 1 });
  try {
    // In slices, so the page stays alive while it runs.
    for (let t = 0; t < seconds; t += 0.25) { s.run(0.25); await new Promise((r) => setTimeout(r, 0)); }
    const of = (k: string) => lines.filter((l) => l.level === k).slice(0, 30).map((l) => `${l.script}: ${l.text}`);
    return { seconds, errors: of('error'), warnings: of('warn'), printed: of('print'), grounded: s.character()?.grounded ?? false };
  } finally { s.stop(); }
}
async function lookup(q: string): Promise<unknown> {
  const [name = '', member] = q.replace(/\(.*$/, '').split(/[.:]/), page = await loadPage(name);
  if (page) { const list = member ? page.m.filter((m) => m.n === member) : page.m; return { name: page.n, kind: page.k, summary: page.s, members: list.slice(0, 60).map((m) => (member || list.length < 12 ? { name: m.n, type: m.t, summary: m.s, details: m.d?.slice(0, 1500), example: m.x?.slice(0, 1500) } : `${m.n}: ${m.t}`)) }; }
  const near = (await loadIndex()).entries.filter((e) => e[1].toLowerCase().includes(name.toLowerCase()) || ` ${e[4]} `.toLowerCase().includes(` ${name.toLowerCase()} `)).slice(0, 8);
  return near.length ? { similar: near.map((e) => ({ name: e[1], kind: e[0], summary: e[2] })) } : null;
}
export const toolTitle = (name: string) => { const t = TOOLS.find((x) => x.name === name)?.name ?? name; return t.replace(/_/g, ' '); };
