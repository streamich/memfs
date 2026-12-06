import type { constants } from '../constants';
import * as misc from './misc';
import * as opts from './options';

type Stat<N extends misc.IStats<number>, B extends misc.IStats<bigint>> = {
  (path: misc.PathLike, options?: { bigint?: false | undefined; throwIfNoEntry?: true | undefined }): Promise<N>;
  (path: misc.PathLike, options: { bigint: true; throwIfNoEntry?: true | undefined }): Promise<B>;
  (path: misc.PathLike, options: { bigint?: false | undefined; throwIfNoEntry: false }): Promise<N | undefined>;
  (path: misc.PathLike, options: { bigint: true; throwIfNoEntry: false }): Promise<B | undefined>;
  (path: misc.PathLike, options: opts.IStatOptions & { throwIfNoEntry?: true | undefined }): Promise<N | B>;
  (path: misc.PathLike, options?: opts.IStatOptions): Promise<N | B | undefined>;
};

export interface FsPromisesApi<
  N extends misc.IStats<number> = misc.IStats<number>,
  B extends misc.IStats<bigint> = misc.IStats<bigint>,
> {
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
  lstat: Stat<misc.IStats<number>, misc.IStats<bigint>>;
  mkdir: {
    (path: misc.PathLike, options: opts.IMkdirOptions & { recursive: true }): Promise<string | undefined>;
    (
      path: misc.PathLike,
      options?: misc.TMode | (opts.IMkdirOptions & { recursive?: false | undefined }) | null,
    ): Promise<undefined>;
    (path: misc.PathLike, options?: misc.TMode | opts.IMkdirOptions | null): Promise<string | undefined>;
  };
  mkdtemp: (prefix: string, options?: opts.IOptions) => Promise<misc.TDataOut>;
  open: (path: misc.PathLike, flags?: misc.TFlags, mode?: misc.TMode) => Promise<misc.IFileHandle>;
  opendir: (path: misc.PathLike, options?: opts.IOpendirOptions) => Promise<misc.IDir>;
  readdir: (path: misc.PathLike, options?: opts.IReaddirOptions | string) => Promise<misc.TDataOut[] | misc.IDirent[]>;
  readFile: {
    (id: misc.TFileHandle, options?: (opts.IReadFileOptions & { encoding?: 'buffer' }) | 'buffer'): Promise<Buffer>;
    (
      id: misc.TFileHandle,
      options: (opts.IReadFileOptions & { encoding: BufferEncoding }) | BufferEncoding,
    ): Promise<string>;
    (id: misc.TFileHandle, options?: opts.IReadFileOptions | string): Promise<misc.TDataOut>;
  };
  readlink: (path: misc.PathLike, options?: opts.IOptions) => Promise<misc.TDataOut>;
  realpath: (path: misc.PathLike, options?: opts.IRealpathOptions | string) => Promise<misc.TDataOut>;
  rename: (oldPath: misc.PathLike, newPath: misc.PathLike) => Promise<void>;
  rmdir: (path: misc.PathLike, options?: opts.IRmdirOptions) => Promise<void>;
  rm: (path: misc.PathLike, options?: opts.IRmOptions) => Promise<void>;
  stat: Stat<N, B>;
  statfs: (path: misc.PathLike, options?: opts.IStatOptions) => Promise<misc.IStatFs>;
  symlink: (target: misc.PathLike, path: misc.PathLike, type?: misc.symlink.Type) => Promise<void>;
  truncate: (path: misc.PathLike, len?: number) => Promise<void>;
  unlink: (path: misc.PathLike) => Promise<void>;
  utimes: (path: misc.PathLike, atime: misc.TTime, mtime: misc.TTime) => Promise<void>;
  watch: (
    filename: misc.PathLike,
    options?: opts.IWatchOptions,
  ) => AsyncIterableIterator<{ eventType: string; filename: string | Buffer }>;
  writeFile: (id: misc.TFileHandle, data: misc.TPromisesData, options?: opts.IWriteFileOptions) => Promise<void>;
  glob: (pattern: string | string[], options?: opts.IGlobOptions) => AsyncGenerator<string | misc.IDirent>;
}
