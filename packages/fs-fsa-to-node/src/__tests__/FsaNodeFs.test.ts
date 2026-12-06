import { memfs } from 'memfs';
import type { NestedDirectoryJSON } from 'memfs';
import { AMODE, FLAG } from '@jsonjoy.com/fs-node-utils';
import { nodeToFsa } from '@jsonjoy.com/fs-node-to-fsa';
import { IDirent, IStats } from '@jsonjoy.com/fs-node-utils/lib/types/misc';
import { FsaNodeFs } from '../FsaNodeFs';
import { of } from 'thingies';
import { onlyOnNode20 } from './util';
import type { FsaNodeSyncAdapter } from '../types';

const tick = (ms: number = 1) => new Promise(r => setTimeout(r, ms));

const until = async (check: () => boolean | Promise<boolean>, pollInterval: number = 1) => {
  do {
    if (await check()) return;
    await tick(pollInterval);
  } while (true);
};

const setup = (json: NestedDirectoryJSON | null = null, mode: 'read' | 'readwrite' = 'readwrite') => {
  const { fs: mfs, vol } = memfs({ mountpoint: json });
  const dir = nodeToFsa(mfs, '/mountpoint', { mode, syncHandleAllowed: true });
  const fs = new FsaNodeFs(dir);
  return { fs, mfs, vol, dir };
};

/** The sync API needs an adapter; this one serves just the calls the sync tests make. */
const setupSync = (json: NestedDirectoryJSON | null = null) => {
  const { fs: mfs, vol } = memfs({ mountpoint: json });
  const dir = nodeToFsa(mfs, '/mountpoint', { mode: 'readwrite', syncHandleAllowed: true });
  const adapter: FsaNodeSyncAdapter = {
    call: (method, payload) => {
      if (method === 'readFile') {
        const [filename, options] = payload as [string, { flag?: string }];
        return mfs.readFileSync('/mountpoint' + filename, options) as any;
      }
      if (method !== 'readdir') throw new Error('Not implemented: ' + method);
      const [filename] = payload as [string];
      const list = mfs.readdirSync('/mountpoint' + (filename === '/' ? '' : filename), {
        withFileTypes: true,
      }) as IDirent[];
      return list.map(entry => ({
        kind: entry.isDirectory() ? 'directory' : 'file',
        name: String(entry.name),
      })) as any;
    },
  };
  const fs = new FsaNodeFs(dir, adapter);
  return { fs, mfs, vol, dir };
};

onlyOnNode20('FsaNodeFs', () => {
  describe('.readFileSync()', () => {
    test('reads into a buffer from the factory and applies the encoding', () => {
      const { fs } = setupSync({ file: 'abc' });
      const target = Buffer.alloc(5);
      const factory = jest.fn(() => target);
      expect(fs.readFileSync('/file', { buffer: factory, encoding: 'utf8' })).toBe('abc');
      expect(factory).toHaveBeenCalledWith(3);
      expect(target).toEqual(Buffer.from([97, 98, 99, 0, 0]));
      expect(fs.readFileSync('/file', null)).toEqual(Buffer.from('abc'));
    });
  });

  describe('.mkdir()', () => {
    test('can create a sub-folder', async () => {
      const { fs, mfs } = setup();
      await new Promise<void>((resolve, reject) =>
        fs.mkdir('/test', err => {
          if (err) return reject(err);
          return resolve();
        }),
      );
      expect(mfs.statSync('/mountpoint/test').isDirectory()).toBe(true);
    });

    test('can create a sub-folder with trailing slash', async () => {
      const { fs, mfs } = setup();
      await new Promise<void>((resolve, reject) =>
        fs.mkdir('/test/', err => {
          if (err) return reject(err);
          return resolve();
        }),
      );
      expect(mfs.statSync('/mountpoint/test').isDirectory()).toBe(true);
    });

    test('throws when creating sub-sub-folder', async () => {
      const { fs } = setup();
      try {
        await new Promise<void>((resolve, reject) =>
          fs.mkdir('/test/subtest', err => {
            if (err) return reject(err);
            return resolve();
          }),
        );
        throw new Error('Expected error');
      } catch (error) {
        expect(error.code).toBe('ENOENT');
      }
    });

    test('can create sub-sub-folder with "recursive" flag', async () => {
      const { fs, mfs } = setup();
      await new Promise<void>((resolve, reject) =>
        fs.mkdir('/test/subtest', { recursive: true }, err => {
          if (err) return reject(err);
          return resolve();
        }),
      );
      expect(mfs.statSync('/mountpoint/test/subtest').isDirectory()).toBe(true);
    });

    test('can create sub-sub-folder with "recursive" flag with Promises API', async () => {
      const { fs, mfs } = setup();
      await fs.promises.mkdir('/test/subtest', { recursive: true });
      expect(mfs.statSync('/mountpoint/test/subtest').isDirectory()).toBe(true);
    });

    test('cannot create a folder over a file', async () => {
      const { fs } = setup({ file: 'test' });
      try {
        await fs.promises.mkdir('/file/folder', { recursive: true });
        throw new Error('Expected error');
      } catch (error) {
        expect(error.code).toBe('ENOTDIR');
      }
    });
  });

  describe('.mkdtemp()', () => {
    test('can create a temporary folder', async () => {
      const { fs, mfs } = setup();
      const dirname = (await fs.promises.mkdtemp('prefix--')) as string;
      expect(dirname.startsWith('prefix--')).toBe(true);
      expect(mfs.statSync('/mountpoint/' + dirname).isDirectory()).toBe(true);
    });
  });

  describe('.rmdir()', () => {
    test('can remove an empty folder', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null });
      await fs.promises.rmdir('/empty-folder');
      expect(vol.toJSON()).toStrictEqual({ '/mountpoint/folder/file': 'test' });
    });

    test('throws when attempts to remove non-empty folder', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null });
      try {
        await fs.promises.rmdir('/folder');
        throw new Error('Expected error');
      } catch (error) {
        expect(error.code).toBe('ENOTEMPTY');
        expect(vol.toJSON()).toStrictEqual({
          '/mountpoint/folder/file': 'test',
          '/mountpoint/empty-folder': null,
        });
      }
    });

    test('can remove non-empty directory recursively', async () => {
      const { fs, vol } = setup({ folder: { subfolder: { file: 'test' } }, 'empty-folder': null });
      await fs.promises.rmdir('/folder', { recursive: true });
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/empty-folder': null,
      });
    });

    test('can remove starting from root folder', async () => {
      const { fs, vol } = setup({ folder: { subfolder: { file: 'test' } }, 'empty-folder': null });
      await fs.promises.rmdir('/', { recursive: true });
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint': null,
      });
    });
  });

  describe('.rm()', () => {
    test('can remove an empty folder', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null });
      await fs.promises.rm('/empty-folder');
      expect(vol.toJSON()).toStrictEqual({ '/mountpoint/folder/file': 'test' });
    });

    test('throws when attempts to remove non-empty folder', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null });
      try {
        await fs.promises.rm('/folder');
        throw new Error('Expected error');
      } catch (error) {
        expect(error.code).toBe('ENOTEMPTY');
        expect(vol.toJSON()).toStrictEqual({
          '/mountpoint/folder/file': 'test',
          '/mountpoint/empty-folder': null,
        });
      }
    });

    test('can remove non-empty directory recursively', async () => {
      const { fs, vol } = setup({ folder: { subfolder: { file: 'test' } }, 'empty-folder': null });
      await fs.promises.rm('/folder', { recursive: true });
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/empty-folder': null,
      });
    });

    test('throws if path does not exist', async () => {
      const { fs, vol } = setup({ folder: { subfolder: { file: 'test' } }, 'empty-folder': null });
      try {
        await fs.promises.rm('/lala/lulu', { recursive: true });
        throw new Error('Expected error');
      } catch (error) {
        expect(error.code).toBe('ENOENT');
        expect(vol.toJSON()).toStrictEqual({
          '/mountpoint/folder/subfolder/file': 'test',
          '/mountpoint/empty-folder': null,
        });
      }
    });

    test('does not throw, if path does not exist, but "force" flag set', async () => {
      const { fs, vol } = setup({ folder: { subfolder: { file: 'test' } }, 'empty-folder': null });
      await fs.promises.rm('/lala/lulu', { recursive: true, force: true });
    });

    test('can remove a file', async () => {
      const { fs, vol } = setup({ folder: { subfolder: { file: 'test' } }, 'empty-folder': null });
      await fs.promises.rm('/folder/subfolder/file');
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/folder/subfolder': null,
        '/mountpoint/empty-folder': null,
      });
    });

    test('can remove starting from root folder', async () => {
      const { fs, vol } = setup({ folder: { subfolder: { file: 'test' } }, 'empty-folder': null });
      await fs.promises.rm('/', { recursive: true });
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint': null,
      });
    });
  });

  describe('.unlink()', () => {
    test('can remove a file', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null });
      const res = await fs.promises.unlink('/folder/file');
      expect(res).toBe(undefined);
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/folder': null,
        '/mountpoint/empty-folder': null,
      });
    });

    test('cannot delete a folder', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null });
      try {
        await fs.promises.unlink('/folder');
        throw new Error('Expected error');
      } catch (error) {
        expect(error.code).toBe('EISDIR');
        expect(vol.toJSON()).toStrictEqual({
          '/mountpoint/folder/file': 'test',
          '/mountpoint/empty-folder': null,
        });
      }
    });

    test('throws when deleting non-existing file', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null });
      try {
        await fs.promises.unlink('/folder/not-a-file');
        throw new Error('Expected error');
      } catch (error) {
        expect(error.code).toBe('ENOENT');
        expect(vol.toJSON()).toStrictEqual({
          '/mountpoint/folder/file': 'test',
          '/mountpoint/empty-folder': null,
        });
      }
    });
  });

  describe('.readFile()', () => {
    test('can read file contents', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null });
      const data = await fs.promises.readFile('/folder/file');
      expect(data.toString()).toBe('test');
    });

    test('can read file by file handle', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null });
      const handle = await fs.promises.open('/folder/file');
      expect(typeof handle).toBe('object');
      const data = await fs.promises.readFile(handle);
      expect(data.toString()).toBe('test');
    });

    test('can read file by file descriptor', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null });
      const fd = await new Promise<number>(resolve => {
        fs.open('/folder/file', 'r', (err, fd) => resolve(fd!));
      });
      expect(typeof fd).toBe('number');
      const data = await new Promise<string>(resolve => {
        fs.readFile(fd, { encoding: 'utf8' }, (err, data) => resolve(data as string));
      });
      expect(data).toBe('test');
    });

    test('leaves a caller-owned file descriptor open after reading and writing', async () => {
      const { fs } = setup({ file: 'contents' });
      const handle = await fs.promises.open('/file', 'r+');
      await new Promise<void>((resolve, reject) =>
        fs.readFile(handle.fd, (error, data) => {
          if (error) return reject(error);
          expect(data?.toString()).toBe('contents');
          resolve();
        }),
      );
      await new Promise<void>((resolve, reject) =>
        fs.writeFile(handle.fd, 'replacement', error => (error ? reject(error) : resolve())),
      );
      await handle.close();
      expect((await fs.promises.readFile('/file')).toString()).toBe('replacement');
    });

    test('cannot read from closed file descriptor', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null });
      const fd = await new Promise<number>(resolve => {
        fs.open('/folder/file', 'r', (err, fd) => resolve(fd!));
      });
      expect(typeof fd).toBe('number');
      await new Promise<void>(resolve => {
        fs.close(fd, () => resolve());
      });
      try {
        await new Promise<string>((resolve, reject) => {
          fs.readFile(fd, { encoding: 'utf8' }, (err, data) => reject(err));
        });
        throw new Error('Expected error');
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect(error.code).toBe('EBADF');
      }
    });
  });

  describe('.openAsBlob()', () => {
    test('can read file contents', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null });
      const blob = await fs.openAsBlob('/folder/file');
      expect(await blob.text()).toBe('test');
    });

    test('can read file contents', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null });
      const blob = await fs.openAsBlob('/folder/file');
      expect(await blob.text()).toBe('test');
    });

    test('throws TypeError with ERR_INVALID_ARG_VALUE for non-existing files', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null });
      try {
        await fs.openAsBlob('/nonexistent');
        throw new Error('Expected error');
      } catch (error) {
        expect(error).toBeInstanceOf(TypeError);
        expect(error.code).toBe('ERR_INVALID_ARG_VALUE');
        expect(error.message).toContain('Unable to open file as blob');
      }
    });
  });

  describe('.truncate()', () => {
    test('can truncate a file', async () => {
      const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null });
      const res = await new Promise<unknown>((resolve, reject) => {
        fs.truncate('/folder/file', 2, (err, res) => (err ? reject(err) : resolve(res)));
      });
      expect(res).toBe(undefined);
      expect(mfs.readFileSync('/mountpoint/folder/file', 'utf8')).toBe('te');
    });
  });

  describe('.ftruncate()', () => {
    test('can truncate a file', async () => {
      const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null });
      const handle = await fs.promises.open('/folder/file');
      const res = await new Promise<unknown>((resolve, reject) => {
        fs.ftruncate(handle.fd, 3, (err, res) => (err ? reject(err) : resolve(res)));
      });
      expect(res).toBe(undefined);
      expect(mfs.readFileSync('/mountpoint/folder/file', 'utf8')).toBe('tes');
    });
  });

  describe('.readdir()', () => {
    test('can read directory contents as strings', async () => {
      const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const res = (await fs.promises.readdir('/')) as string[];
      expect(res.length).toBe(3);
      expect(res.includes('folder')).toBe(true);
      expect(res.includes('empty-folder')).toBe(true);
      expect(res.includes('f.html')).toBe(true);
    });

    test('can read directory contents with "withFileTypes" flag set', async () => {
      const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const list = (await fs.promises.readdir('/', { withFileTypes: true })) as IDirent[];
      expect(list.length).toBe(3);
      const names = list.map(item => item.name);
      expect(names.includes('folder')).toBe(true);
      expect(names.includes('empty-folder')).toBe(true);
      expect(names.includes('f.html')).toBe(true);
      expect(list.find(item => item.name === 'folder')?.isDirectory()).toBe(true);
      expect(list.find(item => item.name === 'empty-folder')?.isDirectory()).toBe(true);
      expect(list.find(item => item.name === 'f.html')?.isFile()).toBe(true);
      expect(list.find(item => item.name === 'f.html')?.isDirectory()).toBe(false);
    });

    test('can read the whole subtree with "recursive" flag set', async () => {
      const { fs } = setup({ folder: { sub: { deep: 'test' }, file: 'test' }, 'f.html': 'test' });
      const res = (await fs.promises.readdir('/', { recursive: true })) as string[];
      expect([...res].sort()).toEqual(['f.html', 'folder', 'folder/file', 'folder/sub', 'folder/sub/deep']);
      for (let i = 0; i < res.length; i++) {
        const slash = res[i].lastIndexOf('/');
        if (slash > 0) expect(res.indexOf(res[i].slice(0, slash))).toBeLessThan(i);
      }
    });

    test('"recursive" paths are relative to the directory read', async () => {
      const { fs } = setup({ folder: { sub: { deep: 'test' } } });
      const res = (await fs.promises.readdir('/folder', { recursive: true })) as string[];
      expect(res).toEqual(['sub', 'sub/deep']);
    });

    test('"recursive" with "withFileTypes" reports each entry against its own parent', async () => {
      const { fs } = setup({ folder: { sub: { deep: 'test' } }, 'f.html': 'test' });
      const list = (await fs.promises.readdir('/', { recursive: true, withFileTypes: true })) as IDirent[];
      expect(list.map(item => item.parentPath + '|' + item.name).sort()).toEqual([
        '/folder/sub|deep',
        '/folder|sub',
        '/|f.html',
        '/|folder',
      ]);
      expect(list.find(item => item.name === 'deep')?.isFile()).toBe(true);
    });

    test('without "recursive" only the top level is listed', async () => {
      const { fs } = setup({ folder: { sub: { deep: 'test' } } });
      expect((await fs.promises.readdir('/')) as string[]).toEqual(['folder']);
    });

    test('applies the requested encoding to the names', async () => {
      const { fs } = setup({ folder: { sub: 'test' } });
      const res = (await fs.promises.readdir('/', { recursive: true, encoding: 'buffer' })) as unknown as Buffer[];
      expect(res.every(name => Buffer.isBuffer(name))).toBe(true);
      expect(res.map(name => name.toString()).sort()).toEqual(['folder', 'folder/sub']);
      const hex = (await fs.promises.readdir('/', { encoding: 'hex' })) as string[];
      expect(hex).toEqual([Buffer.from('folder').toString('hex')]);
    });
  });

  describe('.readdirSync()', () => {
    test('can read the whole subtree with "recursive" flag set', () => {
      const { fs } = setupSync({ folder: { sub: { deep: 'test' }, file: 'test' }, 'f.html': 'test' });
      const res = fs.readdirSync('/', { recursive: true }) as string[];
      expect([...res].sort()).toEqual(['f.html', 'folder', 'folder/file', 'folder/sub', 'folder/sub/deep']);
    });

    test('"recursive" with "withFileTypes" reports each entry against its own parent', () => {
      const { fs } = setupSync({ folder: { sub: { deep: 'test' } }, 'f.html': 'test' });
      const list = fs.readdirSync('/', { recursive: true, withFileTypes: true }) as IDirent[];
      expect(list.map(item => item.parentPath + '|' + item.name).sort()).toEqual([
        '/folder/sub|deep',
        '/folder|sub',
        '/|f.html',
        '/|folder',
      ]);
    });

    test('without "recursive" only the top level is listed', () => {
      const { fs } = setupSync({ folder: { sub: { deep: 'test' } } });
      expect(fs.readdirSync('/') as string[]).toEqual(['folder']);
    });
  });

  describe('.appendFile()', () => {
    test('can create a file', async () => {
      const { fs, mfs } = setup({});
      await fs.promises.appendFile('/test.txt', 'a');
      expect(mfs.readFileSync('/mountpoint/test.txt', 'utf8')).toBe('a');
    });

    test('can append to a file', async () => {
      const { fs, mfs } = setup({});
      await fs.promises.appendFile('/test.txt', 'a');
      await fs.promises.appendFile('/test.txt', 'b');
      expect(mfs.readFileSync('/mountpoint/test.txt', 'utf8')).toBe('ab');
    });

    test('can append to a file - 2', async () => {
      const { fs, mfs } = setup({ file: '123' });
      await fs.promises.appendFile('file', 'x');
      expect(mfs.readFileSync('/mountpoint/file', 'utf8')).toBe('123x');
    });

    test('can append to a file - 2', async () => {
      const { fs, mfs } = setup({ file: '123' });
      await fs.promises.writeFile('cool.txt', 'worlds');
      await fs.promises.appendFile('cool.txt', '!');
      expect(mfs.readFileSync('/mountpoint/cool.txt', 'utf8')).toBe('worlds!');
    });
  });

  describe('.write()', () => {
    test('can write to a file', async () => {
      const { fs, mfs } = setup({});
      const fd = await new Promise<number>((resolve, reject) =>
        fs.open('/test.txt', 'w', (err, fd) => {
          if (err) reject(err);
          else resolve(fd!);
        }),
      );
      const [bytesWritten, data] = await new Promise<[number, any]>((resolve, reject) => {
        fs.write(fd, 'a', (err, bytesWritten, data) => {
          if (err) reject(err);
          else resolve([bytesWritten, data]);
        });
      });
      expect(bytesWritten).toBe(1);
      expect(data).toBe('a');
      expect(mfs.readFileSync('/mountpoint/test.txt', 'utf8')).toBe('a');
    });

    test('can write to a file twice sequentially', async () => {
      const { fs, mfs } = setup({});
      const fd = await new Promise<number>((resolve, reject) =>
        fs.open('/test.txt', 'w', (err, fd) => {
          if (err) reject(err);
          else resolve(fd!);
        }),
      );
      const res1 = await new Promise<[number, any]>((resolve, reject) => {
        fs.write(fd, 'a', (err, bytesWritten, data) => {
          if (err) reject(err);
          else resolve([bytesWritten, data]);
        });
      });
      expect(res1[0]).toBe(1);
      expect(res1[1]).toBe('a');
      const res2 = await new Promise<[number, any]>((resolve, reject) => {
        fs.write(fd, 'bc', (err, bytesWritten, data) => {
          if (err) reject(err);
          else resolve([bytesWritten, data]);
        });
      });
      expect(res2[0]).toBe(2);
      expect(res2[1]).toBe('bc');
      expect(mfs.readFileSync('/mountpoint/test.txt', 'utf8')).toBe('abc');
    });

    test('throws EISDIR when writing to a directory', async () => {
      const { fs } = setup({ dir: null });
      try {
        await fs.promises.writeFile('/dir', 'hello');
        throw new Error('should not be here');
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect(error.code).toBe('EISDIR');
      }
    });
  });

  describe('.writev()', () => {
    test('can write to a file two buffers', async () => {
      const { fs, mfs } = setup({});
      const fd = await new Promise<number>((resolve, reject) =>
        fs.open('/test.txt', 'w', (err, fd) => {
          if (err) reject(err);
          else resolve(fd!);
        }),
      );
      const [bytesWritten, data] = await new Promise<[number, any]>((resolve, reject) => {
        const buffers = [Buffer.from('a'), Buffer.from('b')];
        fs.writev(fd, buffers, (err, bytesWritten, data) => {
          if (err) reject(err);
          else resolve([bytesWritten!, data]);
        });
      });
      expect(bytesWritten).toBe(2);
      expect(mfs.readFileSync('/mountpoint/test.txt', 'utf8')).toBe('ab');
    });
  });

  describe('.exists()', () => {
    test('can works for folders and files', async () => {
      const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const exists = async (path: string): Promise<boolean> => {
        return new Promise(resolve => {
          fs.exists(path, exists => resolve(exists));
        });
      };
      expect(await exists('/folder')).toBe(true);
      expect(await exists('/folder/file')).toBe(true);
      expect(await exists('/folder/not-a-file')).toBe(false);
      expect(await exists('/f.html')).toBe(true);
      expect(await exists('/empty-folder')).toBe(true);
      expect(await exists('/')).toBe(true);
      expect(await exists('/asdf')).toBe(false);
      expect(await exists('asdf')).toBe(false);
    });
  });

  describe('.access()', () => {
    describe('files', () => {
      test('succeeds on file existence check', async () => {
        const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
        await fs.promises.access('/folder/file', AMODE.F_OK);
      });

      test('succeeds on file "read" check', async () => {
        const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
        await fs.promises.access('/folder/file', AMODE.R_OK);
      });

      test('succeeds on file "write" check, on writable file system', async () => {
        const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
        await fs.promises.access('/folder/file', AMODE.W_OK);
      });

      test('fails on file "write" check, on read-only file system', async () => {
        const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' }, 'read');
        try {
          await fs.promises.access('/folder/file', AMODE.W_OK);
          throw new Error('should not be here');
        } catch (error: any) {
          expect(error.code).toBe('EACCES');
        }
      });

      test('fails on file "execute" check', async () => {
        const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
        try {
          await fs.promises.access('/folder/file', AMODE.X_OK);
          throw new Error('should not be here');
        } catch (error: any) {
          expect(error.code).toBe('EACCES');
        }
      });
    });

    describe('directories', () => {
      test('succeeds on folder existence check', async () => {
        const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
        await fs.promises.access('/folder', AMODE.F_OK);
      });

      test('succeeds on folder "read" check', async () => {
        const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
        await fs.promises.access('/folder', AMODE.R_OK);
      });

      test('succeeds on folder "write" check, on writable file system', async () => {
        const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
        await fs.promises.access('/folder', AMODE.W_OK);
      });

      test('fails on folder "write" check, on read-only file system', async () => {
        const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' }, 'read');
        try {
          await fs.promises.access('/folder', AMODE.W_OK);
          throw new Error('should not be here');
        } catch (error: any) {
          expect(error.code).toBe('EACCES');
        }
      });

      test('fails on folder "execute" check', async () => {
        const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
        try {
          await fs.promises.access('/folder', AMODE.X_OK);
          throw new Error('should not be here');
        } catch (error: any) {
          expect(error.code).toBe('EACCES');
        }
      });
    });
  });

  describe('.rename()', () => {
    test('can rename a file', async () => {
      const { fs, mfs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      await fs.promises.rename('/folder/file', '/folder/file2');
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/folder/file2': 'test',
        '/mountpoint/empty-folder': null,
        '/mountpoint/f.html': 'test',
      });
    });
  });

  describe('.stat()', () => {
    test('can stat a file', async () => {
      const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const stats = await fs.promises.stat('/folder/file');
      expect(stats.isFile()).toBe(true);
    });

    test('throws "ENOENT" when path is not found', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const [, error] = await of(fs.promises.stat('/folder/repo/.git'));
      expect((<any>error).code).toBe('ENOENT');
    });

    test('throws "ENOTDIR" when sub-folder is a file', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const [, error] = await of(fs.promises.stat('/folder/file/repo/.git'));
      expect((<any>error).code).toBe('ENOTDIR');
    });

    test('can retrieve file size', async () => {
      const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const stats = await fs.promises.stat('/folder/file');
      expect(stats.size).toBe(4);
    });

    test('can stat a folder', async () => {
      const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const stats = await fs.promises.stat('/folder');
      expect(stats.isFile()).toBe(false);
      expect(stats.isDirectory()).toBe(true);
    });

    test('can stat root directory', async () => {
      const { fs } = setup({ folder: { file: 'test' } });
      const stats = await fs.promises.stat('/');
      expect(stats.isFile()).toBe(false);
      expect(stats.isDirectory()).toBe(true);
    });

    test('throws on non-existing path', async () => {
      const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      try {
        const stats = await fs.promises.stat('/folder/abc');
        throw new Error('should not be here');
      } catch (error) {
        expect(error.code).toBe('ENOENT');
      }
    });
  });

  describe('.lstat()', () => {
    test('can stat a file', async () => {
      const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const stats = await fs.promises.lstat('/folder/file');
      expect(stats.isFile()).toBe(true);
    });

    test('can retrieve file size', async () => {
      const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const stats = await fs.promises.lstat('/folder/file');
      expect(stats.size).toBe(4);
    });

    test('can stat a folder', async () => {
      const { fs, mfs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const stats = await fs.promises.lstat('/folder');
      expect(stats.isFile()).toBe(false);
      expect(stats.isDirectory()).toBe(true);
    });

    test('throws on non-existing path', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      try {
        await fs.promises.lstat('/folder/abc');
        throw new Error('should not be here');
      } catch (error) {
        expect(error.code).toBe('ENOENT');
      }
    });
  });

  describe('.fstat()', () => {
    test('can stat a file', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const handle = await fs.promises.open('/folder/file', 'r');
      const stats = await new Promise<IStats>((resolve, reject) => {
        fs.fstat(handle.fd, (error, stats) => {
          if (error) reject(error);
          else resolve(stats!);
        });
      });
      expect(stats.isFile()).toBe(true);
    });
  });

  describe('.realpath()', () => {
    test('returns file path', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const path = await fs.promises.realpath('folder/file');
      expect(path).toBe('/folder/file');
    });
  });

  describe('.realpathSync()', () => {
    test('returns file path', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const path = fs.realpathSync('folder/file');
      expect(path).toBe('/folder/file');
    });
  });

  describe('.copyFile()', () => {
    test('can copy a file', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      await fs.promises.copyFile('/folder/file', '/folder/file2');
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/folder/file': 'test',
        '/mountpoint/folder/file2': 'test',
        '/mountpoint/empty-folder': null,
        '/mountpoint/f.html': 'test',
      });
    });
  });

  describe('.writeFile()', () => {
    test('can create a new file', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const res = await new Promise<void>((resolve, reject) => {
        fs.writeFile('/folder/foo', 'bar', error => {
          if (error) reject(error);
          else resolve();
        });
      });
      expect(res).toBe(undefined);
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/folder/file': 'test',
        '/mountpoint/folder/foo': 'bar',
        '/mountpoint/empty-folder': null,
        '/mountpoint/f.html': 'test',
      });
    });

    test('throws "EEXIST", if file already exists and O_EXCL flag set', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const [, err] = await of(fs.promises.writeFile('/folder/file', 'bar', { flag: 'wx' }));
      expect(err).toBeInstanceOf(Error);
      expect((<any>err).code).toBe('EEXIST');
    });

    test('throws "ENOENT", if file does not exist and O_CREAT flag not set', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const [, err] = await of(fs.promises.writeFile('/folder/file2', 'bar', { flag: FLAG.O_RDWR }));
      expect(err).toBeInstanceOf(Error);
      expect((<any>err).code).toBe('ENOENT');
    });
  });

  describe('.read()', () => {
    test('can read from a file at offset into Buffer', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const handle = await fs.promises.open('/folder/file', 'r');
      const [buffer, length] = await new Promise<[Buffer, number]>((resolve, reject) => {
        const buffer = Buffer.alloc(4);
        fs.read(handle.fd, buffer, 0, 2, 1, (error, bytesRead, buffer) => {
          if (error) reject(error);
          else resolve([buffer as Buffer, bytesRead!]);
        });
      });
      expect(length).toBe(2);
      expect(buffer.slice(0, 2).toString()).toBe('es');
    });

    test('can read from a file at offset into Uint8Array', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const handle = await fs.promises.open('/folder/file', 'r');
      const [buffer, length] = await new Promise<[Buffer, number]>((resolve, reject) => {
        const buffer = new Uint8Array(4);
        fs.read(handle.fd, buffer, 0, 2, 1, (error, bytesRead, buffer) => {
          if (error) reject(error);
          else resolve([buffer as Buffer, bytesRead!]);
        });
      });
      expect(length).toBe(2);
      expect(buffer[0]).toBe(101);
      expect(buffer[1]).toBe(115);
    });
  });

  describe('.createWriteStream()', () => {
    test('can use stream to write to a new file', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const stream = fs.createWriteStream('/folder/file2');
      stream.write(Buffer.from('A'));
      stream.write(Buffer.from('BC'));
      stream.write(Buffer.from('DEF'));
      stream.end();
      await new Promise(resolve => stream.once('close', resolve));
      expect(stream.bytesWritten).toBe(6);
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/folder/file': 'test',
        '/mountpoint/folder/file2': 'ABCDEF',
        '/mountpoint/empty-folder': null,
        '/mountpoint/f.html': 'test',
      });
    });

    test('can use stream to write to a new file using strings', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const stream = fs.createWriteStream('/folder/file2');
      stream.write('A');
      stream.write('BC');
      stream.write('DEF');
      stream.end();
      await new Promise(resolve => stream.once('close', resolve));
      expect(stream.bytesWritten).toBe(6);
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/folder/file': 'test',
        '/mountpoint/folder/file2': 'ABCDEF',
        '/mountpoint/empty-folder': null,
        '/mountpoint/f.html': 'test',
      });
    });

    test('can use stream to overwrite existing file', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const stream = fs.createWriteStream('/folder/file');
      stream.write(Buffer.from('A'));
      stream.write(Buffer.from('BC'));
      stream.end();
      await new Promise(resolve => stream.once('close', resolve));
      expect(stream.bytesWritten).toBe(3);
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/folder/file': 'ABC',
        '/mountpoint/empty-folder': null,
        '/mountpoint/f.html': 'test',
      });
    });

    test('can write by file descriptor', async () => {
      const { fs, mfs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const handle = await fs.promises.open('/folder/file', 'a');
      const stream = fs.createWriteStream('', { fd: handle.fd, start: 1, flags: 'a' });
      stream.write(Buffer.from('BC'));
      stream.end();
      await new Promise(resolve => stream.once('close', resolve));
      expect(stream.bytesWritten).toBe(2);
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/folder/file': 'tBCt',
        '/mountpoint/empty-folder': null,
        '/mountpoint/f.html': 'test',
      });
    });

    test('closes file once stream ends', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const handle = await fs.promises.open('/folder/file', 'a');
      const stream = fs.createWriteStream('', { fd: handle.fd, start: 1, flags: 'a' });
      stream.write(Buffer.from('BC'));
      const stat = async () =>
        await new Promise((resolve, reject) =>
          fs.fstat(handle.fd, (err, stats) => {
            if (err) reject(err);
            else resolve(stats);
          }),
        );
      await stat();
      stream.end();
      await until(async () => {
        const [, error] = await of(stat());
        return !!error;
      });
      const [, error] = await of(stat());
      expect((error as any).code).toBe('EBADF');
    });

    test('does not close file if "autoClose" is false', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const handle = await fs.promises.open('/folder/file', 'a');
      const stream = fs.createWriteStream('', { fd: handle.fd, start: 1, flags: 'a', autoClose: false });
      stream.write(Buffer.from('BC'));
      const stat = async () =>
        await new Promise((resolve, reject) =>
          fs.fstat(handle.fd, (err, stats) => {
            if (err) reject(err);
            else resolve(stats);
          }),
        );
      await stat();
      stream.end();
      await tick(200);
      await stat();
    });

    test('can use stream to add to existing file', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const stream = fs.createWriteStream('/folder/file', { flags: 'a' });
      stream.write(Buffer.from('A'));
      stream.write(Buffer.from('BC'));
      stream.end();
      await new Promise(resolve => stream.once('close', resolve));
      expect(stream.bytesWritten).toBe(3);
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/folder/file': 'ABCt',
        '/mountpoint/empty-folder': null,
        '/mountpoint/f.html': 'test',
      });
    });

    test('can use stream to add to existing file at specified offset', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const stream = fs.createWriteStream('/folder/file', { flags: 'a', start: 1 });
      stream.write(Buffer.from('A'));
      stream.write(Buffer.from('B'));
      stream.end();
      await new Promise(resolve => stream.once('close', resolve));
      expect(stream.bytesWritten).toBe(2);
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/folder/file': 'tABt',
        '/mountpoint/empty-folder': null,
        '/mountpoint/f.html': 'test',
      });
    });

    test('throws if "start" option is not a number', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      try {
        fs.createWriteStream('/folder/file', { flags: 'a', start: '1' as any });
        throw new Error('should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(TypeError);
        expect(error.message).toBe('"start" option must be a Number');
      }
    });

    test('throws if "start" option is negative', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      try {
        fs.createWriteStream('/folder/file', { flags: 'a', start: -1 });
        throw new Error('should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(TypeError);
        expect(error.message).toBe('"start" must be >= zero');
      }
    });

    test('emits "error" and destroys the stream when the path is a directory', async () => {
      const { fs } = setup({ folder: { file: 'test' } });
      const stream = fs.createWriteStream('/folder');
      const error = await new Promise<any>(resolve => stream.once('error', resolve));
      expect(error.code).toBe('EISDIR');
      expect(stream.destroyed).toBe(true);
    });

    test('a failed open does not leak an unhandled rejection', async () => {
      const { fs } = setup({ folder: { file: 'test' } });
      const unhandled: unknown[] = [];
      const onUnhandled = (error: unknown) => unhandled.push(error);
      process.on('unhandledRejection', onUnhandled);
      try {
        const stream = fs.createWriteStream('/folder');
        stream.on('error', () => {});
        await new Promise(resolve => stream.once('close', resolve));
        await tick(10);
        expect(unhandled).toStrictEqual([]);
      } finally {
        process.off('unhandledRejection', onUnhandled);
      }
    });

    test('a failed open surfaces through the write callback', async () => {
      const { fs } = setup({ folder: { file: 'test' } });
      const stream = fs.createWriteStream('/folder');
      stream.on('error', () => {});
      const error = await new Promise<any>(resolve => stream.write(Buffer.from('A'), resolve));
      expect(error.code).toBe('EISDIR');
    });

    test('a failed open is reported once, even if the stream is closed afterwards', async () => {
      const { fs } = setup({ folder: { file: 'test' } });
      const stream = fs.createWriteStream('/folder');
      let errors = 0;
      let closes = 0;
      stream.on('error', () => errors++);
      stream.on('close', () => closes++);
      await new Promise(resolve => stream.once('close', resolve));
      await new Promise<void>(resolve => stream.close(() => resolve()));
      await tick(10);
      expect(errors).toBe(1);
      expect(closes).toBe(1);
    });

    test('autoClose closes the file descriptor even when "emitClose" is false', async () => {
      const { fs } = setup({ folder: { file: 'test' } });
      const handle = await fs.promises.open('/folder/file', 'a');
      const stream = fs.createWriteStream('', { fd: handle.fd, start: 1, flags: 'a', emitClose: false });
      stream.write(Buffer.from('BC'));
      const stat = async () =>
        await new Promise((resolve, reject) =>
          fs.fstat(handle.fd, (err, stats) => {
            if (err) reject(err);
            else resolve(stats);
          }),
        );
      await stat();
      stream.end();
      await until(async () => {
        const [, error] = await of(stat());
        return !!error;
      });
      const [, error] = await of(stat());
      expect((error as any).code).toBe('EBADF');
    });

    test('autoClose closes the file descriptor exactly once', async () => {
      const { fs } = setup({ folder: { file: 'test' } });
      const handle = await fs.promises.open('/folder/file', 'a');
      const closed: number[] = [];
      const close = fs.close;
      (fs as any).close = (fd: number, cb: any) => {
        closed.push(fd);
        return close(fd, cb);
      };
      const stream = fs.createWriteStream('', { fd: handle.fd, start: 1, flags: 'a' });
      stream.write(Buffer.from('BC'));
      stream.end();
      await new Promise(resolve => stream.once('close', resolve));
      await tick(20);
      expect(closed).toStrictEqual([handle.fd]);
    });

    test('close() after a destroy() reports the close failure, and only once it has happened', async () => {
      const { fs, mfs } = setup({ dir: { keep: 'x' } });
      const stream = fs.createWriteStream('/dir/file.txt');
      const order: string[] = [];
      stream.on('error', (error: any) => order.push('error(' + error.code + ')'));
      await new Promise(resolve => stream.once('open', resolve));
      stream.write('important');
      await tick(10);
      mfs.rmSync('/mountpoint/dir', { recursive: true, force: true });
      stream.destroy();
      await new Promise<void>(resolve =>
        stream.close((error: any) => {
          order.push('cb(' + (error ? error.code : 'no error') + ')');
          resolve();
        }),
      );
      expect(order).toStrictEqual(['error(ENOENT)', 'cb(ENOENT)']);
    });

    test('a genuine close() failure is still reported after a plain destroy()', async () => {
      const { fs, mfs } = setup({ dir: { keep: 'x' } });
      const stream = fs.createWriteStream('/dir/file.txt');
      const errors: string[] = [];
      stream.on('error', (error: any) => errors.push(error.code));
      await new Promise(resolve => stream.once('open', resolve));
      stream.write('important');
      await tick(10);
      mfs.rmSync('/mountpoint/dir', { recursive: true, force: true });
      stream.destroy();
      stream.close(() => {});
      await tick(20);
      expect(errors).toStrictEqual(['ENOENT']);
    });

    test('an unhandled failed open is not masked by the autoClose listener', async () => {
      const { fs } = setup({ folder: { file: 'test' } });
      const stream = fs.createWriteStream('/folder');
      expect(stream.listenerCount('error')).toBe(0);
      stream.on('error', () => {});
      await tick(10);
    });
  });

  describe('.createReadStream()', () => {
    test('can pipe fs.ReadStream to fs.WriteStream', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const readStream = fs.createReadStream('/folder/file');
      const writeStream = fs.createWriteStream('/folder/file2');
      readStream.pipe(writeStream);
      await new Promise(resolve => writeStream.once('close', resolve));
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/folder/file': 'test',
        '/mountpoint/folder/file2': 'test',
        '/mountpoint/empty-folder': null,
        '/mountpoint/f.html': 'test',
      });
    });

    test('emits "open" event', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const readStream = fs.createReadStream('/folder/file');
      const fd = await new Promise(resolve => readStream.once('open', resolve));
      expect(typeof fd).toBe('number');
    });

    test('emits "ready" event', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const readStream = fs.createReadStream('/folder/file');
      await new Promise(resolve => readStream.once('ready', resolve));
    });

    test('emits "close" event', async () => {
      const { fs } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const readStream = fs.createReadStream('/folder/file', { emitClose: true });
      const writeStream = fs.createWriteStream('/folder/file2');
      readStream.pipe(writeStream);
      await new Promise(resolve => readStream.once('close', resolve));
    });

    test('can write to already open file', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const handle = await fs.promises.open('/folder/file');
      const readStream = fs.createReadStream('xyz', { fd: handle.fd });
      const writeStream = fs.createWriteStream('/folder/file2');
      readStream.pipe(writeStream);
      await new Promise(resolve => writeStream.once('close', resolve));
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/folder/file': 'test',
        '/mountpoint/folder/file2': 'test',
        '/mountpoint/empty-folder': null,
        '/mountpoint/f.html': 'test',
      });
    });

    test('can read a specified slice of a file', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const readStream = fs.createReadStream('/folder/file', { start: 1, end: 2 });
      const writeStream = fs.createWriteStream('/folder/file2');
      readStream.pipe(writeStream);
      await new Promise(resolve => writeStream.once('close', resolve));
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/folder/file': 'test',
        '/mountpoint/folder/file2': 'es',
        '/mountpoint/empty-folder': null,
        '/mountpoint/f.html': 'test',
      });
    });

    test('can read with start position beyond file size', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const readStream = fs.createReadStream('/folder/file', { start: 100 });
      const writeStream = fs.createWriteStream('/folder/file2');
      readStream.pipe(writeStream);
      await new Promise(resolve => writeStream.once('close', resolve));
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/folder/file': 'test',
        '/mountpoint/folder/file2': '',
        '/mountpoint/empty-folder': null,
        '/mountpoint/f.html': 'test',
      });
    });

    test('emits "error" and destroys the stream when the file is missing', async () => {
      const { fs } = setup({ folder: { file: 'test' } });
      const stream = fs.createReadStream('/nope.txt');
      const error = await new Promise<any>(resolve => stream.once('error', resolve));
      expect(error.code).toBe('ENOENT');
      expect(stream.destroyed).toBe(true);
    });

    test('a failed open does not leak an unhandled rejection', async () => {
      const { fs } = setup({ folder: { file: 'test' } });
      const unhandled: unknown[] = [];
      const onUnhandled = (error: unknown) => unhandled.push(error);
      process.on('unhandledRejection', onUnhandled);
      try {
        fs.createReadStream('/nope.txt').on('error', () => {});
        await tick(10);
        expect(unhandled).toStrictEqual([]);
      } finally {
        process.off('unhandledRejection', onUnhandled);
      }
    });

    test('can read with start position at file size', async () => {
      const { fs, vol } = setup({ folder: { file: 'test' }, 'empty-folder': null, 'f.html': 'test' });
      const readStream = fs.createReadStream('/folder/file', { start: 4 });
      const writeStream = fs.createWriteStream('/folder/file3');
      readStream.pipe(writeStream);
      await new Promise(resolve => writeStream.once('close', resolve));
      expect(vol.toJSON()).toStrictEqual({
        '/mountpoint/folder/file': 'test',
        '/mountpoint/folder/file3': '',
        '/mountpoint/empty-folder': null,
        '/mountpoint/f.html': 'test',
      });
    });
  });

  describe('options.FileSystemObserver', () => {
    test('prefers the injected FileSystemObserver constructor', () => {
      const { dir } = setup();
      const Injected = class {} as any;
      const fs = new FsaNodeFs(dir, undefined, { FileSystemObserver: Injected });
      expect((fs as any).getFileSystemObserver()).toBe(Injected);
    });

    test('falls back to the global FileSystemObserver', () => {
      const { dir } = setup();
      const Global = class {} as any;
      (globalThis as any).FileSystemObserver = Global;
      try {
        const fs = new FsaNodeFs(dir);
        expect((fs as any).getFileSystemObserver()).toBe(Global);
      } finally {
        delete (globalThis as any).FileSystemObserver;
      }
    });

    test('resolves to undefined when no observer is available', () => {
      const { dir } = setup();
      const fs = new FsaNodeFs(dir);
      expect((fs as any).getFileSystemObserver()).toBe(undefined);
    });
  });
});
