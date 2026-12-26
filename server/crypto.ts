/** Encryption for stored keys and signatures for sign-ins. Web Crypto only, so it runs on Node and on Cloudflare Workers. */
const enc = new TextEncoder(), dec = new TextDecoder();
export const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const derive = async (secret: string, use: string, alg: 'AES-GCM' | 'HMAC') => {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'HKDF', false, ['deriveKey']), info = { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('studior'), info: enc.encode(use) };
  return alg === 'AES-GCM' ? crypto.subtle.deriveKey(info, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) : crypto.subtle.deriveKey(info, base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify']);
};
/** `label` is bound into the result, so a stored value cannot be moved under another name. */
export async function seal(secret: string, label: string, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12)), key = await derive(secret, 'vault', 'AES-GCM');
  return `${b64(iv)}.${b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(label) }, key, enc.encode(text)))}`;
}
export async function open(secret: string, label: string, sealed: string): Promise<string | null> {
  const [iv, data] = sealed.split('.');
  if (!iv || !data) return null;
  try { return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv), additionalData: enc.encode(label) }, await derive(secret, 'vault', 'AES-GCM'), unb64(data))); } catch { return null; }
}
export async function sign(secret: string, value: object): Promise<string> {
  const body = b64(enc.encode(JSON.stringify(value)));
  return `${body}.${b64(await crypto.subtle.sign('HMAC', await derive(secret, 'session', 'HMAC'), enc.encode(body)))}`;
}
export async function verify<T extends { exp: number }>(secret: string, token: string): Promise<T | null> {
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  try {
    if (!(await crypto.subtle.verify('HMAC', await derive(secret, 'session', 'HMAC'), unb64(mac), enc.encode(body)))) return null;
    const v = JSON.parse(dec.decode(unb64(body))) as T;
    return v.exp > Date.now() ? v : null;
  } catch { return null; }
}
/** Compares without giving away where the first difference is. */
export async function same(a: string, b: string): Promise<boolean> {
  const [x, y] = (await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s))))).map((d) => new Uint8Array(d)) as [Uint8Array, Uint8Array];
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i]! ^ y[i]!;
  return d === 0;
}
export const randomText = (n = 32) => b64(crypto.getRandomValues(new Uint8Array(n)));
export const sha256 = async (s: string) => b64(await crypto.subtle.digest('SHA-256', enc.encode(s)));
