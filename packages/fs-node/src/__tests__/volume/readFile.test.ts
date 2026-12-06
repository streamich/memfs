import { of } from 'thingies';
import { memfs } from '../util';
import { constants } from '@jsonjoy.com/fs-node-utils';

const { O_RDONLY, O_NOFOLLOW } = constants;

describe('.readFile()', () => {
  it('can read a file', async () => {
    const { fs } = memfs({ '/dir/test.txt': '01234567' });
    const data = await fs.promises.readFile('/dir/test.txt', { encoding: 'utf8' });
    expect(data).toBe('01234567');
  });

  it('infers a string when an encoding is specified', async () => {
    const { fs } = memfs({ '/foo': 'hello' });
    const fromString: string = await fs.promises.readFile('/foo', 'utf8');
    const fromObject: string = await fs.promises.readFile('/foo', { encoding: 'utf8', flag: 'r' });
    expect(fromString.toUpperCase()).toBe('HELLO');
    expect(fromObject.toUpperCase()).toBe('HELLO');
  });

  it('infers a Buffer when no text encoding is specified', async () => {
    const { fs } = memfs({ '/foo': 'hello' });
    const defaults: Buffer = await fs.promises.readFile('/foo');
    const fromObject: Buffer = await fs.promises.readFile('/foo', { flag: 'r' });
    const fromBufferEncoding: Buffer = await fs.promises.readFile('/foo', 'buffer');
    const fromBufferObject: Buffer = await fs.promises.readFile('/foo', { encoding: 'buffer' });
    for (const data of [defaults, fromObject, fromBufferEncoding, fromBufferObject]) {
      expect(Buffer.isBuffer(data)).toBe(true);
      expect(data.toString('utf8')).toBe('hello');
    }
  });

  it('throws if file does not exist', async () => {
    const { fs } = memfs({ '/dir/test.txt': '01234567' });
    const [, err] = await of(fs.promises.readFile('/dir/test-NOT-FOUND.txt', { encoding: 'utf8' }));
    expect(err).toBeInstanceOf(Error);
    expect((err as any).code).toBe('ENOENT');
  });

  it('throws EACCES if file has insufficient permissions', async () => {
    const { fs } = memfs({ '/foo': 'test' });
    fs.chmodSync('/foo', 0o333); // wx
    return expect(fs.promises.readFile('/foo')).rejects.toThrow(/EACCES/);
  });

  it('throws EACCES if containing directory has insufficient permissions', async () => {
    const { fs } = memfs({ '/foo/bar': 'test' });
    fs.chmodSync('/foo', 0o666); // rw
    return expect(fs.promises.readFile('/foo/bar')).rejects.toThrow(/EACCES/);
  });

  it('throws EACCES if intermediate directory has insufficient permissions', async () => {
    const { fs } = memfs({ '/foo/bar': 'test' });
    fs.chmodSync('/', 0o666); // rw
    return expect(fs.promises.readFile('/foo/bar')).rejects.toThrow(/EACCES/);
  });

  it('accepts a numeric flag', async () => {
    const { fs } = memfs({ '/foo': 'hello' });
    const data = await fs.promises.readFile('/foo', { flag: O_RDONLY | O_NOFOLLOW, encoding: 'utf8' });
    expect(data).toBe('hello');
  });

  it('rejects with ELOOP when a numeric O_NOFOLLOW flag meets a symlink', async () => {
    const { fs } = memfs({ '/foo': 'hello' });
    fs.symlinkSync('/foo', '/link');
    return expect(fs.promises.readFile('/link', { flag: O_RDONLY | O_NOFOLLOW })).rejects.toHaveProperty(
      'code',
      'ELOOP',
    );
  });

  it('rejects with ELOOP, not EISDIR, when O_NOFOLLOW meets a symlink to a directory', async () => {
    const { fs } = memfs({ '/dir/file': 'x' });
    fs.symlinkSync('/dir', '/dirlink');
    return expect(fs.promises.readFile('/dirlink', { flag: O_RDONLY | O_NOFOLLOW })).rejects.toHaveProperty(
      'code',
      'ELOOP',
    );
  });

  it('accepts a numeric flag in the callback form', done => {
    const { fs } = memfs({ '/foo': 'hello' });
    fs.readFile('/foo', { flag: O_RDONLY | O_NOFOLLOW, encoding: 'utf8' }, (err, data) => {
      expect(err).toBeFalsy();
      expect(data).toBe('hello');
      done();
    });
  });
});

describe('.readFileSync()', () => {
  it('supports Node null options and explicit undefined flags', () => {
    const { fs } = memfs({ '/file': 'abc' });
    const nodeFs: Pick<typeof import('node:fs'), 'readFileSync'> = fs;

    expect(nodeFs.readFileSync('/file', null)).toEqual(Buffer.from('abc'));
    expect(nodeFs.readFileSync('/file', { flag: undefined, encoding: 'utf8' })).toBe('abc');
  });

  it('reads into the supplied view and returns only the bytes read', () => {
    const { fs } = memfs({ '/file': 'abc' });
    const memory = new ArrayBuffer(8);
    const target = new DataView(memory, 2, 5);
    const read = fs.readFileSync('/file', { buffer: target });

    expect(read).toEqual(Buffer.from('abc'));
    expect(read.buffer).toBe(memory);
    expect(read.byteOffset).toBe(2);
    expect(read.byteLength).toBe(3);
  });

  it('calls the buffer factory with the file size and retains the file cursor on a capacity error', () => {
    const { fs } = memfs({ '/file': 'abc' });
    const fd = fs.openSync('/file', 'r');
    const factory = jest.fn((size: number) => Buffer.alloc(size));

    expect(() => fs.readFileSync(fd, { buffer: Buffer.alloc(1) })).toThrow(
      expect.objectContaining({ code: 'ERR_INVALID_ARG_VALUE' }),
    );
    expect(fs.readFileSync(fd, { buffer: factory })).toEqual(Buffer.from('abc'));
    expect(factory).toHaveBeenCalledWith(3);
    expect(fs.readFileSync(fd)).toEqual(Buffer.alloc(0));
    fs.closeSync(fd);
  });

  it('validates the supplied buffer before opening the file', () => {
    const { fs } = memfs({});
    expect(() => Reflect.apply(fs.readFileSync, undefined, ['/absent', { buffer: null }])).toThrow(
      expect.objectContaining({ code: 'ERR_INVALID_ARG_TYPE' }),
    );
  });

  it('uses the descriptor position and decodes the supplied buffer', () => {
    const { fs } = memfs({ '/file': 'abc' });
    const fd = fs.openSync('/file', 'r');
    fs.readSync(fd, Buffer.alloc(1));
    expect(() => fs.readFileSync(fd, { buffer: () => Buffer.alloc(2) })).toThrow(
      expect.objectContaining({ code: 'ERR_INVALID_ARG_VALUE', message: expect.stringContaining('options.buffer()') }),
    );
    const buffer = Buffer.alloc(3);
    expect(fs.readFileSync(fd, { buffer, encoding: 'utf8' })).toBe('bc');
    expect(buffer).toEqual(Buffer.from([98, 99, 0]));
    fs.closeSync(fd);
  });

  it('preserves the backing store of a shared buffer view', () => {
    const { fs } = memfs({ '/file': 'abc' });
    const memory = new SharedArrayBuffer(8);
    const result: Buffer<SharedArrayBuffer> = fs.readFileSync('/file', { buffer: new Uint8Array(memory, 2, 5) });

    expect(result.buffer).toBe(memory);
    expect(result.toString()).toBe('abc');
  });

  it('infers text or bytes from the encoding', () => {
    const { fs } = memfs({ '/foo': 'hello' });
    const fromString: string = fs.readFileSync('/foo', 'utf8');
    const fromObject: string = fs.readFileSync('/foo', { encoding: 'utf8', flag: 'r' });
    const defaults: Buffer = fs.readFileSync('/foo');
    const fromBufferEncoding: Buffer = fs.readFileSync('/foo', 'buffer');

    expect(fromString).toBe('hello');
    expect(fromObject).toBe('hello');
    expect(defaults).toEqual(Buffer.from('hello'));
    expect(fromBufferEncoding).toEqual(Buffer.from('hello'));
  });

  it('throws ENOTDIR when reading file with trailing slash', () => {
    const { fs } = memfs({ '/foo': 'hello' });

    // Reading file without trailing slash should work
    expect(fs.readFileSync('/foo', 'utf8')).toBe('hello');

    // Reading file with trailing slash should throw ENOTDIR
    expect(() => fs.readFileSync('/foo/', 'utf8')).toThrow(/ENOTDIR/);
  });

  it('throws EISDIR when reading directory with or without trailing slash', () => {
    const { fs } = memfs({ '/dir/file.txt': 'content' });

    // Reading directory without trailing slash should throw EISDIR
    expect(() => fs.readFileSync('/dir', 'utf8')).toThrow(/EISDIR/);

    // Reading directory with trailing slash should throw EISDIR
    expect(() => fs.readFileSync('/dir/', 'utf8')).toThrow(/EISDIR/);
  });

  it('handles root path correctly', () => {
    const { fs } = memfs({});

    // Root path without trailing slash should throw EISDIR
    expect(() => fs.readFileSync('/', 'utf8')).toThrow(/EISDIR/);

    // Root path with trailing slash should also throw EISDIR
    expect(() => fs.readFileSync('/', 'utf8')).toThrow(/EISDIR/);
  });

  it('accepts a numeric flag', () => {
    const { fs } = memfs({ '/foo': 'hello' });
    expect(fs.readFileSync('/foo', { flag: O_RDONLY | O_NOFOLLOW, encoding: 'utf8' })).toBe('hello');
  });

  it('throws ELOOP when a numeric O_NOFOLLOW flag meets a symlink', () => {
    const { fs } = memfs({ '/foo': 'hello' });
    fs.symlinkSync('/foo', '/link');
    expect(() => fs.readFileSync('/link', { flag: O_RDONLY | O_NOFOLLOW })).toThrow(
      expect.objectContaining({ code: 'ELOOP' }),
    );
  });

  it('throws ELOOP, not EISDIR, when O_NOFOLLOW meets a symlink to a directory', () => {
    const { fs } = memfs({ '/dir/file': 'x' });
    fs.symlinkSync('/dir', '/dirlink');
    expect(() => fs.readFileSync('/dirlink', { flag: O_RDONLY | O_NOFOLLOW })).toThrow(
      expect.objectContaining({ code: 'ELOOP', path: '/dirlink' }),
    );
    expect(() => fs.readFileSync('/dirlink/', { flag: O_RDONLY | O_NOFOLLOW })).toThrow(
      expect.objectContaining({ code: 'EISDIR', syscall: 'read' }),
    );
  });

  it('reports the path as given', () => {
    const { fs } = memfs({ '/foo': 'hello', '/dir/file': 'x' });
    fs.symlinkSync('/dir', '/dirlink');
    expect(() => fs.readFileSync('/foo/')).toThrow(expect.objectContaining({ code: 'ENOTDIR', path: '/foo/' }));
    expect(() => fs.readFileSync('/dirlink/')).toThrow(expect.objectContaining({ code: 'EISDIR', syscall: 'read' }));
  });

  it('throws EISDIR for a directory fd', () => {
    const { fs } = memfs({ '/dir/file': 'x' });
    const fd = fs.openSync('/dir', 'r');
    expect(() => fs.readFileSync(fd)).toThrow(expect.objectContaining({ code: 'EISDIR' }));
    fs.closeSync(fd);
  });
});
