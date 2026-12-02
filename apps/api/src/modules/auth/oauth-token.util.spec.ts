import { readOAuthToken, resolveAuthSecret } from './oauth-token.util';

describe('readOAuthToken', () => {
  const decrypt = jest.fn(async ({ data }: { key: string; data: string }) =>
    data.split('').reverse().join(''),
  );

  beforeEach(() => decrypt.mockClear());

  it('returns null for an empty token', async () => {
    await expect(readOAuthToken(null, { decrypt })).resolves.toBeNull();
    await expect(readOAuthToken(undefined, { decrypt })).resolves.toBeNull();
    await expect(readOAuthToken('', { decrypt })).resolves.toBeNull();
  });

  it('returns a plain token (stored before encryption) untouched', async () => {
    await expect(
      readOAuthToken('ya29.a0-plain-access-token', { decrypt }),
    ).resolves.toBe('ya29.a0-plain-access-token');
    await expect(
      readOAuthToken('1//0g-plain-refresh-token', { decrypt }),
    ).resolves.toBe('1//0g-plain-refresh-token');
    expect(decrypt).not.toHaveBeenCalled();
  });

  it('decrypts an encrypted token with the auth secret', async () => {
    const stored = '0a1b2c3d4e5f';
    await expect(
      readOAuthToken(stored, { secret: 'my-secret', decrypt }),
    ).resolves.toBe('f5e4d3c2b1a0');
    expect(decrypt).toHaveBeenCalledWith({ key: 'my-secret', data: stored });
  });

  it('decrypts the versioned envelope form', async () => {
    await readOAuthToken('$ba$1$abcdef', { secret: 's', decrypt });
    expect(decrypt).toHaveBeenCalledWith({ key: 's', data: '$ba$1$abcdef' });
  });

  it('returns the stored value instead of throwing when decryption fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const failing = jest.fn().mockRejectedValue(new Error('bad key'));
    await expect(
      readOAuthToken('0a1b2c3d', { secret: 's', decrypt: failing }),
    ).resolves.toBe('0a1b2c3d');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('resolveAuthSecret', () => {
  const original = process.env.BETTER_AUTH_SECRET;
  afterEach(() => {
    if (original === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = original;
  });

  it('prefers the explicit secret, then the env var', () => {
    process.env.BETTER_AUTH_SECRET = 'from-env';
    expect(resolveAuthSecret('explicit')).toBe('explicit');
    expect(resolveAuthSecret()).toBe('from-env');
  });
});
