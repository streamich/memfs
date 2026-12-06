import { create } from '../util';

describe('.statSync(...)', () => {
  it('supports the Node overloads with explicit default options', () => {
    const vol = create({ '/file': 'abc' });
    const stats: number = vol.statSync('/file', { bigint: undefined, throwIfNoEntry: undefined }).size;
    expect(stats).toBe(3);
    expect(vol.statSync('/file', { bigint: true }).size).toBe(3n);
    expect(vol.statSync('/absent', { bigint: true, throwIfNoEntry: false })).toBeUndefined();
  });

  ('Temporal' in globalThis ? it : it.skip)('returns Temporal instants from numeric and bigint stats', () => {
    const vol = create({ '/file': 'abc' });
    vol.utimesSync('/file', new Date(1234), new Date(-1234));

    for (const stats of [vol.statSync('/file'), vol.statSync('/file', { bigint: true })]) {
      expect(stats).toHaveProperty('atimeInstant.epochNanoseconds', 1_234_000_000n);
      expect(stats).toHaveProperty('mtimeInstant.epochNanoseconds', -1_234_000_000n);
      expect(stats).toHaveProperty('ctimeInstant.epochNanoseconds', BigInt(stats.ctimeMs) * 1_000_000n);
      expect(stats).toHaveProperty('birthtimeInstant.epochNanoseconds', BigInt(stats.birthtimeMs) * 1_000_000n);
    }
  });

  ('Temporal' in globalThis ? it : it.skip)('caches Temporal instants and allows assignment', () => {
    const stats = create({ '/file': 'abc' }).statSync('/file');
    const original = stats.mtimeInstant;
    expect(stats.mtimeInstant).toBe(original);
    stats.mtimeInstant = stats.atimeInstant;
    expect(stats.mtimeInstant).toBe(stats.atimeInstant);
    expect(Object.keys(stats)).toContain('mtimeInstant');
  });

  ('Temporal' in globalThis ? it.skip : it)('enumerates stats without Temporal', () => {
    const stats = create({ '/file': 'abc' }).statSync('/file');
    const values: Record<string, unknown> = {};
    for (const key in stats) values[key] = stats[key];
    expect(values.size).toBe(3);
    expect(values).not.toHaveProperty('mtimeInstant');
  });

  it('works with symlinks, #463', () => {
    const vol = create({});
    vol.mkdirSync('/a');
    vol.mkdirSync('/c');
    vol.writeFileSync('/c/index.js', 'alert(123);');
    vol.symlinkSync('/c', '/a/b');

    const stats = vol.statSync('/a/b/index.js');
    expect(stats.size).toBe(11);
  });

  it('throws ELOOP on a symlink loop, while lstat still sees the link', () => {
    const vol = create({});
    vol.symlinkSync('/b', '/a');
    vol.symlinkSync('/a', '/b');
    expect(() => vol.statSync('/a')).toThrow(expect.objectContaining({ code: 'ELOOP' }));
    expect(() => vol.statSync('/a/x')).toThrow(expect.objectContaining({ code: 'ELOOP' }));
    expect(() => vol.lstatSync('/a/x')).toThrow(expect.objectContaining({ code: 'ELOOP' }));
    expect(vol.lstatSync('/a').isSymbolicLink()).toBe(true);
  });

  it('follows a chain of 40 symlinks and rejects 41', () => {
    const vol = create({ '/file': 'content' });
    let prev = '/file';
    for (let i = 1; i <= 41; i++) {
      const link = '/l' + i;
      vol.symlinkSync(prev, link);
      prev = link;
    }
    expect(vol.statSync('/l40').isFile()).toBe(true);
    expect(() => vol.statSync('/l41')).toThrow(expect.objectContaining({ code: 'ELOOP' }));
  });

  it('returns rdev', () => {
    const vol = create({});
    const fd = vol.openSync('/null', 'w');
    vol._core.fds[fd].node.rdev = 1;
    const stats = vol.statSync('/null');
    expect(stats.rdev).toBe(1);
  });

  it('returns undefined for non-existent targets with the throwIfNoEntry option set to false', () => {
    const vol = create({});

    const stats = vol.statSync('/non-existent', { throwIfNoEntry: false });
    expect(stats).toBeUndefined();
  });

  it('throws EACCES when for a non-existent file when containing directory does not have sufficient permissions even if throwIfNoEntry option is false', () => {
    const vol = create({});
    vol.mkdirSync('/foo', { mode: 0o666 }); // rw
    expect(() => {
      vol.statSync('/foo/non-existent', { throwIfNoEntry: false });
    }).toThrowError(/EACCES/);
  });

  it('throws EACCES when containing directory does not have sufficient permissions', () => {
    const vol = create({ '/foo/test': 'test' });
    vol.chmodSync('/foo', 0o666); // rw

    expect(() => {
      vol.statSync('/foo/test');
    }).toThrowError(/EACCES/);

    // Make sure permissions win out against throwIfNoEntry option:
    expect(() => {
      vol.statSync('/foo/test', { throwIfNoEntry: false });
    }).toThrowError(/EACCES/);
  });

  it('throws EACCES when intermediate directory does not have sufficient permissions', () => {
    const vol = create({ '/foo/test': 'test' });
    vol.chmodSync('/', 0o666); // rw

    expect(() => {
      vol.statSync('/foo/test');
    }).toThrowError(/EACCES/);
  });
});
