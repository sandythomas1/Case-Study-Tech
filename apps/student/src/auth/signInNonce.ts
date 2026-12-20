// One sign-in attempt's proof that the credential Google returns was asked for by this page (Issue 104).
// Google puts `hashed` in the credential. The accounts service is sent `raw` and checks that it hashes
// to the same value, so a stolen credential can't be exchanged without it. Never store or log `raw`.
export type SignInNonce = Readonly<{ raw: string; hashed: string }>;

const RAW_BYTES = 32;

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

export async function newSignInNonce(): Promise<SignInNonce> {
  const raw = base64Url(crypto.getRandomValues(new Uint8Array(RAW_BYTES)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return { raw, hashed: hex(new Uint8Array(digest)) };
}
