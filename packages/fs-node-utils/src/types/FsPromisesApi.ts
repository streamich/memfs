import type { constants } from '../constants';
import * as misc from './misc';
import * as opts from './options';

export interface FsPromisesApi {
  constants: typeof constants;
  FileHandle: new (...args: unknown[]) => misc.IFileHandle;
  access: (path: misc.PathLike, mode?: number) => Promise<void>;
  appendFile: (path: misc.TFileHandle, data: misc.TData, options?: opts.IAppendFileOptions | string) => Promise<void>;
  chmod: (path: misc.PathLike, mode: misc.TMode) => Promise<void>;
  chown: (path: misc.PathLike, uid: number, gid: number) => Promise<void>;
  copyFile: (src: misc.PathLike, dest: misc.PathLike, flags?: misc.TFlagsCopy) => Promise<void>;
  cp: (src: string | URL, dest: string | URL, options?: opts.ICpOptions) => Promise<void>;
  lchmod: (path: misc.PathLike, mode: misc.TMode) => Promise<void>;
  lchown: (path: misc.PathLike, uid: number, gid: number) => Promise<void>;
  lutimes: (path: misc.PathLike, atime: misc.TTime, mtime: misc.TTime) => Promise<void>;
  link: (existingPath: misc.PathLike, newPath: misc.PathLike) => Promise<void>;
  lstat: (path: misc.PathLike, options?: opts.IStatOptions) => Promise<misc.IStats>;
  mkdir: (path: misc.PathLike, options?: misc.TMode | opts.IMkdirOptions) => Promise<string | undefined>;
  mkdtemp: (prefix: string, options?: opts.IOptions) => Promise<misc.TDataOut>;
  open: (path: misc.PathLike, flags?: misc.TFlags, mode?: misc.TMode) => Promise<misc.IFileHandle>;
  opendir: (path: misc.PathLike, options?: opts.IOpendirOptions) => Promise<misc.IDir>;
  readdir: (path: misc.PathLike, options?: opts.IReaddirOptions | string) => Promise<misc.TDataOut[] | misc.IDirent[]>;
  readFile: {
    <T extends ArrayBufferView>(
      id: misc.PathLike | misc.TReadFileHandle,
      options: opts.IReadFileOptionsWithSignal & {
        encoding?: 'buffer' | null | undefined;
        buffer: T | ((size: number) => T);
      },
    ): Promise<Buffer<T['buffer']>>;
    (
      id: misc.PathLike | misc.TReadFileHandle,
      options?:
        | (opts.IReadFileOptionsWithSignal & { encoding?: 'buffer' | null | undefined; buffer?: undefined })
        | 'buffer'
        | null,
    ): Promise<ReturnType<typeof Buffer.alloc>>;
    (
      id: misc.PathLike | misc.TReadFileHandle,
      options: (opts.IReadFileOptionsWithSignal & { encoding: BufferEncoding }) | BufferEncoding,
    ): Promise<string>;
    (
      id: misc.PathLike | misc.TReadFileHandle,
      options: (opts.IReadFileOptionsWithSignal & { buffer?: undefined }) | string | null,
    ): Promise<string | ReturnType<typeof Buffer.alloc>>;
    (
      id: misc.PathLike | misc.TReadFileHandle,
      options?: opts.IReadFileOptionsWithSignal | string | null,
    ): Promise<misc.TDataOut>;
  };
  readlink: (path: misc.PathLike, options?: opts.IOptions) => Promise<misc.TDataOut>;
  realpath: (path: misc.PathLike, options?: opts.IRealpathOptions | string) => Promise<misc.TDataOut>;
  rename: (oldPath: misc.PathLike, newPath: misc.PathLike) => Promise<void>;
  rmdir: (path: misc.PathLike, options?: opts.IRmdirOptions) => Promise<void>;
  rm: (path: misc.PathLike, options?: opts.IRmOptions) => Promise<void>;
  stat: (path: misc.PathLike, options?: opts.IStatOptions) => Promise<misc.IStats>;
  statfs: (path: misc.PathLike, options?: opts.IStatOptions) => Promise<misc.IStatFs>;
  symlink: (target: misc.PathLike, path: misc.PathLike, type?: misc.symlink.Type) => Promise<void>;
  truncate: (path: misc.PathLike, len?: number) => Promise<void>;
  unlink: (path: misc.PathLike) => Promise<void>;
  utimes: (path: misc.PathLike, atime: misc.TTime, mtime: misc.TTime) => Promise<void>;
  watch: (
    filename: misc.PathLike,
    options?: opts.IWatchOptions,
  ) => AsyncIterableIterator<{ eventType: string; filename: string | Buffer }>;
  writeFile: (
    id: misc.PathLike | misc.TWriteFileHandle,
    data: misc.TPromisesData,
    options?: opts.IWriteFileOptionsWithSignal | BufferEncoding | null,
  ) => Promise<void>;
  glob: (pattern: string | string[], options?: opts.IGlobOptions) => AsyncGenerator<string | misc.IDirent>;
}
