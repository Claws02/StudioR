import { type Env, handle } from './app.ts';

/** StudioR on a Cloudflare Worker: the site as static files, this for /api, and a KV namespace for the encrypted vault. */
interface Kv { get(k: string): Promise<string | null>; put(k: string, v: string): Promise<void>; delete(k: string): Promise<void> }
interface Bindings { VAULT: Kv; STUDIOR_SECRET?: string; STUDIOR_PASSCODE?: string; STUDIOR_ORIGINS?: string; ROBLOX_CLIENT_ID?: string; ROBLOX_CLIENT_SECRET?: string }
export default {
  async fetch(req: Request, b: Bindings): Promise<Response> {
    if ((b.STUDIOR_SECRET ?? '').length < 24 || (b.STUDIOR_PASSCODE ?? '').length < 10) return Response.json({ error: 'This server is not set up yet', hint: 'Add STUDIOR_SECRET (24 or more characters) and STUDIOR_PASSCODE (10 or more) as secrets in the Cloudflare dashboard.' }, { status: 503 });
    const env: Env = { store: { get: (k) => b.VAULT.get(k), put: (k, v) => b.VAULT.put(k, v), delete: (k) => b.VAULT.delete(k) }, secret: b.STUDIOR_SECRET!, passcode: b.STUDIOR_PASSCODE!, origins: (b.STUDIOR_ORIGINS ?? '').split(',').map((x) => x.trim()).filter(Boolean), localAi: false, ...(b.ROBLOX_CLIENT_ID ? { oauth: { clientId: b.ROBLOX_CLIENT_ID, ...(b.ROBLOX_CLIENT_SECRET ? { clientSecret: b.ROBLOX_CLIENT_SECRET } : {}) } } : {}), fetch: (...a) => fetch(...a) };
    return handle(req, env);
  },
};
