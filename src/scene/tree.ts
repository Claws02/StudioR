import type { Node } from './doc';
import type { PropValue, Props } from './values/types';
import { defaultValue } from './reflection';

/** What a view needs in order to draw a game. The editable document and the running play-test both provide it. */
export interface Tree {
  get(id: string): Node | undefined;
  children(id: string): Node[];
  prop(id: string, name: string): PropValue | null;
  walk(id?: string): Generator<Node>;
  service(cls: string): Node | undefined;
}

export interface LiveNode {
  id: string; cls: string; name: string; parent: string | null; children: string[]; props: Props; attrs: Props; tags: string[];
}

/** A plain mutable instance tree for the running game: no history, no copies, changed thousands of times a second. */
export class LiveTree implements Tree {
  readonly nodes = new Map<string, LiveNode>();
  readonly touched = new Set<string>();
  readonly removed = new Set<string>();
  structural = false;

  constructor(name: string) {
    this.nodes.set('root', { id: 'root', cls: 'DataModel', name, parent: null, children: [], props: {}, attrs: {}, tags: [] });
  }
  get(id: string) { return this.nodes.get(id); }
  children(id: string): LiveNode[] {
    const out: LiveNode[] = [];
    for (const c of this.nodes.get(id)?.children ?? []) { const n = this.nodes.get(c); if (n) out.push(n); }
    return out;
  }
  prop(id: string, name: string): PropValue | null {
    const n = this.nodes.get(id);
    return n ? (n.props[name] ?? defaultValue(n.cls, name)) : null;
  }
  *walk(id = 'root'): Generator<LiveNode> {
    const n = this.nodes.get(id);
    if (!n) return;
    yield n;
    for (const c of [...n.children]) yield* this.walk(c);
  }
  service(cls: string) { return this.children('root').find((c) => c.cls === cls); }
  childNamed(id: string, name: string) { return this.children(id).find((c) => c.name === name); }
  childOfClass(id: string, cls: string) { return this.children(id).find((c) => c.cls === cls); }
  /** The service an instance lives in, or null when it is outside the game. */
  top(id: string): LiveNode | null {
    let n = this.nodes.get(id), last: LiveNode | null = null;
    while (n && n.parent) { last = n; n = this.nodes.get(n.parent); }
    return n?.id === 'root' ? last : null;
  }
  within(id: string, ancestor: string): boolean {
    for (let n = this.nodes.get(id); n; n = n.parent ? this.nodes.get(n.parent) : undefined) if (n.id === ancestor) return true;
    return false;
  }
  path(id: string): string {
    const parts: string[] = [];
    for (let n = this.nodes.get(id); n && n.id !== 'root'; n = n.parent ? this.nodes.get(n.parent) : undefined) parts.unshift(n.name);
    return parts.join('.');
  }

  add(n: LiveNode) {
    this.nodes.set(n.id, n);
    if (n.parent) this.nodes.get(n.parent)?.children.push(n.id);
    this.touched.add(n.id);
    this.removed.delete(n.id);
    this.structural = true;
  }
  setParent(id: string, parent: string | null) {
    const n = this.nodes.get(id);
    if (!n) return;
    const old = n.parent ? this.nodes.get(n.parent) : null;
    if (old) old.children = old.children.filter((c) => c !== id);
    n.parent = parent;
    if (parent) this.nodes.get(parent)?.children.push(id);
    for (const d of this.walk(id)) this.touched.add(d.id);
    this.structural = true;
  }
  remove(id: string) {
    const all = [...this.walk(id)];
    this.setParent(id, null);
    for (const n of all) { this.nodes.delete(n.id); this.touched.delete(n.id); this.removed.add(n.id); }
    this.structural = true;
  }
  set(id: string, name: string, v: PropValue | null) {
    const n = this.nodes.get(id);
    if (!n) return;
    if (v) n.props[name] = v; else delete n.props[name];
    this.touched.add(id);
  }
  /** Hands over what changed since the last call. */
  drain() {
    const c = { touched: new Set(this.touched), removed: new Set(this.removed), structural: this.structural, reset: false };
    this.touched.clear(); this.removed.clear(); this.structural = false;
    return c;
  }
}
