const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

/**
 * Revokes a Google grant (a refresh token ends the whole grant, an access
 * token only itself). Never throws: a failed revoke is logged and the caller
 * carries on deleting our copy of the tokens. Returns whether Google accepted it.
 */
export async function revokeGoogleToken(
  token: string,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await fetcher(GOOGLE_REVOKE_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 200);
      // 400 invalid_token usually means the user already revoked it in Google.
      console.warn(
        `[Auth] Google token revoke returned ${res.status}. ${detail}`,
      );
      return false;
    }
    return true;
  } catch (err) {
    console.warn(
      `[Auth] Google token revoke failed: ${err instanceof Error ? err.message : err}`,
    );
    return false;
  }
}
