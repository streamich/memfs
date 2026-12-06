import { bufferToEncoding, getReadFileBuffer, promisify } from './util';
import { getReadFileSyncOptions, getWriteFileSyncOptions } from './options';
import { dataToBuffer } from '@jsonjoy.com/fs-core';
import { Buffer } from '@jsonjoy.com/fs-node-builtins/lib/internal/buffer';
import { getCpOptions } from './cp';
import { glob } from './glob';
import { constants } from '@jsonjoy.com/fs-node-utils';
import type * as opts from '@jsonjoy.com/fs-node-utils/lib/types/options';
import type * as misc from '@jsonjoy.com/fs-node-utils/lib/types/misc';
import type { FsCallbackApi, FsPromisesApi } from '@jsonjoy.com/fs-node-utils';

const newAbortError = (signal: AbortSignal): Error => {
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  (error as any).code = 'ABORT_ERR';
  (error as any).cause = signal.reason;
  return error;
};

// AsyncIterator implementation for promises.watch
class FSWatchAsyncIterator implements AsyncIterableIterator<{ eventType: string; filename: string | Buffer }> {
  private watcher: any;
  private eventQueue: Array<{ eventType: string; filename: string | Buffer }> = [];
  private resolveQueue: Array<{ resolve: Function; reject: Function }> = [];
  private finished = false;
  private error?: Error;
  private onAbort?: () => void;
  private maxQueue: number;
  private overflow: 'ignore' | 'error';

  constructor(
    private fs: any,
    private path: misc.PathLike,
    private options: opts.IWatchOptions = {},
  ) {
    this.maxQueue = options.maxQueue || 2048;
    const overflow = options.overflow || 'ignore';
    if (overflow !== 'ignore' && overflow !== 'error' && overflow !== 'throw')
      throw new TypeError(`The argument 'options.overflow' must be one of: 'ignore', 'error'. Received '${overflow}'`);
    // Node's docs name the value 'throw' while its implementation validates
    // 'error', both are accepted here with the same semantics.
    this.overflow = overflow === 'throw' ? 'error' : overflow;
    const signal = options.signal;
    if (signal) {
      if (signal.aborted) {
        this.finish(newAbortError(signal));
        return;
      }
      this.onAbort = () => this.finish(newAbortError(signal));
      signal.addEventListener('abort', this.onAbort);
    }
    this.startWatching();
  }

  private startWatching() {
    const { signal, ...watchOptions } = this.options;
    try {
      this.watcher = this.fs.watch(this.path, watchOptions, (eventType: string, filename: string | Buffer) => {
        this.enqueueEvent({ eventType, filename });
      });
    } catch (error) {
      // If we can't start watching, finish immediately
      this.finish();
      throw error;
    }
  }

  private enqueueEvent(event: { eventType: string; filename: string | Buffer }) {
    if (this.finished) return;

    // Handle queue overflow: the incoming event is dropped, the queue keeps
    // the oldest `maxQueue` events, matching Node.js.
    if (this.eventQueue.length >= this.maxQueue) {
      if (this.overflow === 'error') {
        const error = new Error(`Watch queue overflow: more than ${this.maxQueue} events queued`);
        (error as any).code = 'ERR_FS_WATCH_QUEUE_OVERFLOW';
        this.finish(error);
      } else if (typeof process !== 'undefined' && typeof process.emitWarning === 'function') {
        process.emitWarning('fs.watch maxQueue exceeded');
      }
      return;
    }

    this.eventQueue.push(event);

    // If there's a waiting promise, resolve it
    if (this.resolveQueue.length > 0) {
      const { resolve } = this.resolveQueue.shift()!;
      const nextEvent = this.eventQueue.shift()!;
      resolve({ value: nextEvent, done: false });
    }
  }

  private finish(error?: Error) {
    if (this.finished) return;
    this.finished = true;
    this.error = error;
    if (error) this.eventQueue.length = 0;

    if (this.onAbort) {
      this.options.signal!.removeEventListener('abort', this.onAbort);
      this.onAbort = undefined;
    }

    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }

    // Resolve or reject all pending promises - a rejected error is considered
    // delivered and is not thrown again from a later next() call.
    const delivered = error && this.resolveQueue.length > 0;
    while (this.resolveQueue.length > 0) {
      const { resolve, reject } = this.resolveQueue.shift()!;
      if (error) {
        reject(error);
      } else {
        resolve({ value: undefined, done: true });
      }
    }
    if (delivered) this.error = undefined;
  }

  async next(): Promise<IteratorResult<{ eventType: string; filename: string | Buffer }>> {
    if (this.error) {
      const error = this.error;
      this.error = undefined;
      throw error;
    }

    if (this.finished) {
      return { value: undefined, done: true };
    }

    // If we have queued events, return one
    if (this.eventQueue.length > 0) {
      const event = this.eventQueue.shift()!;
      return { value: event, done: false };
    }

    // Otherwise, wait for the next event
    return new Promise((resolve, reject) => {
      this.resolveQueue.push({ resolve, reject });
    });
  }

  async return(): Promise<IteratorResult<{ eventType: string; filename: string | Buffer }>> {
    this.finish();
    return { value: undefined, done: true };
  }

  async throw(error: any): Promise<IteratorResult<{ eventType: string; filename: string | Buffer }>> {
    this.finish(error);
    throw error;
  }

  [Symbol.asyncIterator](): AsyncIterableIterator<{ eventType: string; filename: string | Buffer }> {
    return this;
  }
}

const checkAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) throw newAbortError(signal);
};

export class FsPromises implements FsPromisesApi {
  public readonly constants = constants;

  public constructor(
    protected readonly fs: FsCallbackApi,
    public readonly FileHandle: new (...args: unknown[]) => misc.IFileHandle,
  ) {}

  public readonly cp = (src: string | URL, dest: string | URL, options?: opts.ICpOptions): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      this.fs.cp(src, dest, getCpOptions(options), error => (error ? reject(error) : resolve()));
    });

  public readonly copyFile = (src: misc.PathLike, dest: misc.PathLike, mode?: number): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      this.fs.copyFile(src, dest, mode as number, error => (error ? reject(error) : resolve()));
    });

  public readonly opendir = promisify(this.fs, 'opendir');
  public readonly statfs = promisify(this.fs, 'statfs');
  public readonly lutimes = promisify(this.fs, 'lutimes');
  public readonly glob = (pattern: string | string[], options?: opts.IGlobOptions) =>
    glob(this.fs as any, pattern, options);
  public readonly access = promisify(this.fs, 'access');
  public readonly chmod = promisify(this.fs, 'chmod');
  public readonly chown = promisify(this.fs, 'chown');
  public readonly lchmod = promisify(this.fs, 'lchmod');
  public readonly lchown = promisify(this.fs, 'lchown');
  public readonly link = promisify(this.fs, 'link');
  public readonly lstat = promisify(this.fs, 'lstat');
  public readonly mkdir = promisify(this.fs, 'mkdir');
  public readonly mkdtemp = promisify(this.fs, 'mkdtemp');
  public readonly readdir = promisify(this.fs, 'readdir');
  public readonly readlink = promisify(this.fs, 'readlink');
  public readonly realpath = promisify(this.fs, 'realpath');
  public readonly rename = promisify(this.fs, 'rename');
  public readonly rmdir = promisify(this.fs, 'rmdir');
  public readonly rm = promisify(this.fs, 'rm');
  public readonly stat = promisify(this.fs, 'stat');
  public readonly symlink = promisify(this.fs, 'symlink');
  public readonly truncate = promisify(this.fs, 'truncate');
  public readonly unlink = promisify(this.fs, 'unlink');
  public readonly utimes = promisify(this.fs, 'utimes');

  public readonly readFile = (async (
    id: misc.PathLike | misc.TReadFileHandle,
    options?: opts.IReadFileOptionsWithSignal | string | null,
  ): Promise<misc.TDataOut> => {
    const signal = typeof options === 'object' ? options?.signal : undefined;
    const { encoding, flag, buffer } = getReadFileSyncOptions(options);
    checkAborted(signal);
    const suppliedHandle = typeof id === 'object' && id !== null && 'readFile' in id;
    const handle = suppliedHandle ? id : await this.open(id, flag ?? 'r');
    try {
      checkAborted(signal);
      const destination =
        buffer === undefined ? undefined : getReadFileBuffer(Number((await handle.stat()).size), buffer);
      checkAborted(signal);
      const bytes = await handle.readFile();
      checkAborted(signal);
      if (!destination) return bufferToEncoding(Buffer.from(bytes), encoding);
      destination.set(bytes);
      return bufferToEncoding(destination.subarray(0, bytes.byteLength), encoding);
    } finally {
      if (!suppliedHandle) await handle.close();
    }
  }) as FsPromisesApi['readFile'];

  public readonly appendFile = (
    path: misc.TFileHandle,
    data: misc.TData,
    options?: opts.IAppendFileOptions | string,
  ): Promise<void> => {
    return promisify(this.fs, 'appendFile')(
      path instanceof this.FileHandle ? path.fd : (path as misc.PathLike),
      data,
      options,
    );
  };

  public readonly open = (path: misc.PathLike, flags: misc.TFlags = 'r', mode?: misc.TMode) => {
    return promisify(this.fs, 'open', fd => new this.FileHandle(this.fs, fd))(path, flags, mode);
  };

  public readonly writeFile = async (
    id: misc.PathLike | misc.TWriteFileHandle,
    data: misc.TPromisesData,
    options?: opts.IWriteFileOptionsWithSignal | BufferEncoding | null,
  ): Promise<void> => {
    const signal = typeof options === 'object' ? options?.signal : undefined;
    const { encoding, flag, mode, flush } = getWriteFileSyncOptions(options, 'w');
    checkAborted(signal);
    const suppliedHandle = typeof id === 'object' && id !== null && 'sync' in id;
    const handle = suppliedHandle ? id : await this.open(id, flag, mode);
    try {
      const chunks = typeof data === 'string' || ArrayBuffer.isView(data) ? [data] : data;
      for await (const chunk of chunks) {
        checkAborted(signal);
        const bytes = dataToBuffer(chunk, encoding);
        let offset = 0;
        while (offset < bytes.byteLength) {
          checkAborted(signal);
          const { bytesWritten } = await handle.write(bytes, offset, bytes.byteLength - offset, null);
          offset += bytesWritten;
        }
      }
      checkAborted(signal);
      if (flush) await handle.sync();
    } finally {
      if (!suppliedHandle) await handle.close();
    }
  };

  public readonly watch = (
    filename: misc.PathLike,
    options?: opts.IWatchOptions | string,
  ): AsyncIterableIterator<{ eventType: string; filename: string | Buffer }> => {
    const watchOptions: opts.IWatchOptions = typeof options === 'string' ? { encoding: options as any } : options || {};
    return new FSWatchAsyncIterator(this.fs, filename, watchOptions);
  };
}
