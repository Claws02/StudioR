import { HighlightStyle, LanguageSupport, StreamLanguage, type StringStream, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

const KEY = new Set('and break do else elseif end false for function if in local nil not or repeat return then true until while continue export type typeof'.split(' '));
const GLOBAL = new Set('game workspace script math string table task coroutine os utf8 bit32 buffer debug print warn error assert pcall xpcall require select ipairs pairs next tostring tonumber setmetatable getmetatable rawget rawset rawequal rawlen unpack tick time wait delay spawn Enum Instance Vector3 Vector2 CFrame Color3 BrickColor UDim UDim2 Ray Region3 TweenInfo NumberRange NumberSequence ColorSequence NumberSequenceKeypoint ColorSequenceKeypoint Rect Random RaycastParams OverlapParams PhysicalProperties Font DateTime shared _G self'.split(' '));
interface S { long: number; kind: 'string' | 'comment' | ''; tick: boolean; braces: number[]; /** open blocks */ depth: number; /** `if` expressions, whose `then` opens nothing */ inline: number }

/** Luau colouring: long strings and comments, interpolated strings, type annotations and numbers with separators. */
const luau = StreamLanguage.define<S>({
  name: 'luau',
  startState: () => ({ long: -1, kind: '', tick: false, braces: [], depth: 0, inline: 0 }),
  copyState: (s) => ({ ...s, braces: [...s.braces] }),
  token(st: StringStream, s) {
    if (s.long >= 0) { const end = ']' + '='.repeat(s.long) + ']'; const k = s.kind; if (st.skipTo(end)) { st.match(end); s.long = -1; } else st.skipToEnd(); return k === 'comment' ? 'comment' : 'string'; }
    if (s.tick) {
      while (!st.eol()) { const c = st.next(); if (c === '\\') st.next(); else if (c === '`') { s.tick = false; return 'string'; } else if (c === '{') { s.tick = false; s.braces.push(1); return 'string'; } }
      s.tick = false;
      return 'string';
    }
    if (st.eatSpace()) return null;
    if (st.match(/^--!\w.*/)) return 'meta';
    let m = st.match(/^--\[(=*)\[/) as RegExpMatchArray | null;
    if (m) { s.long = m[1]!.length; s.kind = 'comment'; return 'comment'; }
    if (st.match('--')) { st.skipToEnd(); return 'comment'; }
    m = st.match(/^\[(=*)\[/) as RegExpMatchArray | null;
    if (m) { s.long = m[1]!.length; s.kind = 'string'; return 'string'; }
    if (st.match(/^(?:0x[\da-f_]+|0b[01_]+|\d[\d_]*\.?[\d_]*(?:e[+-]?\d+)?|\.\d[\d_]*)/i)) return 'number';
    const c = st.next()!;
    if (c === '"' || c === "'") { let esc = false, x; while ((x = st.next())) { if (x === c && !esc) break; esc = !esc && x === '\\'; } return 'string'; }
    if (c === '`') { s.tick = true; return 'string'; }
    if (s.braces.length) { if (c === '{') s.braces[s.braces.length - 1]!++; if (c === '}' && --s.braces[s.braces.length - 1]! === 0) { s.braces.pop(); s.tick = true; return 'string'; } }
    if (/[A-Za-z_]/.test(c)) {
      st.eatWhile(/\w/);
      const w = st.current(), before = st.string.slice(0, st.start);
      if (/[.:]\s*$/.test(before) && !/\.\.\s*$/.test(before) && !/(?:local|function)[^=]*:\s*$/.test(before)) return /^\s*[({"'`]/.test(st.string.slice(st.pos)) ? 'propertyName.function' : 'propertyName';
      if (w === 'if' && /(?:[=(,{]|\b(?:return|and|or|not|then|else))\s*$/.test(before)) s.inline++;
      else if (w === 'then' && s.inline > 0) s.inline--;
      else if (w === 'function' || w === 'then' || w === 'do' || w === 'repeat') s.depth++;
      else if (w === 'end' || w === 'until' || w === 'elseif') s.depth = Math.max(0, s.depth - 1);
      if (KEY.has(w)) return w === 'true' || w === 'false' || w === 'nil' ? 'atom' : 'keyword';
      if (GLOBAL.has(w)) return 'variableName.standard';
      return /^\s*[({"'`]/.test(st.string.slice(st.pos)) ? 'variableName.function' : 'variableName';
    }
    if (/[([{]/.test(c)) s.depth++; else if (/[)\]}]/.test(c)) s.depth = Math.max(0, s.depth - 1);
    else st.eatWhile(/[=<>~+\-*/%^#.]/);
    return /[()[\]{};,]/.test(c) ? 'punctuation' : 'operator';
  },
  languageData: { commentTokens: { line: '--', block: { open: '--[[', close: ']]' } }, closeBrackets: { brackets: ['(', '[', '{', '"', "'", '`'] }, indentOnInput: /^\s*(?:end|else|elseif|until|\})$/ },
  indent(s, after, cx) {
    return Math.max(0, s.depth - (/^\s*(?:end|until|else|elseif|[)}\]])/.test(after) ? 1 : 0)) * cx.unit;
  },
});
const style = HighlightStyle.define([
  { tag: t.keyword, color: 'var(--syn-key)' }, { tag: [t.string, t.special(t.string)], color: 'var(--syn-str)' }, { tag: t.comment, color: 'var(--syn-com)', fontStyle: 'italic' }, { tag: t.number, color: 'var(--syn-num)' }, { tag: t.atom, color: 'var(--syn-num)' },
  { tag: t.standard(t.variableName), color: 'var(--syn-glo)' }, { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--syn-fun)' }, { tag: t.propertyName, color: 'var(--syn-prop)' }, { tag: t.meta, color: 'var(--syn-key)' }, { tag: [t.operator, t.punctuation], color: 'var(--c-text-muted)' },
]);
export const luauLanguage = () => new LanguageSupport(luau, [syntaxHighlighting(style)]);
