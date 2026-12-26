import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from 'playwright/test';

interface Studior { editor: import('../../src/editor/editor').Editor; viewport: import('../../src/editor/viewport').Viewport }
const studior = <T, A = undefined>(p: Page, fn: (s: Studior, a: A) => T, a?: A) => p.evaluate(([f, x]) => (new Function(`return (${f})`)() as (s: unknown, a: unknown) => T)((window as unknown as { studior: unknown }).studior, x), [fn.toString(), a] as const);
async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push(m.text()); });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  // Tests draw the 3D view small, because machines without a graphics chip draw it slowly.
  await studior(page, (s) => { const r = s.viewport.view.renderer, set = r.setPixelRatio.bind(r); r.setPixelRatio = () => set(0.34); r.shadowMap.enabled = false; s.viewport.resize(); });
  return errors;
}
const panel = (p: Page, name: string) => p.getByRole('navigation', { name: 'Panels' }).getByRole('button', { name }).click();
/** Taps with a finger: Playwright's own tap() needs an element, and the world is one canvas. */
const finger = (p: Page, points: [number, number][]) => studior(p, (s, pts) => { const c = s.viewport.canvas, r = c.getBoundingClientRect(), ev = (t: string, [x, y]: number[]) => c.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: r.left + x!, clientY: r.top + y!, button: 0, buttons: 1 })); ev('pointerdown', pts[0]!); for (const q of pts.slice(1)) ev('pointermove', q); ev('pointerup', pts.at(-1)!); }, points);
const at = (p: Page, name: string) => studior(p, (s, n) => { const id = [...s.editor.doc.walk()].find((x) => x.name === n)!.id, c = s.editor.doc.prop(id, 'CFrame')!.v as number[]; s.viewport.ray(0, 0); return s.viewport.project([c[0]!, c[1]!, c[2]!]).slice(0, 2) as [number, number]; }, name);

test('add a part, tap it, move it by its handle, undo, and find it after a reload @small', async ({ page }) => {
  const errors = await open(page);
  await panel(page, 'Insert');
  await page.getByRole('button', { name: 'Block', exact: true }).click();
  const place = () => studior(page, (s) => { const n = [...s.editor.doc.walk()].find((x) => x.name === 'Part')!; return (s.editor.doc.prop(n.id, 'CFrame')!.v as number[]).slice(0, 3); });
  const a = await place();
  await studior(page, (s) => { s.editor.set({ panel: null }); s.editor.focusView(s.editor.selection, 20); s.editor.select([]); });
  await finger(page, [await at(page, 'Part')]);
  expect(await studior(page, (s) => s.editor.doc.get(s.editor.selection[0]!)?.name)).toBe('Part');
  // Dragging a selected part slides it along the ground.
  const from = await at(page, 'Part');
  await finger(page, [from, [from[0] + 20, from[1]], [from[0] + 60, from[1] + 4], [from[0] + 90, from[1] + 6]]);
  expect(await place()).not.toEqual(a);
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await place()).toEqual(a);
  await expect(page.getByText('Saved on this device')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  expect(await place()).toEqual(a);
  expect(errors).toEqual([]);
});

test('write Luau, get Roblox’s type errors, run it on the server and the client', async ({ page }) => {
  const errors = await open(page);
  await studior(page, (s) => { const d = s.editor.doc, id = d.create('Script', d.service('ServerScriptService')!.id, { name: 'Hello', props: { Source: { t: 'ProtectedString', v: '--!strict\nlocal n: number = "five"\nprint("from the server", workspace.Baseplate.Size.X)\n' } } }); s.editor.openScript(id); });
  await expect(page.locator('.cm-content')).toContainText('from the server');
  await expect(page.getByText("Expected this to be 'number', but got 'string'").first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => studior(page, (s) => s.editor.output.map((l) => l.text).join('|')), { timeout: 30_000 }).toContain('from the server 512');
  expect(errors).toEqual([]);
});

test('one sentence becomes a game that plays, with no AI model', async ({ page }) => {
  const errors = await open(page);
  await panel(page, 'Assistant');
  await page.getByPlaceholder('Describe your game').fill('An obby in the sky with 6 stages');
  await page.getByPlaceholder('Describe your game').press('Enter');
  await expect(page.getByText('is ready to play')).toBeVisible({ timeout: 50_000 });
  expect(await studior(page, (s) => s.editor.doc.meta.name)).toBe('Skyline Obby');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByText('close to Roblox but not the real engine')).toBeVisible({ timeout: 30_000 });
  expect(await studior(page, (s) => s.editor.output.filter((l) => l.level === 'error').map((l) => l.text))).toEqual([]);
  expect(errors).toEqual([]);
});

test('bring in a real Roblox place and save it again', async ({ page }) => {
  const errors = await open(page);
  await page.getByRole('button', { name: /Untitled|My first game/ }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /Open a file|Import/ }).first().click();
  await (await chooser).setFiles({ name: 'baseplate.rbxl', mimeType: 'application/octet-stream', buffer: readFileSync(new URL('../fixtures/places/baseplate-751/binary.rbxl', import.meta.url)) });
  await expect.poll(() => studior(page, (s) => s.editor.doc.meta.name)).toBe('baseplate');
  expect(await studior(page, (s) => [...s.editor.doc.walk()].some((n) => n.name === 'Baseplate'))).toBe(true);
  expect(errors).toEqual([]);
});

test('design a menu and pose a character by touch', async ({ page }) => {
  const errors = await open(page);
  await page.getByRole('tab', { name: 'Interface' }).click();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const box = () => studior(page, (s) => JSON.stringify(s.editor.doc.prop(s.editor.selection[0]!, 'Position')!.v)), before = await box();
  const title = page.getByText('Game title'), r = (await title.boundingBox())!;
  await page.mouse.move(r.x + 5, r.y - 3); await page.mouse.down(); await page.mouse.move(r.x + 45, r.y + 20, { steps: 4 }); await page.mouse.up();
  await studior(page, (s) => { const d = s.editor.doc, n = [...d.walk()].find((x) => x.name === 'Menu')!; s.editor.select([n.id]); });
  expect(await box()).not.toBe(before);
  await page.getByRole('tab', { name: 'Animate' }).click();
  await page.getByRole('button', { name: 'Add a player-shaped character' }).click();
  await page.getByRole('button', { name: 'New' }).click();
  await page.getByRole('button', { name: 'Blank' }).click();
  await page.waitForTimeout(300);
  const arm = await at(page, 'RightLowerArm');
  await finger(page, [arm, [arm[0] + 10, arm[1] - 10], [arm[0] + 40, arm[1] - 30], [arm[0] + 60, arm[1] - 60]]);
  expect(await studior(page, (s) => s.editor.anim!.data()!.keys.map((k) => k.poses.filter((p) => p.weight > 0).map((p) => p.part)))).toEqual([['RightLowerArm']]);
  expect(errors).toEqual([]);
});

test('works with no connection after the first visit', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', 'Playwright cannot switch WebKit’s service workers offline');
  await open(page);
  await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.active), { timeout: 40_000 }).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByText('close to Roblox but not the real engine')).toBeVisible({ timeout: 30_000 });
});

test('an AI model runs inside the page, from a file', async ({ page }) => {
  const errors = await open(page);
  await panel(page, 'Assistant');
  await page.getByRole('button', { name: 'AI settings' }).click();
  await page.getByRole('button', { name: /On this device/ }).click();
  await page.locator('input[accept=".gguf"]').setInputFiles(fileURLToPath(new URL('../fixtures/ai/tiny-random.gguf', import.meta.url)));
  await expect(page.getByText('Connected. 1 models.')).toBeVisible({ timeout: 45_000 });
  await page.getByRole('button', { name: 'Close' }).first().click();
  await page.getByRole('button', { name: 'Change this one' }).click();
  await page.getByLabel('Ask for a change').fill('hello');
  await page.getByLabel('Ask for a change').press('Enter');
  // The fixture writes random letters without end, so a line of them shows that loading, prompting and streaming work.
  await expect.poll(() => page.getByRole('log', { name: 'Conversation' }).innerText(), { timeout: 45_000 }).toMatch(/hello\s+Luau Programmer\s+[a-z ▁]{60,}/);
  await expect(page.getByText(/exceeds|did not load/)).toHaveCount(0);
  expect(errors.filter((e) => !/SharedArrayBuffer|WebGPU|webgpu/i.test(e))).toEqual([]);
});

test('opens where the browser refuses storage, and says so', async ({ page }) => {
  await page.addInitScript(() => {
    const no = () => { throw new DOMException('refused', 'SecurityError'); };
    for (const [o, k] of [[window, 'localStorage'], [window, 'sessionStorage'], [Navigator.prototype, 'serviceWorker']] as const) Object.defineProperty(o, k, { get: no, configurable: true });
    IDBFactory.prototype.open = no;
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 20_000 });
  await expect(page.getByText('Not saved')).toBeVisible();
  await expect(page.getByText('Export your work before closing')).toBeVisible();
});
