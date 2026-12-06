import type { PathLike as NodePathLike, symlink } from '@jsonjoy.com/fs-node-builtins/lib/fs';
import type { constants } from '../constants';
import type { EventEmitter } from '@jsonjoy.com/fs-node-builtins/lib/events';
import type { TSetTimeout } from '../setTimeoutUnref';
import type {
  IAppendFileOptions,
  IFileHandleReadStreamOptions,
  IFileHandleWriteStreamOptions,
  IReadableWebStreamOptions,
  IReadFileOptions,
  IStatOptions,
  IWriteFileOptions,
  TWatchIgnorePattern,
} from './options';
import type { Readable, Writable } from '@jsonjoy.com/fs-node-builtins/lib/stream';

export { symlink };

export type PathLike = NodePathLike | Uint8Array; // For browser support we add Uint8Array.
export type TDataOut = string | Buffer; // Data formats we give back to users.
export type TEncodingExtended = BufferEncoding | 'buffer';
export type TFileId = PathLike | number; // Number is used as a file descriptor.
export type TData = TDataOut | ArrayBufferView | DataView; // Data formats users can give us.
export type TPromisesData = TData | Readable | Iterable<TData> | AsyncIterable<TData>;
export type TReadFileHandle = {
  readFile(): Promise<Buffer>;
  stat(): Promise<{ size: number | bigint }>;
};
export type TWriteFileHandle = {
  write(data: Uint8Array, offset: number, length: number, position: null): Promise<{ bytesWritten: number }>;
  sync(): Promise<void>;
};
export type TFlags = string | number;
export type TMode = string | number; // Mode can be a String, although docs say it should be a Number.
export type TTime = number | string | Date;
export type TCallback<TData> = (error?: IError | null, data?: TData) => void;
export type TCallback2<T1, T2> = (error: IError | null, bytesRead?: T1, buffers?: T2) => void;

export interface IError extends Error {
  code?: string;
}

export type TFlagsCopy =
  | typeof constants.COPYFILE_EXCL
  | typeof constants.COPYFILE_FICLONE
  | typeof constants.COPYFILE_FICLONE_FORCE;

export type TStatNumber = number | bigint;

export interface IStats<T = TStatNumber> {
  uid: T;
  gid: T;
  rdev: T;
  blksize: T;
  ino: T;
  size: T;
  blocks: T;
  atime: Date;
  mtime: Date;
  ctime: Date;
  birthtime: Date;
  atimeMs: T;
  mtimeMs: T;
  ctimeMs: T;
  birthtimeMs: T;
  dev: T;
  mode: T;
  nlink: T;
  isDirectory(): boolean;
  isFile(): boolean;
  isBlockDevice(): boolean;
  isCharacterDevice(): boolean;
  isSymbolicLink(): boolean;
  isFIFO(): boolean;
  isSocket(): boolean;
}

export interface IStatFs<T = TStatNumber> {
  bavail: T;
  bfree: T;
  blocks: T;
  bsize: T;
  ffree: T;
  files: T;
  type: T;
}

export interface IDir extends Disposable, AsyncDisposable {
  path: TDataOut;
  close(): Promise<void>;
  close(callback?: (err?: Error) => void): void;
  closeSync(): void;
  read(): Promise<IDirent | null>;
  read(callback?: (err: Error | null, dir?: IDirent | null) => void): void;
  readSync(): IDirent | null;
  [Symbol.asyncIterator](): AsyncIterableIterator<IDirent>;
}

export interface IDirent {
  name: TDataOut;
  /**
   * @deprecated
   * @see https://nodejs.org/api/deprecations.html#DEP0178
   */
  parent?: string;
  parentPath: string;
  isDirectory(): boolean;
  isFile(): boolean;
  isBlockDevice(): boolean;
  isCharacterDevice(): boolean;
  isSymbolicLink(): boolean;
  isFIFO(): boolean;
  isSocket(): boolean;
}

export interface IStatWatcher extends EventEmitter {
  filename: string;
  interval: number;
  timeoutRef?;
  setTimeout: TSetTimeout;
  prev: IStats;
  start(path: string, persistent?: boolean, interval?: number, bigint?: boolean): void;
  stop(): void;
  ref(): this;
  unref(): this;
}

export interface IReadStream extends Readable {
  bytesRead: number;
  path: string | Buffer;
  pending: boolean;
}

export interface IWriteStream extends Writable {
  bytesWritten: number;
  path: string;
  pending: boolean;
  close(callback?: (err?: Error) => void): void;
}

export interface IFSWatcher extends EventEmitter {
  start(
    path: PathLike,
    persistent?: boolean,
    recursive?: boolean,
    encoding?: BufferEncoding,
    ignore?: TWatchIgnorePattern | TWatchIgnorePattern[],
  ): void;
  close(): void;
  ref(): this;
  unref(): this;
}

/**
 * Declare ReadableStream in case dom.d.ts is not added to the tsconfig lib causing
 * ReadableStream interface is not defined. For developers with dom.d.ts added,
 * the ReadableStream interface will be merged correctly.
 */
declare global {
  export interface ReadableStream {}
}

export interface IFileHandle extends EventEmitter {
  fd: number;
  getAsyncId(): number;
  appendFile(data: TData, options?: IAppendFileOptions | string): Promise<void>;
  chmod(mode: TMode): Promise<void>;
  chown(uid: number, gid: number): Promise<void>;
  close(): Promise<void>;
  createReadStream(options?: IFileHandleReadStreamOptions): IReadStream;
  createWriteStream(options?: IFileHandleWriteStreamOptions): IWriteStream;
  datasync(): Promise<void>;
  readableWebStream(options?: IReadableWebStreamOptions): ReadableStream;
  read(
    buffer: Buffer | Uint8Array,
    offset: number,
    length: number,
    position?: number | null,
  ): Promise<TFileHandleReadResult>;
  readv(buffers: ArrayBufferView[], position?: number | null): Promise<TFileHandleReadvResult>;
  readFile(): Promise<Buffer>;
  readFile(options?: IReadFileOptions | string): Promise<TDataOut>;
  stat(options?: IStatOptions): Promise<IStats>;
  sync(): Promise<void>;
  truncate(len?: number): Promise<void>;
  utimes(atime: TTime, mtime: TTime): Promise<void>;
  write<T extends ArrayBufferView>(
    buffer: T,
    offset?: number | null,
    length?: number | null,
    position?: number | null,
  ): Promise<TFileHandleWriteResult<T>>;
  write<T extends ArrayBufferView>(
    buffer: T,
    options?: { offset?: number | null; length?: number | null; position?: number | null } | null,
  ): Promise<TFileHandleWriteResult<T>>;
  write(
    data: string,
    position?: number | null,
    encoding?: BufferEncoding | null,
  ): Promise<TFileHandleWriteResult<string>>;
  writev(buffers: ArrayBufferView[], position?: number | null): Promise<TFileHandleWritevResult>;
  writeFile(data: TData, options?: IWriteFileOptions): Promise<void>;
}

export type TFileHandle = PathLike | IFileHandle;

export interface TFileHandleReadResult {
  bytesRead: number;
  buffer: Buffer | Uint8Array;
}

export interface TFileHandleWriteResult<T extends ArrayBufferView | string = Buffer | Uint8Array> {
  bytesWritten: number;
  buffer: T;
}

export interface TFileHandleReadvResult {
  bytesRead: number;
  buffers: ArrayBufferView[];
}

export interface TFileHandleWritevResult {
  bytesWritten: number;
  buffers: ArrayBufferView[];
}

export type AssertCallback<T> = T extends () => void ? T : never;
