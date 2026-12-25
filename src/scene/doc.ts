import { type PropValue, type Props, valueEquals } from './values/types';
import { defaultValue, propInfo } from './reflection';

/** One Roblox instance. Treated as immutable: an edit replaces the node object, so views can compare by identity. */
export interface Node {
  readonly id: string;
  readonly cls: string;
  readonly name: string;
  readonly parent: string | null;
  readonly children: readonly string[];
  /** Explicit properties only, keyed by script-facing name. Anything missing takes the engine default. */
  readonly props: Readonly<Props>;
  readonly attrs: Readonly<Props>;
  readonly tags: readonly string[];
}

export interface DocMeta {
  name: string;
  /** <Meta> entries from an imported file, written back on export. */
  fileMeta: Record<string, string>;
  createdAt: number;
}

export interface DocJson {
  format: 'studior-project';
  version: 1;
  meta: DocMeta;
  next: number;
  nodes: Node[];
}

export type Op =
  | { k: 'add'; nodes: Node[]; parent: string; index: number }
  | { k: 'remove'; id: string }
  | { k: 'props'; id: string; set: Record<string, PropValue | null> }
  | { k: 'attrs'; id: string; set: Record<string, PropValue | null> }
  | { k: 'tags'; id: string; tags: string[] }
  | { k: 'name'; id: string; name: string }
  | { k: 'move'; id: string; parent: string; index: number };

export interface Transaction {
  label: string;
  source: string;
  at: number;
  redo: Op[];
  undo: Op[];
}

export interface DocChange {
  /** Nodes whose own data changed or that were added. */
  touched: Set<string>;
  removed: Set<string>;
  /** True when the tree itself changed shape. */
  structural: boolean;
  /** True when the whole document was replaced. */
  reset: boolean;
}

export const ROOT = 'root';
const HISTORY_LIMIT = 300;
/** Properties that identify one instance in Roblox's own systems, so a copy must not carry them. */
const IDENTITY_PROPS = ['UniqueId', 'HistoryId', 'ScriptGuid'];

export class SceneDoc {
  private nodes = new Map<string, Node>();
  private next = 1;
  meta: DocMeta = { name: 'Untitled', fileMeta: {}, createdAt: Date.now() };
  private undoStack: Transaction[] = [];
  private redoStack: Transaction[] = [];
  private open: { tx: Transaction; change: DocChange; depth: number } | null = null;
  private listeners = new Set<(c: DocChange) => void>();
  /** Increases with every change. */
  revision = 0;

  constructor() {
    this.nodes.set(ROOT, { id: ROOT, cls: 'DataModel', name: 'game', parent: null, children: [], props: {}, attrs: {}, tags: [] });
  }

  // ------------------------------------------------------------ reading
  get(id: string): Node | undefined { return this.nodes.get(id); }
  need(id: string): Node {
    const n = this.nodes.get(id);
    if (!n) throw new Error(`No instance with id "${id}"`);
    return n;
  }
  has(id: string) { return this.nodes.has(id); }
  get size() { return this.nodes.size - 1; }
  get root() { return this.need(ROOT); }
  all(): IterableIterator<Node> { return this.nodes.values(); }

  children(id: string): Node[] { return this.need(id).children.map((c) => this.need(c)); }
  childNamed(id: string, name: string): Node | undefined { return this.children(id).find((c) => c.name === name); }

  *walk(id: string = ROOT): Generator<Node> {
    const n = this.nodes.get(id);
    if (!n) return;
    yield n;
    for (const c of n.children) yield* this.walk(c);
  }

  /** Explicit value, else the engine default. */
  prop(id: string, name: string): PropValue | null {
    const n = this.need(id);
    return n.props[name] ?? defaultValue(n.cls, name);
  }

  isAncestor(ancestor: string, id: string): boolean {
    for (let p = this.nodes.get(id)?.parent ?? null; p; p = this.nodes.get(p)?.parent ?? null) if (p === ancestor) return true;
    return false;
  }

  service(cls: string): Node | undefined { return this.children(ROOT).find((c) => c.cls === cls); }

  /** Roblox-style path, e.g. Workspace.Map.Door */
  path(id: string): string {
    const parts: string[] = [];
    for (let n = this.nodes.get(id); n && n.id !== ROOT; n = n.parent ? this.nodes.get(n.parent) : undefined) parts.unshift(n.name);
    return parts.join('.') || 'game';
  }

  /** Finds an instance by "Workspace.Map.Door" or "game/Workspace/Map/Door". The first match by order wins, as in Roblox. */
  find(path: string): Node | undefined {
    const parts = path.split(path.includes('/') ? '/' : '.').filter(Boolean);
    if (parts[0] === 'game') parts.shift();
    if (parts[0] === 'workspace') parts[0] = 'Workspace';
    let n: Node | undefined = this.root;
    for (const p of parts) {
      n = this.childNamed(n.id, p) ?? (n.id === ROOT ? this.service(p) : undefined);
      if (!n) return undefined;
    }
    return n;
  }

  /** Selected ids without those that already sit under another selected id. */
  topmost(ids: Iterable<string>): string[] {
    const set = new Set(ids);
    return [...set].filter((id) => this.nodes.has(id) && ![...set].some((o) => o !== id && this.isAncestor(o, id)));
  }

  // ------------------------------------------------------------ listening
  subscribe(fn: (c: DocChange) => void) {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }
  private emit(c: DocChange) {
    this.revision++;
    for (const l of [...this.listeners]) l(c);
  }

  // ------------------------------------------------------------ editing
  newId() { return 'n' + (this.next++).toString(36); }

  /** Groups edits into one undo step. If fn throws, every edit made inside it is rolled back. */
  transact<T>(label: string, fn: () => T, source = 'user'): T {
    if (this.open) {
      this.open.depth++;
      try { return fn(); } finally { this.open.depth--; }
    }
    const tx: Transaction = { label, source, at: Date.now(), redo: [], undo: [] };
    this.open = { tx, change: { touched: new Set(), removed: new Set(), structural: false, reset: false }, depth: 0 };
    try {
      const out = fn();
      const { change } = this.open;
      this.open = null;
      if (tx.redo.length) {
        this.undoStack.push(tx);
        if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
        this.redoStack = [];
        this.emit(change);
      }
      return out;
    } catch (e) {
      const { change } = this.open!;
      for (const op of tx.undo.reverse()) this.raw(op, change);
      this.open = null;
      if (tx.redo.length) this.emit(change);
      throw e;
    }
  }

  private run(op: Op) {
    if (!this.open) { this.transact(op.k, () => this.run(op)); return; }
    const inv = this.raw(op, this.open.change);
    this.open.tx.redo.push(op);
    this.open.tx.undo.push(inv);
  }

  /** Folds the newest undo step into the one before it, so a drag is one undo. */
  mergeLast(since: number) {
    while (this.undoStack.length > since + 1) {
      const b = this.undoStack.pop()!, a = this.undoStack[this.undoStack.length - 1]!;
      a.redo.push(...b.redo);
      a.undo.push(...b.undo);
    }
  }
  get undoDepth() { return this.undoStack.length; }

  private raw(op: Op, change: DocChange): Op {
    switch (op.k) {
      case 'add': {
        const parent = this.need(op.parent);
        for (const n of op.nodes) {
          if (this.nodes.has(n.id)) throw new Error(`Duplicate id ${n.id}`);
          this.nodes.set(n.id, n);
          change.touched.add(n.id);
          change.removed.delete(n.id);
        }
        const top = op.nodes[0]!;
        this.nodes.set(top.id, { ...top, parent: parent.id });
        const children = [...parent.children];
        children.splice(op.index, 0, top.id);
        this.nodes.set(parent.id, { ...parent, children });
        change.touched.add(parent.id);
        change.structural = true;
        return { k: 'remove', id: top.id };
      }
      case 'remove': {
        const n = this.need(op.id);
        if (!n.parent) throw new Error('The game itself cannot be removed');
        const nodes = [...this.walk(op.id)];
        const parent = this.need(n.parent);
        const index = parent.children.indexOf(op.id);
        for (const x of nodes) { this.nodes.delete(x.id); change.removed.add(x.id); change.touched.delete(x.id); }
        this.nodes.set(parent.id, { ...parent, children: parent.children.filter((c) => c !== op.id) });
        change.touched.add(parent.id);
        change.structural = true;
        return { k: 'add', nodes, parent: parent.id, index };
      }
      case 'props': case 'attrs': {
        const n = this.need(op.id);
        const field = op.k;
        const next: Props = { ...n[field] };
        const inverse: Record<string, PropValue | null> = {};
        for (const [k, v] of Object.entries(op.set)) {
          inverse[k] = next[k] ?? null;
          if (v === null) delete next[k]; else next[k] = v;
        }
        this.nodes.set(n.id, { ...n, [field]: next });
        change.touched.add(n.id);
        return { k: field, id: n.id, set: inverse };
      }
      case 'tags': {
        const n = this.need(op.id);
        this.nodes.set(n.id, { ...n, tags: [...op.tags] });
        change.touched.add(n.id);
        return { k: 'tags', id: n.id, tags: [...n.tags] };
      }
      case 'name': {
        const n = this.need(op.id);
        this.nodes.set(n.id, { ...n, name: op.name });
        change.touched.add(n.id);
        change.structural = true;
        return { k: 'name', id: n.id, name: n.name };
      }
      case 'move': {
        const n = this.need(op.id);
        const from = this.need(n.parent!);
        const index = from.children.indexOf(n.id);
        this.nodes.set(from.id, { ...from, children: from.children.filter((c) => c !== n.id) });
        const to = this.need(op.parent);
        const children = [...to.children];
        children.splice(op.index, 0, n.id);
        this.nodes.set(to.id, { ...to, children });
        this.nodes.set(n.id, { ...n, parent: to.id });
        change.touched.add(from.id).add(to.id).add(n.id);
        change.structural = true;
        return { k: 'move', id: n.id, parent: from.id, index };
      }
    }
  }

  create(cls: string, parent: string, init: { name?: string; props?: Props; attrs?: Props; tags?: string[]; index?: number } = {}): string {
    const id = this.newId();
    const node: Node = { id, cls, name: init.name ?? cls, parent, children: [], props: { ...init.props }, attrs: { ...init.attrs }, tags: [...(init.tags ?? [])] };
    this.run({ k: 'add', nodes: [node], parent, index: init.index ?? this.need(parent).children.length });
    return id;
  }
  remove(id: string) { this.run({ k: 'remove', id }); }
  setProps(id: string, set: Record<string, PropValue | null>) {
    const n = this.need(id);
    const changed = Object.fromEntries(Object.entries(set).filter(([k, v]) => (v === null ? k in n.props : !valueEquals(n.props[k], v))));
    if (Object.keys(changed).length) this.run({ k: 'props', id, set: changed });
  }
  setProp(id: string, name: string, v: PropValue | null) { this.setProps(id, { [name]: v }); }
  setAttrs(id: string, set: Record<string, PropValue | null>) { this.need(id); this.run({ k: 'attrs', id, set }); }
  setTags(id: string, tags: string[]) { this.need(id); this.run({ k: 'tags', id, tags: [...new Set(tags)] }); }
  rename(id: string, name: string) { if (this.need(id).name !== name) this.run({ k: 'name', id, name }); }
  move(id: string, parent: string, index?: number) {
    if (id === parent || this.isAncestor(id, parent)) throw new Error('An instance cannot be placed inside itself');
    const to = this.need(parent);
    const same = this.need(id).parent === parent;
    const max = to.children.length - (same ? 1 : 0);
    this.run({ k: 'move', id, parent, index: Math.max(0, Math.min(index ?? max, max)) });
  }

  /** Copies subtrees. References between copied instances point at the copies; others keep their target. */
  copyNodes(ids: string[]): Node[][] {
    return this.topmost(ids).map((id) => [...this.walk(id)]);
  }
  paste(groups: readonly (readonly Node[])[], parent: string): string[] {
    const map = new Map<string, string>();
    for (const g of groups) for (const n of g) map.set(n.id, this.newId());
    const tops: string[] = [];
    for (const g of groups) {
      const nodes = g.map((n): Node => {
        const props: Props = {};
        for (const [k, v] of Object.entries(n.props)) {
          if (IDENTITY_PROPS.includes(k)) continue;
          if (v.t === 'Ref' && v.v) props[k] = { t: 'Ref', v: map.get(v.v) ?? (this.has(v.v) ? v.v : null) };
          else props[k] = v;
        }
        return { ...n, id: map.get(n.id)!, parent: n.parent ? (map.get(n.parent) ?? null) : null, children: n.children.map((c) => map.get(c)!), props };
      });
      this.run({ k: 'add', nodes, parent, index: this.need(parent).children.length });
      tops.push(nodes[0]!.id);
    }
    return tops;
  }

  // ------------------------------------------------------------ history
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  get history(): readonly Transaction[] { return this.undoStack; }
  undo(): Transaction | null {
    const tx = this.undoStack.pop();
    if (!tx) return null;
    const change: DocChange = { touched: new Set(), removed: new Set(), structural: false, reset: false };
    for (let i = tx.undo.length - 1; i >= 0; i--) this.raw(tx.undo[i]!, change);
    this.redoStack.push(tx);
    this.emit(change);
    return tx;
  }
  redo(): Transaction | null {
    const tx = this.redoStack.pop();
    if (!tx) return null;
    const change: DocChange = { touched: new Set(), removed: new Set(), structural: false, reset: false };
    for (const op of tx.redo) this.raw(op, change);
    this.undoStack.push(tx);
    this.emit(change);
    return tx;
  }

  // ------------------------------------------------------------ whole document
  toJSON(): DocJson {
    return { format: 'studior-project', version: 1, meta: structuredClone(this.meta), next: this.next, nodes: [...this.walk()] };
  }
  /** Replaces everything. Clears undo history unless keepHistory is set (used by checkpoint restore). */
  load(json: DocJson) {
    if (json.format !== 'studior-project' || json.version !== 1) throw new Error('This is not a StudioR project file');
    const nodes = new Map(json.nodes.map((n) => [n.id, n]));
    if (!nodes.has(ROOT)) throw new Error('The project file has no root');
    for (const n of json.nodes) {
      for (const c of n.children) if (nodes.get(c)?.parent !== n.id) throw new Error(`The project file is damaged near "${n.name}"`);
      if (n.parent && !nodes.has(n.parent)) throw new Error(`The project file is damaged near "${n.name}"`);
    }
    this.nodes = nodes;
    this.next = json.next;
    this.meta = structuredClone(json.meta);
    this.undoStack = [];
    this.redoStack = [];
    this.emit({ touched: new Set(nodes.keys()), removed: new Set(), structural: true, reset: true });
  }
}

/** Sets a property by any of its names, checking it exists, is settable and has the right type. */
export function checkedProp(doc: SceneDoc, id: string, name: string): { name: string; type: PropValue['t']; enumName?: string } {
  const n = doc.need(id);
  const info = propInfo(n.cls, name);
  if (!info) throw new Error(`${n.cls} has no property "${name}"`);
  if (info.readOnly) throw new Error(`${n.cls}.${info.name} is read-only`);
  return { name: info.name, type: info.fileType, ...(info.enumName ? { enumName: info.enumName } : {}) };
}
