/**
 * OAuth tokens (a connected YouTube account, social sign-in) are stored
 * encrypted by Better Auth (`account.encryptOAuthTokens`). Anything that reads
 * a token straight from the database, or from a Better Auth database hook
 * (hooks see the row as stored), has to decrypt it first.
 */

type Decrypt = (args: { key: string; data: string }) => Promise<string>;

/** The secret Better Auth encrypts with. Kept here so both sides agree. */
export function resolveAuthSecret(explicit?: string): string {
  return (
    explicit ||
    process.env.BETTER_AUTH_SECRET ||
    'super-secret-minimum-32-chars-key-for-development-change-me'
  );
}

let cachedDecrypt: Decrypt | undefined;

/**
 * Better Auth ships ES modules only. A plain import breaks under Jest and
 * older module setups, so it is loaded on first use, like elsewhere in the
 * auth module.
 */
async function loadDecrypt(): Promise<Decrypt> {
  if (!cachedDecrypt) {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const dynamicImport = new Function('return import("better-auth/crypto")');
    const mod = await dynamicImport();
    cachedDecrypt = mod.symmetricDecrypt as Decrypt;
  }
  return cachedDecrypt;
}

/** Same test Better Auth uses to tell an encrypted token from a plain one. */
function looksEncrypted(token: string): boolean {
  return (
    token.startsWith('$ba$') ||
    (token.length % 2 === 0 && /^[0-9a-f]+$/i.test(token))
  );
}

/**
 * Returns a usable token from a stored one. A token stored before encryption
 * was switched on is returned as it is. If decryption fails the stored value
 * is returned unchanged rather than throwing, so a bad row cannot break a
 * connect or a disconnect (the provider simply rejects it).
 */
export async function readOAuthToken(
  token: string | null | undefined,
  options: { secret?: string; decrypt?: Decrypt } = {},
): Promise<string | null> {
  if (!token) return null;
  if (!looksEncrypted(token)) return token;
  try {
    const decrypt = options.decrypt ?? (await loadDecrypt());
    return await decrypt({
      key: resolveAuthSecret(options.secret),
      data: token,
    });
  } catch (err) {
    console.warn(
      `[Auth] Could not decrypt a stored OAuth token: ${err instanceof Error ? err.message : err}`,
    );
    return token;
  }
}
