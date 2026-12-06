import { create } from '../util';

describe('rmSync', () => {
  it('remove directory with two files', () => {
    const vol = create({
      '/foo/bar': 'baz',
      '/foo/baz': 'qux',
      '/oof': 'zab',
    });

    vol.rmSync('/foo', { force: true, recursive: true });

    expect(vol.toJSON()).toEqual({
      '/oof': 'zab',
    });
  });

  it('applies defaults for explicit undefined options', () => {
    const vol = create({ '/file': 'contents' });
    vol.rmSync('/file', { force: undefined, recursive: undefined, maxRetries: undefined, retryDelay: undefined });
    expect(vol.existsSync('/file')).toBe(false);
    expect(() => vol.rmSync('/missing', { force: undefined })).toThrow(expect.objectContaining({ code: 'ENOENT' }));
  });

  it('removes a single file', () => {
    const vol = create({
      '/a/b/c.txt': 'content',
    });

    vol.rmSync('/a/b/c.txt');

    expect(vol.toJSON()).toEqual({
      '/a/b': null,
    });
  });

  describe('when file does not exist', () => {
    it('throws by default', () => {
      const vol = create({
        '/foo.txt': 'content',
      });

      expect(() => vol.rmSync('/bar.txt')).toThrowError(
        new Error("ENOENT: no such file or directory, lstat '/bar.txt'"),
      );
    });

    it('does not throw if "force" is set to true', () => {
      const vol = create({
        '/foo.txt': 'content',
      });

      vol.rmSync('/bar.txt', { force: true });
    });
  });

  describe('when deleting a directory', () => {
    it('throws by default', () => {
      const vol = create({
        '/usr/bin/bash': '...',
      });

      let error: any;
      try {
        vol.rmSync('/usr/bin');
      } catch (err) {
        error = err;
      }
      expect(error).toMatchObject({
        code: 'ERR_FS_EISDIR',
        errno: 21,
        syscall: 'rm',
        path: '/usr/bin',
        message: 'Path is a directory: rm returned EISDIR (is a directory) /usr/bin',
      });
    });

    it('throws by when force flag is set', () => {
      const vol = create({
        '/usr/bin/bash': '...',
      });

      let error: any;
      try {
        vol.rmSync('/usr/bin', { force: true });
      } catch (err) {
        error = err;
      }
      expect(error).toMatchObject({
        code: 'ERR_FS_EISDIR',
        errno: 21,
        syscall: 'rm',
        path: '/usr/bin',
        message: 'Path is a directory: rm returned EISDIR (is a directory) /usr/bin',
      });
    });

    it('deletes all directory contents when recursive flag is set', () => {
      const vol = create({
        '/usr/bin/bash': '...',
      });

      vol.rmSync('/usr/bin', { recursive: true });

      expect(vol.toJSON()).toEqual({ '/usr': null });
    });

    it('deletes all directory contents recursively when recursive flag is set', () => {
      const vol = create({
        '/a/a/a': '1',
        '/a/a/b': '2',
        '/a/a/c': '3',
        '/a/b/a': '4',
        '/a/b/b': '5',
        '/a/c/a': '6',
      });

      vol.rmSync('/a/a', { recursive: true });

      expect(vol.toJSON()).toEqual({
        '/a/b/a': '4',
        '/a/b/b': '5',
        '/a/c/a': '6',
      });

      vol.rmSync('/a/c', { recursive: true });

      expect(vol.toJSON()).toEqual({
        '/a/b/a': '4',
        '/a/b/b': '5',
      });

      vol.rmSync('/a/b', { recursive: true });

      expect(vol.toJSON()).toEqual({
        '/a': null,
      });

      vol.rmSync('/a', { recursive: true });

      expect(vol.toJSON()).toEqual({});
    });
  });

  it('throws EACCES when containing directory has insufficient permissions', () => {
    const perms = [
      0o666, // rw
      0o555, // rx
      0o111, // x
    ];
    perms.forEach(perm => {
      const vol = create({ '/foo/test': 'test' });
      vol.chmodSync('/foo', perm);
      expect(() => {
        vol.rmSync('/foo/test');
      }).toThrowError(/EACCES/);
    });
  });

  it('throws EACCES when intermediate directory has insufficient permissions', async () => {
    const vol = create({ '/foo/test': 'test' });
    vol.chmodSync('/foo', 0o666); // rw
    expect(() => {
      vol.rmSync('/foo/test');
    }).toThrow(/EACCES/);
  });
});
