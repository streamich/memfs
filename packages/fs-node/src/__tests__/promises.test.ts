import { getEventListeners } from 'events';
import { promisify } from '@jsonjoy.com/fs-node-builtins/lib/util';
import { Volume } from '../volume';
import { memfs } from './util';
import { Readable } from '@jsonjoy.com/fs-node-builtins/lib/stream';
import { Dir } from '../Dir';
import { constants } from '@jsonjoy.com/fs-node-utils';

const { O_RDONLY, O_NOFOLLOW } = constants;

describe('Promises API', () => {
  it('reads into a supplied view without closing an open handle', async () => {
    const { fs } = memfs({ '/file': 'abc' });
    const handle = await fs.promises.open('/file');
    const memory = new ArrayBuffer(8);
    const factory = jest.fn(() => new DataView(memory, 2, 5));
    const bytes = await fs.promises.readFile(handle, { buffer: factory, encoding: null });
    expect(factory).toHaveBeenCalledWith(3);
    expect(bytes.buffer).toBe(memory);
    expect(bytes.byteOffset).toBe(2);
    expect(bytes.toString()).toBe('abc');
    expect((await handle.stat()).size).toBe(3);
    await handle.close();
  });

  it('accepts Buffer paths and rejects a closed read handle', async () => {
    const { fs } = memfs({});
    const file = Buffer.from('/file');
    await fs.promises.writeFile(file, 'contents');
    expect(await fs.promises.readFile(file, 'utf8')).toBe('contents');
    const handle = await fs.promises.open(file);
    await handle.close();
    await expect(fs.promises.readFile(handle)).rejects.toMatchObject({ code: 'EBADF', syscall: 'readFile' });
  });

  it('writes an async iterable of strings and views and honors abort signals', async () => {
    const { fs } = memfs({});
    const chunks = async function* () {
      yield 'a';
      yield new DataView(Uint8Array.from([98]).buffer);
    };
    await fs.promises.writeFile('/file', chunks(), { flush: true });
    expect(fs.readFileSync('/file', 'utf8')).toBe('ab');
    const signal = AbortSignal.abort('stop');
    await expect(fs.promises.writeFile('/other', chunks(), { signal })).rejects.toMatchObject({ code: 'ABORT_ERR' });
    await expect(fs.promises.readFile('/file', { signal })).rejects.toMatchObject({ code: 'ABORT_ERR' });
    expect(fs.existsSync('/other')).toBe(false);
  });

  describe('FileHandle', () => {
    it('API should have a FileHandle property', () => {
      const vol = new Volume();
      const { promises } = vol;
      expect(typeof promises.FileHandle).toBe('function');
    });
    describe('fd', () => {
      it('FileHandle should have a fd property', async () => {
        const vol = new Volume();
        const { promises } = vol;
        vol.fromJSON({
          '/foo': 'bar',
        });
        const fileHandle = await promises.open('/foo', 'r');
        expect(typeof fileHandle.fd).toEqual('number');
        await fileHandle.close();
      });
    });
    describe('appendFile(data[, options])', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      it('Append data to an existing file', async () => {
        const fileHandle = await promises.open('/foo', 'a');
        await fileHandle.appendFile('baz');
        expect(vol.readFileSync('/foo').toString()).toEqual('barbaz');
        await fileHandle.close();
      });
      it('Reject when the file handle was closed', async () => {
        const fileHandle = await promises.open('/foo', 'a');
        await fileHandle.close();
        return expect(fileHandle.appendFile('/foo', 'baz')).rejects.toBeInstanceOf(Error);
      });
    });
    describe('chmod(mode)', () => {
      let vol;
      beforeEach(() => {
        vol = new Volume();
        vol.fromJSON({
          '/foo': 'bar',
        });
      });
      it('Change mode of existing file', async () => {
        const { promises } = vol;
        const fileHandle = await promises.open('/foo', 'a');
        await fileHandle.chmod(0o444);
        expect(vol.statSync('/foo').mode & 0o777).toEqual(0o444);
        await fileHandle.close();
      });
      it('Reject when the file handle was closed', async () => {
        const { promises } = vol;
        const fileHandle = await promises.open('/foo', 'a');
        await fileHandle.close();
        return expect(fileHandle.chmod(0o666)).rejects.toBeInstanceOf(Error);
      });
    });
    describe('chown(uid, gid)', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      const { uid, gid } = vol.statSync('/foo');
      it('Change uid and gid of existing file', async () => {
        const fileHandle = await promises.open('/foo', 'a');
        await fileHandle.chown(uid + 1, gid + 1);
        const stats = vol.statSync('/foo');
        expect(stats.uid).toEqual(uid + 1);
        expect(stats.gid).toEqual(gid + 1);
        await fileHandle.close();
      });
      it('Reject when the file handle was closed', async () => {
        const fileHandle = await promises.open('/foo', 'a');
        await fileHandle.close();
        return expect(fileHandle.chown(uid + 2, gid + 2)).rejects.toBeInstanceOf(Error);
      });
    });
    // close(): covered by all other tests
    it('supports createReadStream()', done => {
      const vol = Volume.fromJSON({
        '/test.txt': 'Hello',
      });
      vol.promises
        .open('/test.txt', 'r')
        .then(fh => {
          const readStream = fh.createReadStream({});
          readStream.setEncoding('utf8');
          let readData = '';
          readStream.on('readable', () => {
            const chunk = readStream.read();
            if (chunk != null) readData += chunk;
          });
          readStream.on('end', () => {
            expect(readData).toEqual('Hello');
            done();
          });
        })
        .catch(err => {
          expect(err).toBeNull();
        });
    });
    it('supports createWriteStream()', async () => {
      const vol = new Volume();
      const fh = await vol.promises.open('/test.txt', 'wx', 0o600);
      const writeStream = fh.createWriteStream({});
      await promisify(writeStream.write.bind(writeStream))(Buffer.from('Hello'));
      await promisify(writeStream.close.bind(writeStream))();
      expect(vol.toJSON()).toEqual({
        '/test.txt': 'Hello',
      });
    });
    describe('datasync()', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      it('Synchronize data with an existing file', async () => {
        const fileHandle = await promises.open('/foo', 'r+');
        await fileHandle.datasync();
        expect(vol.readFileSync('/foo').toString()).toEqual('bar');
        await fileHandle.close();
      });
      it('Reject when the file handle was closed', async () => {
        const fileHandle = await promises.open('/foo', 'r+');
        await fileHandle.close();
        return expect(fileHandle.datasync()).rejects.toBeInstanceOf(Error);
      });
    });
    describe('read(buffer, offset, length, position)', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      it('Read data from an existing file', async () => {
        const fileHandle = await promises.open('/foo', 'r+');
        const buff = Buffer.from('foofoo');
        const { bytesRead, buffer } = await fileHandle.read(buff, 0, 6, 0);
        expect(bytesRead).toEqual(3);
        expect(buffer).toBe(buff);
        await fileHandle.close();
      });
      it('Reject when the file handle was closed', async () => {
        const fileHandle = await promises.open('/foo', 'r+');
        await fileHandle.close();
        return expect(fileHandle.read(Buffer.from('foo'), 0, 42, 0)).rejects.toBeInstanceOf(Error);
      });
    });
    describe('readv(buffers, position)', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'Hello, world!',
      });
      it('Read data from an existing file', async () => {
        const fileHandle = await promises.open('/foo', 'r+');
        const buf1 = Buffer.alloc(5);
        const buf2 = Buffer.alloc(5);
        const { bytesRead, buffers } = await fileHandle.readv([buf1, buf2], 0);
        expect(bytesRead).toEqual(10);
        expect(buffers).toEqual([buf1, buf2]);
        expect(buf1.toString()).toEqual('Hello');
        expect(buf2.toString()).toEqual(', wor');
        await fileHandle.close();
      });
      it('Reject when the file handle was closed', async () => {
        const fileHandle = await promises.open('/foo', 'r+');
        await fileHandle.close();
        return expect(fileHandle.readv([Buffer.alloc(10)], 0)).rejects.toBeInstanceOf(Error);
      });
    });

    describe('readFile([options])', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      it('Read data from an existing file', async () => {
        const fileHandle = await promises.open('/foo', 'r+');
        expect((await fileHandle.readFile()).toString()).toEqual('bar');
        await fileHandle.close();
      });
      it('Reject when the file handle was closed', async () => {
        const fileHandle = await promises.open('/foo', 'r+');
        await fileHandle.close();
        return expect(fileHandle.readFile()).rejects.toBeInstanceOf(Error);
      });
    });
    describe('stat()', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      it('Return stats of an existing file', async () => {
        const fileHandle = await promises.open('/foo', 'r+');
        expect((await fileHandle.stat()).isFile()).toEqual(true);
        await fileHandle.close();
      });
      it('Reject when the file handle was closed', async () => {
        const fileHandle = await promises.open('/foo', 'r+');
        await fileHandle.close();
        return expect(fileHandle.stat()).rejects.toBeInstanceOf(Error);
      });
    });
    describe('.stat(path, options)', () => {
      const { promises: vol } = new Volume();

      it('Does not reject when entry does not exist if throwIfNoEntry is false', async () => {
        const stat = await vol.stat('/no', { throwIfNoEntry: false });
        expect(stat).toBeUndefined();
      });
      it('Rejects when entry does not exist if throwIfNoEntry is true', async () => {
        await expect(vol.stat('/foo', { throwIfNoEntry: true })).rejects.toBeInstanceOf(Error);
      });
      it('Rejects when entry does not exist if throwIfNoEntry is not specified', async () => {
        await expect(vol.stat('/foo')).rejects.toBeInstanceOf(Error);
      });
      it('Rejects when entry does not exist if throwIfNoEntry is explicitly undefined', async () => {
        await expect(vol.stat('/foo', { throwIfNoEntry: undefined })).rejects.toBeInstanceOf(Error);
      });
    });
    describe('.lstat(path, options)', () => {
      const { promises: vol } = new Volume();

      it('Does not throw when entry does not exist if throwIfNoEntry is false', async () => {
        const stat = await vol.lstat('/foo', { throwIfNoEntry: false });
        expect(stat).toBeUndefined();
      });
      it('Rejects when entry does not exist if throwIfNoEntry is true', async () => {
        await expect(vol.lstat('/foo', { throwIfNoEntry: true })).rejects.toBeInstanceOf(Error);
      });
      it('Rejects when entry does not exist if throwIfNoEntry is not specified', async () => {
        await expect(vol.lstat('/foo')).rejects.toBeInstanceOf(Error);
      });
      it('Rejects when entry does not exist if throwIfNoEntry is explicitly undefined', async () => {
        await expect(vol.lstat('/foo', { throwIfNoEntry: undefined })).rejects.toBeInstanceOf(Error);
      });
    });
    describe('truncate([len])', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': '0123456789',
      });
      it('Truncate an existing file', async () => {
        const fileHandle = await promises.open('/foo', 'r+');
        await fileHandle.truncate(5);
        expect(vol.readFileSync('/foo').toString()).toEqual('01234');
        await fileHandle.truncate(7);
        expect(vol.readFileSync('/foo').toString()).toEqual('01234\0\0');
        await fileHandle.close();
      });
      it('Reject when the file handle was closed', async () => {
        const fileHandle = await promises.open('/foo', 'r+');
        await fileHandle.close();
        return expect(fileHandle.truncate(5)).rejects.toBeInstanceOf(Error);
      });
    });
    describe('utimes(atime, mtime)', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': '0123456789',
      });
      const fttDeparture = new Date(1985, 9, 26, 1, 21); // ftt stands for "first time travel" :-)
      const fttArrival = new Date(fttDeparture.getTime() + 60000);
      it('Changes times of an existing file', async () => {
        const fileHandle = await promises.open('/foo', 'r+');
        await fileHandle.utimes(fttArrival, fttDeparture);
        const stats = vol.statSync('/foo');
        expect(stats.atime).toEqual(new Date(fttArrival as any));
        expect(stats.mtime).toEqual(new Date(fttDeparture as any));
        await fileHandle.close();
      });
      it('Reject when the file handle was closed', async () => {
        const fileHandle = await promises.open('/foo', 'r+');
        await fileHandle.close();
        return expect(fileHandle.utimes(fttArrival, fttDeparture)).rejects.toBeInstanceOf(Error);
      });
    });
    describe('write(buffer[, offset[, length[, position]]])', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      it('Write data to an existing file', async () => {
        const fileHandle = await promises.open('/foo', 'w');
        await fileHandle.write(Buffer.from('foo'));
        expect(vol.readFileSync('/foo').toString()).toEqual('foo');
        await fileHandle.close();
      });
      it('Reject when the file handle was closed', async () => {
        const fileHandle = await promises.open('/foo', 'w');
        await fileHandle.close();
        return expect(fileHandle.write(Buffer.from('foo'))).rejects.toBeInstanceOf(Error);
      });
    });
    describe('writev(buffers[, position])', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'Hello, world!',
      });
      it('Write data to an existing file', async () => {
        const fileHandle = await promises.open('/foo', 'w');
        const buf1 = Buffer.from('foo');
        const buf2 = Buffer.from('bar');
        const { bytesWritten, buffers } = await fileHandle.writev([buf1, buf2], 0);
        expect(vol.readFileSync('/foo').toString()).toEqual('foobar');
        expect(bytesWritten).toEqual(6);
        expect(buffers).toEqual([buf1, buf2]);
        await fileHandle.close();
      });
      it('Reject when the file handle was closed', async () => {
        const fileHandle = await promises.open('/foo', 'w');
        await fileHandle.close();
        return expect(fileHandle.writev([Buffer.from('foo')], 0)).rejects.toBeInstanceOf(Error);
      });
    });
    describe('writeFile(data[, options])', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      it('Write data to an existing file', async () => {
        const fileHandle = await promises.open('/foo', 'w');
        await fileHandle.writeFile('foo');
        expect(vol.readFileSync('/foo').toString()).toEqual('foo');
        await fileHandle.close();
      });
      it('Reject when the file handle was closed', async () => {
        const fileHandle = await promises.open('/foo', 'w');
        await fileHandle.close();
        return expect(fileHandle.writeFile('foo')).rejects.toBeInstanceOf(Error);
      });
    });
  });
  describe('access(path[, mode])', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo': 'bar',
    });
    it('Resolve when file exists', () => {
      return expect(promises.access('/foo')).resolves.toBeUndefined();
    });
    it('Reject when file does not exist', () => {
      return expect(promises.access('/bar')).rejects.toBeInstanceOf(Error);
    });
  });
  describe('appendFile(path, data[, options])', () => {
    it('Append data to existing file', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      await promises.appendFile('/foo', 'baz');
      expect(vol.readFileSync('/foo').toString()).toEqual('barbaz');
    });
    it('Append data to existing file using FileHandle', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      const fileHandle = await promises.open('/foo', 'a');
      await promises.appendFile(fileHandle, 'baz');
      await fileHandle.close();
      expect(vol.readFileSync('/foo').toString()).toEqual('barbaz');
    });
    it('Reject when trying to write on a directory', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': null,
      });
      return expect(promises.appendFile('/foo', 'bar')).rejects.toBeInstanceOf(Error);
    });
    it('Reject when trying to write on a file with non existing parental directory containing dots', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo.ts': 'some content',
      });
      return expect(promises.appendFile('/foo.ts/bar.ts', '...')).rejects.toHaveProperty('code', 'ENOTDIR');
    });
    it('Reject when trying to write to nested path with non-existent parent', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({});
      return expect(promises.appendFile('/does/not/exist.ts/bar.ts', '...')).rejects.toHaveProperty('code', 'ENOENT');
    });
  });
  describe('chmod(path, mode)', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo': 'bar',
    });
    it('Change mode of existing file', async () => {
      await promises.chmod('/foo', 0o444);
      expect(vol.statSync('/foo').mode & 0o777).toEqual(0o444);
    });
    it('Reject when file does not exist', () => {
      return expect(promises.chmod('/bar', 0o444)).rejects.toBeInstanceOf(Error);
    });
  });
  describe('chown(path, uid, gid)', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo': 'bar',
    });
    it('Change uid and gid of existing file', async () => {
      const { uid, gid } = vol.statSync('/foo');
      await promises.chown('/foo', uid + 1, gid + 1);
      const stats = vol.statSync('/foo');
      expect(stats.uid).toEqual(uid + 1);
      expect(stats.gid).toEqual(gid + 1);
    });
    it('Reject when file does not exist', () => {
      return expect(promises.chown('/bar', 0, 0)).rejects.toBeInstanceOf(Error);
    });
  });
  describe('copyFile(src, dest[, flags])', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo': 'bar',
    });
    it('Copy existing file', async () => {
      await promises.copyFile('/foo', '/bar');
      expect(vol.readFileSync('/bar').toString()).toEqual('bar');
    });
    it('Reject when file does not exist', () => {
      return expect(promises.copyFile('/baz', '/qux')).rejects.toBeInstanceOf(Error);
    });
  });
  describe('lchmod(path, mode)', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo': 'bar',
    });
    vol.symlinkSync('/foo', '/bar');
    it('Change mode of existing file', async () => {
      await promises.lchmod('/bar', 0o444);
      expect(vol.statSync('/foo').mode & 0o777).toEqual(0o666);
      expect(vol.lstatSync('/bar').mode & 0o777).toEqual(0o444);
    });
    it('Reject when file does not exist', () => {
      return expect(promises.lchmod('/baz', 0o444)).rejects.toBeInstanceOf(Error);
    });
  });
  describe('lchown(path, uid, gid)', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo': 'bar',
    });
    vol.symlinkSync('/foo', '/bar');
    it('Change uid and gid of existing file', async () => {
      const fooStatsBefore = vol.statSync('/foo');
      const { uid, gid } = vol.statSync('/bar');
      await promises.lchown('/bar', uid + 1, gid + 1);
      const fooStatsAfter = vol.statSync('/foo');
      expect(fooStatsAfter.uid).toEqual(fooStatsBefore.uid);
      expect(fooStatsAfter.gid).toEqual(fooStatsBefore.gid);
      const stats = vol.lstatSync('/bar');
      expect(stats.uid).toEqual(uid + 1);
      expect(stats.gid).toEqual(gid + 1);
    });
    it('Reject when file does not exist', () => {
      return expect(promises.lchown('/baz', 0, 0)).rejects.toBeInstanceOf(Error);
    });
  });
  describe('link(existingPath, newPath)', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo': 'bar',
    });
    it('Create hard link on existing file', async () => {
      await promises.link('/foo', '/bar');
      expect(vol.existsSync('/bar')).toEqual(true);
    });
    it('Reject when file does not exist', () => {
      return expect(promises.link('/baz', '/qux')).rejects.toBeInstanceOf(Error);
    });
  });

  describe('lstat(path)', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo': 'bar',
    });
    vol.symlinkSync('/foo', '/bar');

    it('Get stats on an existing symbolic link', async () => {
      const stats = await promises.lstat('/bar');
      expect(stats.isSymbolicLink()).toEqual(true);
    });

    it('Reject when symbolic link does not exist', () => {
      return expect(promises.lstat('/baz')).rejects.toBeInstanceOf(Error);
    });
  });

  describe('mkdir(path[, options])', () => {
    const vol = new Volume();
    const { promises } = vol;

    it('Creates a directory', async () => {
      await promises.mkdir('/foo');
      expect(vol.statSync('/foo').isDirectory()).toEqual(true);
    });

    it('Reject when a file already exists', () => {
      vol.writeFileSync('/bar', 'bar');
      return expect(promises.mkdir('/bar')).rejects.toBeInstanceOf(Error);
    });
  });

  describe('mkdtemp(prefix[, options])', () => {
    const vol = new Volume();
    const { promises } = vol;
    it('Creates a temporary directory', async () => {
      const tmp = await promises.mkdtemp('/foo');
      expect(vol.statSync(tmp).isDirectory()).toEqual(true);
    });
    it('Reject when parent directory does not exist', () => {
      return expect(promises.mkdtemp('/foo/bar')).rejects.toBeInstanceOf(Error);
    });
  });

  describe('open(path, flags[, mode])', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo': 'bar',
    });

    it('Open an existing file', async () => {
      expect(await promises.open('/foo', 'r')).toBeInstanceOf(promises.FileHandle);
    });

    it('Reject when file does not exist', () => {
      return expect(promises.open('/bar', 'r')).rejects.toBeInstanceOf(Error);
    });

    it('Reject with ELOOP when O_NOFOLLOW is set and the path is a symlink', () => {
      vol.symlinkSync('/foo', '/foo-link');
      return expect(promises.open('/foo-link', O_RDONLY | O_NOFOLLOW)).rejects.toHaveProperty('code', 'ELOOP');
    });
  });

  describe('opendir(path[, options])', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo/bar': 'bar',
      '/foo/baz/bar': 'bazbar',
    });

    it('Open an existing directory', async () => {
      expect(await promises.opendir('/foo')).toBeInstanceOf(Dir);
    });

    it('Reject when directory does not exist', () => {
      return expect(promises.opendir('/bar')).rejects.toBeInstanceOf(Error);
    });

    it('Reject when directory is a file', () => {
      return expect(promises.opendir('/foo/bar')).rejects.toThrow(/ENOTDIR/);
    });
  });

  describe('readdir(path[, options])', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo': null,
      '/foo/bar': 'bar',
      '/foo/baz': 'baz',
    });

    it('Read an existing directory', async () => {
      expect(await promises.readdir('/foo')).toEqual(['bar', 'baz']);
    });

    it('Reject when directory does not exist', () => {
      return expect(promises.readdir('/bar')).rejects.toBeInstanceOf(Error);
    });
  });
  describe('readFile(id[, options])', () => {
    it('Read existing file', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      expect((await promises.readFile('/foo')).toString()).toEqual('bar');
    });
    it('Read existing file using FileHandle', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      const fileHandle = await promises.open('/foo', 'r');
      expect((await promises.readFile(fileHandle)).toString()).toEqual('bar');
      await fileHandle.close();
    });
    it('Reject when file does not exist', () => {
      const vol = new Volume();
      const { promises } = vol;
      return expect(promises.readFile('/foo')).rejects.toBeInstanceOf(Error);
    });
  });
  describe('readlink(path[, options])', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.symlinkSync('/foo', '/bar');
    it('Read an existing symbolic link', async () => {
      expect((await promises.readlink('/bar')).toString()).toEqual('/foo');
    });
    it('Reject when symbolic link does not exist', () => {
      return expect(promises.readlink('/foo')).rejects.toBeInstanceOf(Error);
    });
  });
  describe('realpath(path[, options])', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo': null,
      '/foo/bar': null,
      '/foo/baz': 'baz',
    });
    vol.symlinkSync('/foo/baz', '/foo/qux');
    it('Return real path of existing file', async () => {
      expect((await promises.realpath('/foo/bar/../qux')).toString()).toEqual('/foo/baz');
    });
    it('Reject when file does not exist', () => {
      return expect(promises.realpath('/bar')).rejects.toBeInstanceOf(Error);
    });
  });
  describe('rename(oldPath, newPath)', () => {
    it('Rename existing file', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      await promises.rename('/foo', '/bar');
      expect(vol.readFileSync('/bar').toString()).toEqual('bar');
    });
    it('Reject when file does not exist', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      return expect(promises.rename('/bar', '/baz')).rejects.toBeInstanceOf(Error);
    });
  });
  describe('rmdir(path)', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo': null,
    });
    it('Remove an existing directory', async () => {
      await promises.rmdir('/foo');
      expect(vol.existsSync('/foo')).toEqual(false);
    });
    it('Reject when directory does not exist', () => {
      return expect(promises.rmdir('/bar')).rejects.toBeInstanceOf(Error);
    });
  });
  describe('stat(path)', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo': null,
    });
    it('Return stats of an existing directory', async () => {
      expect((await promises.stat('/foo')).isDirectory()).toEqual(true);
    });
    it('Reject when directory does not exist', () => {
      return expect(promises.stat('/bar')).rejects.toBeInstanceOf(Error);
    });
  });
  describe('symlink(target, path[, type])', () => {
    it('Create symbolic link', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      await promises.symlink('/foo', '/bar');
      expect(vol.lstatSync('/bar').isSymbolicLink()).toEqual(true);
    });
    it('Reject when file already exists', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      return expect(promises.symlink('/bar', '/foo')).rejects.toBeInstanceOf(Error);
    });
  });
  describe('truncate(path[, len])', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo': '0123456789',
    });
    it('Truncate an existing file', async () => {
      await promises.truncate('/foo', 5);
      expect(vol.readFileSync('/foo').toString()).toEqual('01234');
      await promises.truncate('/foo', 7);
      expect(vol.readFileSync('/foo').toString()).toEqual('01234\0\0');
    });
    it('Reject when file does not exist', () => {
      return expect(promises.truncate('/bar')).rejects.toBeInstanceOf(Error);
    });
  });
  describe('unlink(path)', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo': 'bar',
    });
    it('Unlink an existing file', async () => {
      await promises.unlink('/foo');
      expect(vol.existsSync('/foo')).toEqual(false);
    });
    it('Reject when file does not exist', () => {
      return expect(promises.unlink('/bar')).rejects.toBeInstanceOf(Error);
    });
  });
  describe('utimes(path, atime, mtime)', () => {
    const vol = new Volume();
    const { promises } = vol;
    vol.fromJSON({
      '/foo': 'bar',
    });
    const fttDeparture = new Date(1985, 9, 26, 1, 21);
    const fttArrival = new Date(fttDeparture.getTime() + 60000);
    it('Changes times of an existing file', async () => {
      await promises.utimes('/foo', fttArrival, fttDeparture);
      const stats = vol.statSync('/foo');
      expect(stats.atime).toEqual(new Date(fttArrival as any));
      expect(stats.mtime).toEqual(new Date(fttDeparture as any));
    });
    it('Reject when file does not exist', () => {
      return expect(promises.utimes('/bar', fttArrival, fttDeparture)).rejects.toBeInstanceOf(Error);
    });
  });
  describe('writeFile(id, data[, options])', () => {
    it('accepts a bare encoding in synchronous and promise calls', async () => {
      const vol = new Volume();
      vol.writeFileSync('/sync', 'café', 'latin1');
      await vol.promises.writeFile('/async', 'café', 'latin1');
      const bytes = Buffer.from([99, 97, 102, 233]);

      expect(vol.readFileSync('/sync')).toEqual(bytes);
      expect(vol.readFileSync('/async')).toEqual(bytes);
    });

    it('Write data to an existing file', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': '',
      });
      await promises.writeFile('/foo', 'bar');
      expect(vol.readFileSync('/foo').toString()).toEqual('bar');
    });
    it('Write data to existing file using FileHandle', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': '',
      });
      const fileHandle = await promises.open('/foo', 'w');
      await promises.writeFile(fileHandle, 'bar');
      expect(vol.readFileSync('/foo').toString()).toEqual('bar');
      await fileHandle.close();
    });
    it('Write data to an existing file using stream as source', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': '',
      });
      const text = 'bar';
      const stream = new Readable({
        read() {
          this.push(text);
          this.push(null);
        },
      });
      await promises.writeFile('/foo', stream);
      expect(vol.readFileSync('/foo').toString()).toEqual(text);
    });
    it('Reject when trying to write on a directory', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': null,
      });
      return expect(promises.writeFile('/foo', 'bar')).rejects.toBeInstanceOf(Error);
    });
  });
  describe('watch(filename[, options])', () => {
    it('Returns an AsyncIterableIterator', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });

      const watcher = promises.watch('/foo');
      expect(typeof watcher[Symbol.asyncIterator]).toBe('function');
      expect(typeof watcher.next).toBe('function');
      expect(typeof watcher.return).toBe('function');
      expect(typeof watcher.throw).toBe('function');

      // Clean up
      if (watcher.return) {
        await watcher.return();
      }
    });

    it('Emits change events when file is modified', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });

      const watcher = promises.watch('/foo');
      const events: Array<{ eventType: string; filename: string | Buffer }> = [];

      // Start watching
      const watchPromise = (async () => {
        const iterator = watcher[Symbol.asyncIterator]();
        const result = await iterator.next();
        if (!result.done) {
          events.push(result.value);
        }
        if (iterator.return) {
          await iterator.return();
        }
      })();

      // Give watcher time to start
      await new Promise(resolve => setTimeout(resolve, 10));

      // Modify the file
      vol.writeFileSync('/foo', 'baz');

      await watchPromise;

      expect(events).toHaveLength(1);
      expect(events[0].eventType).toBe('change');
      expect(events[0].filename).toBe('foo');
    });

    it('rejects the first next() with AbortError when the signal is pre-aborted', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      const abortController = new AbortController();
      abortController.abort();
      const watcher = promises.watch('/foo', { signal: abortController.signal });
      const iterator = watcher[Symbol.asyncIterator]();
      await expect(iterator.next()).rejects.toMatchObject({
        name: 'AbortError',
        code: 'ABORT_ERR',
        message: 'The operation was aborted',
      });
      const after = await iterator.next();
      expect(after.done).toBe(true);
    });

    it('rejects a pending next() with AbortError when the signal aborts', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      const abortController = new AbortController();
      const watcher = promises.watch('/foo', { signal: abortController.signal });
      const iterator = watcher[Symbol.asyncIterator]();
      const pending = iterator.next();
      setTimeout(() => abortController.abort(), 5);
      await expect(pending).rejects.toMatchObject({ name: 'AbortError', code: 'ABORT_ERR' });
      const after = await iterator.next();
      expect(after.done).toBe(true);
    });

    it('abort discards queued events and carries the abort reason as cause', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.mkdirSync('/dir');
      const abortController = new AbortController();
      const watcher = promises.watch('/dir', { signal: abortController.signal });
      vol.writeFileSync('/dir/a.txt', '1');
      const reason = new Error('stop watching');
      abortController.abort(reason);
      const iterator = watcher[Symbol.asyncIterator]();
      let error: any;
      try {
        await iterator.next();
      } catch (err) {
        error = err;
      }
      expect(error.name).toBe('AbortError');
      expect(error.cause).toBe(reason);
      const after = await iterator.next();
      expect(after.done).toBe(true);
    });

    it('a pre-aborted signal never starts the watcher, so a missing path reports AbortError, not ENOENT', async () => {
      const vol = new Volume();
      const { promises } = vol;
      const abortController = new AbortController();
      abortController.abort();
      const watcher = promises.watch('/missing.txt', { signal: abortController.signal });
      const iterator = watcher[Symbol.asyncIterator]();
      await expect(iterator.next()).rejects.toMatchObject({ name: 'AbortError', code: 'ABORT_ERR' });
    });

    it('removes the abort listener when the iterator finishes without abort', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      const abortController = new AbortController();
      const watcher = promises.watch('/foo', { signal: abortController.signal });
      const iterator = watcher[Symbol.asyncIterator]();
      expect(getEventListeners(abortController.signal, 'abort').length).toBe(1);
      await iterator.return!();
      expect(getEventListeners(abortController.signal, 'abort').length).toBe(0);
      abortController.abort();
      const after = await iterator.next();
      expect(after.done).toBe(true);
    });

    it('Handles overflow with ignore strategy: keeps oldest events, drops newest', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.mkdirSync('/dir');
      const emitWarning = jest.spyOn(process, 'emitWarning').mockImplementation(() => {});
      try {
        const watcher = promises.watch('/dir', { maxQueue: 1, overflow: 'ignore' });
        vol.writeFileSync('/dir/a.txt', '1');
        vol.writeFileSync('/dir/b.txt', '1');
        vol.writeFileSync('/dir/c.txt', '1');
        const iterator = watcher[Symbol.asyncIterator]();
        const result1 = await iterator.next();
        expect(result1.done).toBe(false);
        expect(result1.value).toEqual({ eventType: 'rename', filename: 'a.txt' });
        expect(emitWarning).toBeCalledTimes(5);
        expect(emitWarning).toBeCalledWith('fs.watch maxQueue exceeded');
        if (iterator.return) {
          await iterator.return();
        }
      } finally {
        emitWarning.mockRestore();
      }
    });

    it.each(['throw', 'error'] as const)(
      'Handles overflow with %s strategy: clears the queue and throws from next()',
      async overflow => {
        const vol = new Volume();
        const { promises } = vol;
        vol.fromJSON({
          '/foo': 'bar',
        });
        const watcher = promises.watch('/foo', { maxQueue: 1, overflow });
        const iterator = watcher[Symbol.asyncIterator]();
        vol.writeFileSync('/foo', 'change1');
        vol.writeFileSync('/foo', 'change2');
        vol.writeFileSync('/foo', 'change3');
        try {
          await iterator.next();
          fail('Expected overflow error to be thrown');
        } catch (error: any) {
          expect(error.message).toContain('Watch queue overflow');
          expect(error.code).toBe('ERR_FS_WATCH_QUEUE_OVERFLOW');
        }
        expect((await iterator.next()).done).toBe(true);
        if (iterator.return) {
          await iterator.return();
        }
      },
    );

    it('Throws TypeError for an invalid overflow value', () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.fromJSON({
        '/foo': 'bar',
      });
      expect(() => promises.watch('/foo', { overflow: 'drop' as any })).toThrow(TypeError);
    });

    it('Passes the ignore option through to the watcher', async () => {
      const vol = new Volume();
      const { promises } = vol;
      vol.mkdirSync('/dir');
      const watcher = promises.watch('/dir', { ignore: '*.log' });
      vol.writeFileSync('/dir/skip.log', '1');
      vol.writeFileSync('/dir/keep.txt', '1');
      const iterator = watcher[Symbol.asyncIterator]();
      const result = await iterator.next();
      expect(result.value).toEqual({ eventType: 'rename', filename: 'keep.txt' });
      if (iterator.return) {
        await iterator.return();
      }
    });
  });
});
