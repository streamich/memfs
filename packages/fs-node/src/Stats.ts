import { Node } from '@jsonjoy.com/fs-core';
import { constants } from '@jsonjoy.com/fs-node-utils';

const { S_IFMT, S_IFDIR, S_IFREG, S_IFBLK, S_IFCHR, S_IFLNK, S_IFIFO, S_IFSOCK } = constants;

export type TStatNumber = number | bigint;

type TemporalInstant = typeof globalThis extends { Temporal: { Instant: new (epochNanoseconds: bigint) => infer T } }
  ? T
  : unknown;

const NS_PER_MS = 1_000_000n;

/**
 * Statistics about a file/directory, like `fs.Stats`.
 */
export class Stats<T = TStatNumber> {
  static build(node: Node, bigint: false): Stats<number>;
  static build(node: Node, bigint: true): Stats<bigint>;
  static build(node: Node, bigint?: boolean): Stats<TStatNumber>;
  static build(node: Node, bigint: boolean = false): Stats<TStatNumber> {
    const stats = new Stats<TStatNumber>();
    const { uid, gid, atime, mtime, ctime, btime } = node;

    const getStatNumber = !bigint ? number => number : number => BigInt(number);

    // Copy all values on Stats from Node, so that if Node values
    // change, values on Stats would still be the old ones,
    // just like in Node fs.

    stats.uid = getStatNumber(uid);
    stats.gid = getStatNumber(gid);

    stats.rdev = getStatNumber(node.rdev);
    stats.blksize = getStatNumber(4096);
    stats.ino = getStatNumber(node.ino);
    stats.size = getStatNumber(node.getSize());
    stats.blocks = getStatNumber(1);

    stats.atime = new Date(atime.getTime());
    stats.mtime = new Date(mtime.getTime());
    stats.ctime = new Date(ctime.getTime());
    stats.birthtime = new Date(btime.getTime());

    stats.atimeMs = getStatNumber(atime.getTime());
    stats.mtimeMs = getStatNumber(mtime.getTime());
    stats.ctimeMs = getStatNumber(ctime.getTime());
    stats.birthtimeMs = getStatNumber(btime.getTime());

    if (bigint) {
      stats.atimeNs = BigInt(atime.getTime()) * BigInt(1000000);
      stats.mtimeNs = BigInt(mtime.getTime()) * BigInt(1000000);
      stats.ctimeNs = BigInt(ctime.getTime()) * BigInt(1000000);
      stats.birthtimeNs = BigInt(btime.getTime()) * BigInt(1000000);
    }

    stats.dev = getStatNumber(0);
    stats.mode = getStatNumber(node.mode);
    stats.nlink = getStatNumber(node.nlink);

    return stats;
  }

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
  declare atimeInstant: TemporalInstant;
  declare mtimeInstant: TemporalInstant;
  declare ctimeInstant: TemporalInstant;
  declare birthtimeInstant: TemporalInstant;

  atimeMs: T;
  mtimeMs: T;
  ctimeMs: T;
  birthtimeMs: T;

  // additional properties that exist when bigint is true
  atimeNs: T extends bigint ? T : undefined;
  mtimeNs: T extends bigint ? T : undefined;
  ctimeNs: T extends bigint ? T : undefined;
  birthtimeNs: T extends bigint ? T : undefined;

  dev: T;
  mode: T;
  nlink: T;

  private _checkModeProperty(property: number): boolean {
    return (Number(this.mode) & S_IFMT) === property;
  }

  isDirectory(): boolean {
    return this._checkModeProperty(S_IFDIR);
  }

  isFile(): boolean {
    return this._checkModeProperty(S_IFREG);
  }

  isBlockDevice(): boolean {
    return this._checkModeProperty(S_IFBLK);
  }

  isCharacterDevice(): boolean {
    return this._checkModeProperty(S_IFCHR);
  }

  isSymbolicLink(): boolean {
    return this._checkModeProperty(S_IFLNK);
  }

  isFIFO(): boolean {
    return this._checkModeProperty(S_IFIFO);
  }

  isSocket(): boolean {
    return this._checkModeProperty(S_IFSOCK);
  }
}

const { Temporal } = globalThis as typeof globalThis & {
  Temporal?: { Instant: new (epochNanoseconds: bigint) => TemporalInstant };
};
if (Temporal) {
  for (const time of ['atime', 'mtime', 'ctime', 'birthtime'] as const) {
    const name = time + 'Instant';
    const store = (stats: Stats, value: TemporalInstant) => {
      Object.defineProperty(stats, name, { value, configurable: true, enumerable: true, writable: true });
      return value;
    };
    Object.defineProperty(Stats.prototype, name, {
      configurable: true,
      enumerable: true,
      get(this: Stats) {
        const epochNanoseconds = this[`${time}Ns`] ?? BigInt(this[`${time}Ms`]) * NS_PER_MS;
        return store(this, new Temporal.Instant(epochNanoseconds));
      },
      set(this: Stats, instant: TemporalInstant) {
        store(this, instant);
      },
    });
  }
}

export default Stats;
