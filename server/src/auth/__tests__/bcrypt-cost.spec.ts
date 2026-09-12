/**
 * A test environment may hash cheaply. Nothing else may.
 *
 * The end-to-end suite registers and signs in several hundred times against a
 * real server, and at cost 12 that was most of its runtime — tests failed on a
 * 30-second timeout while every assertion in them passed, and the suite that
 * lost the race changed on every run. Lowering it there is right; letting that
 * escape into production is not, so the escape is refused at import rather than
 * left to a deployment checklist.
 */
describe('the password hashing work factor', () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
    jest.resetModules();
  });

  const load = () => {
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('../auth.service').BCRYPT_COST as number;
  };

  it('is twelve when nothing says otherwise', () => {
    delete process.env.BCRYPT_COST;
    expect(load()).toBe(12);
  });

  it('lets a test environment hash cheaply', () => {
    process.env.NODE_ENV = 'test';
    process.env.BCRYPT_COST = '4';
    expect(load()).toBe(4);
  });

  it('REFUSES A WEAK COST IN PRODUCTION, at import rather than at a checklist', () => {
    process.env.NODE_ENV = 'production';
    process.env.BCRYPT_COST = '4';
    expect(load).toThrow(/too weak outside a test environment/);
  });

  it('refuses it in development too — only a test environment is exempt', () => {
    process.env.NODE_ENV = 'development';
    process.env.BCRYPT_COST = '6';
    expect(load).toThrow(/too weak/);
  });

  it('ignores a value that is not a usable cost at all', () => {
    // Nonsense falls back to twelve rather than throwing: a typo in an env var
    // should not stop the server, and the safe direction is the strong one.
    process.env.NODE_ENV = 'production';
    for (const junk of ['', 'twelve', '0', '99', '10.5']) {
      process.env.BCRYPT_COST = junk;
      expect(load()).toBe(12);
    }
  });

  it('allows a production environment to raise it', () => {
    process.env.NODE_ENV = 'production';
    process.env.BCRYPT_COST = '14';
    expect(load()).toBe(14);
  });
});
