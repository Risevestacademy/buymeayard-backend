import { revokeGoogleToken } from './google-revoke.util';

describe('revokeGoogleToken', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it('posts the token to Google as a form', async () => {
    const fetcher = jest
      .fn()
      .mockResolvedValue({ ok: true }) as unknown as typeof fetch;

    await expect(revokeGoogleToken('1//refresh', fetcher)).resolves.toBe(true);

    const [url, init] = (fetcher as unknown as jest.Mock).mock.calls[0];
    expect(url).toBe('https://oauth2.googleapis.com/revoke');
    expect(init.method).toBe('POST');
    expect(init.headers['content-type']).toBe(
      'application/x-www-form-urlencoded',
    );
    expect(init.body).toBe('token=1%2F%2Frefresh');
  });

  it('does not throw when Google rejects the token', async () => {
    const fetcher = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      text: async () => '{"error":"invalid_token"}',
    }) as unknown as typeof fetch;

    await expect(revokeGoogleToken('t', fetcher)).resolves.toBe(false);
    expect(warn).toHaveBeenCalled();
  });

  it('does not throw when the request fails', async () => {
    const fetcher = jest
      .fn()
      .mockRejectedValue(new Error('network down')) as unknown as typeof fetch;

    await expect(revokeGoogleToken('t', fetcher)).resolves.toBe(false);
    expect(warn).toHaveBeenCalled();
  });
});
