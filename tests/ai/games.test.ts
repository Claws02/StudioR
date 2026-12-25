import { describe, expect, test } from 'vitest';
import { designFromText } from '@/ai/design';
import { buildGame } from '@/ai/kits/game';
import { newPlace } from '@/scene/template';
import { problems } from './analysis';
import { play } from '../preview/play';

const make = (text: string) => { const d = designFromText(text), doc = newPlace(d.title); doc.transact('Generate', () => buildGame(doc, d)); return { d, doc }; };
const ASKS = {
  survival: 'Create a tropical island survival game with gathering, crafting, hunger, weather, hostile NPCs, exploration and progression',
  obby: 'Make an obby with 8 stages',
  collector: 'A coin collecting simulator in a snowy forest with upgrades',
};
describe('built-in games', () => {
  test.each(Object.entries(ASKS))('%s: scripts pass the strict type checker', async (kind, ask) => {
    const { d, doc } = make(ask);
    expect(d.genre).toBe(kind);
    expect(await problems(doc)).toEqual([]);
  });
  test.each(Object.entries(ASKS))('%s: runs without errors', async (_kind, ask) => {
    const { doc } = make(ask), { s, lines } = await play(doc, 4);
    expect(lines.filter((l) => l.level === 'error' || l.level === 'warn').map((l) => `${l.script}: ${l.text}`)).toEqual([]);
    expect(s.character()?.grounded).toBe(true);
  }, 40000);
});
