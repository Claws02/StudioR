import type { Page } from 'playwright/test';

/**
 * Runs the app without its 3D view, for tests about something else. Test machines draw it in software,
 * which takes the processor away from whatever test runs beside them. The app itself works without it.
 */
export const flat = (page: Page) => page.addInitScript(() => {
  const get = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, kind: string, o?: unknown) => unknown;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, o?: unknown) { return /webgl/.test(kind) ? null : get.call(this, kind, o); } as typeof HTMLCanvasElement.prototype.getContext;
});
