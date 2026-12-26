// A small XML reader for Roblox's files. Browsers have DOMParser, but workers and Node do not, and this keeps
// element text byte for byte (script sources depend on it).
export interface XmlEl {
  tag: string;
  attrs: Record<string, string>;
  children: XmlEl[];
  text: string;
  /** Offsets of the inner markup in the source. */
  from: number;
  to: number;
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unescapeXml = (s: string) =>
  s.includes('&')
    ? s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
        if (e[0] === '#') {
          const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
          return n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
        }
        return NAMED[e] ?? m;
      })
    : s;

export const escapeXml = (s: string) =>
  s.replace(/[&<>"\u0000-\u0008\u000b-\u001f\ufffe\uffff]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : `&#${c.charCodeAt(0)};`));

export function parseXml(src: string): XmlEl {
  let i = src.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = src.length;
  const fail = (m: string): never => { throw new Error(`XML problem near line ${src.slice(0, i).split('\n').length}: ${m}`); };
  const root: XmlEl = { tag: '', attrs: {}, children: [], text: '', from: 0, to: n };
  const stack: XmlEl[] = [root];
  while (i < n) {
    const lt = src.indexOf('<', i);
    const top = stack[stack.length - 1]!;
    if (lt < 0) { top.text += unescapeXml(src.slice(i)); break; }
    if (lt > i) top.text += unescapeXml(src.slice(i, lt));
    i = lt;
    if (src.startsWith('<![CDATA[', i)) {
      const e = src.indexOf(']]>', i + 9);
      if (e < 0) fail('unfinished CDATA');
      top.text += src.slice(i + 9, e);
      i = e + 3;
    } else if (src.startsWith('<!--', i)) {
      const e = src.indexOf('-->', i + 4);
      if (e < 0) fail('unfinished comment');
      i = e + 3;
    } else if (src[i + 1] === '?' || src[i + 1] === '!') {
      const e = src.indexOf('>', i);
      if (e < 0) fail('unfinished declaration');
      i = e + 1;
    } else if (src[i + 1] === '/') {
      const e = src.indexOf('>', i);
      const tag = src.slice(i + 2, e).trim();
      if (stack.length < 2 || top.tag !== tag) fail(`</${tag}> closes <${top.tag}>`);
      top.to = i;
      stack.pop();
      i = e + 1;
    } else {
      const m = /[^\s/>]+/y;
      m.lastIndex = i + 1;
      const tag = m.exec(src)?.[0] ?? fail('a tag has no name');
      const el: XmlEl = { tag, attrs: {}, children: [], text: '', from: 0, to: 0 };
      i = m.lastIndex;
      const a = /\s*([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
      for (;;) {
        a.lastIndex = i;
        const x = a.exec(src);
        if (!x) break;
        el.attrs[x[1]!] = unescapeXml(x[2] ?? x[3] ?? '');
        i = a.lastIndex;
      }
      while (i < n && /\s/.test(src[i]!)) i++;
      top.children.push(el);
      if (src[i] === '/' && src[i + 1] === '>') { i += 2; el.from = el.to = i; }
      else if (src[i] === '>') { i++; el.from = i; stack.push(el); if (stack.length > 4000) fail('nested too deeply'); }
      else fail(`<${tag}> is not closed`);
    }
  }
  if (stack.length !== 1) fail(`<${stack[stack.length - 1]!.tag}> is never closed`);
  return root;
}
