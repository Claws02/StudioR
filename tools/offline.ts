import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';

/** The page may only run its own code. Connections stay open because each person chooses their own AI model's address. */
export const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https: http: ws: wss: data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'";
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));

/** After a build: adds the content policy to the page and writes the service worker's list of files. */
export function offline(): Plugin {
  let out = 'dist';
  return {
    name: 'studior-offline', apply: 'build',
    configResolved(c) { out = c.build.outDir; },
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
    closeBundle() {
      // The on-device model runner is 10 MB and optional, so it is fetched only when someone turns it on.
      const files = walk(out).map((f) => relative(out, f).replaceAll('\\', '/')).filter((f) => !/wllama|\.map$|^_headers$|^sw\.js$/.test(f)).sort();
      const mark = createHash('sha256').update(files.map((f) => f + createHash('sha256').update(readFileSync(join(out, f))).digest('hex')).join()).digest('hex').slice(0, 12);
      writeFileSync(join(out, 'sw.js'), readFileSync(join(out, 'sw.js'), 'utf8').replace("'dev'", JSON.stringify(mark)).replace('[/* files */]', JSON.stringify(files)));
    },
  };
}
