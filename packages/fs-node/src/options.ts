import type * as opts from '@jsonjoy.com/fs-node-utils/lib/types/options';
import { FLAGS, MODE, assertEncoding } from '@jsonjoy.com/fs-node-utils';
import { validateBoolean, validateBuffer } from '@jsonjoy.com/fs-node-utils/lib/validators';
import * as misc from '@jsonjoy.com/fs-node-utils/lib/types/misc';
import { validateCallback } from './util';
import { IAppendFileOptions } from './volume';

const mkdirDefaults: opts.IMkdirOptions = {
  mode: MODE.DIR,
  recursive: false,
};

export const getMkdirOptions = (options): opts.IMkdirOptions => {
  if (typeof options === 'number') return Object.assign({}, mkdirDefaults, { mode: options });
  return Object.assign({}, mkdirDefaults, options);
};

const ERRSTR_OPTS = tipeof => `Expected options to be either an object or a string, but got ${tipeof} instead`;

export function getOptions<T extends { encoding?: opts.IOptions['encoding'] | null }>(
  defaults: T,
  options?: T | string | null,
): T {
  let opts: T;
  if (!options) return defaults;
  else {
    const tipeof = typeof options;
    switch (tipeof) {
      case 'string':
        opts = Object.assign({}, defaults, { encoding: options as string });
        break;
      case 'object':
        opts = Object.assign({}, defaults, options);
        break;
      default:
        throw TypeError(ERRSTR_OPTS(tipeof));
    }
  }

  if (opts.encoding !== 'buffer') assertEncoding(opts.encoding ?? undefined);

  return opts;
}

export function optsGenerator<TOpts>(defaults: TOpts): (opts) => TOpts {
  return options => getOptions(defaults, options);
}

export function optsAndCbGenerator<TOpts, TResult>(getOpts): (options, callback?) => [TOpts, misc.TCallback<TResult>] {
  return (options, callback?) =>
    typeof options === 'function' ? [getOpts(), options] : [getOpts(options), validateCallback(callback)];
}

export const optsDefaults: opts.IOptions = {
  encoding: 'utf8',
};

export const getDefaultOpts = optsGenerator<opts.IOptions>(optsDefaults);
export const getDefaultOptsAndCb = optsAndCbGenerator<opts.IOptions, any>(getDefaultOpts);

const rmdirDefaults: opts.IRmdirOptions = {
  recursive: false,
};

export const getRmdirOptions = (options): opts.IRmdirOptions => {
  return Object.assign({}, rmdirDefaults, options);
};

const getRmOpts = optsGenerator<opts.IOptions>(optsDefaults);
export const getRmOptsAndCb = optsAndCbGenerator<opts.IRmOptions, any>(getRmOpts);

const readFileOptsDefaults: opts.IReadFileOptions = {
  flag: 'r',
};
export const getReadFileOptions = optsGenerator<opts.IReadFileOptions>(readFileOptsDefaults);
export function getReadFileSyncOptions(options?: opts.IReadFileSyncOptions | string | null): opts.IReadFileSyncOptions {
  const opts = getOptions<opts.IReadFileSyncOptions>(readFileOptsDefaults, options);
  if (opts.buffer !== undefined && typeof opts.buffer !== 'function') validateBuffer(opts.buffer, 'options.buffer');
  return opts;
}

const readdirDefaults: opts.IReaddirOptions = {
  encoding: 'utf8',
  recursive: false,
  withFileTypes: false,
};
export const getReaddirOptions = optsGenerator<opts.IReaddirOptions>(readdirDefaults);
export const getReaddirOptsAndCb = optsAndCbGenerator<opts.IReaddirOptions, misc.TDataOut[] | misc.IDirent[]>(
  getReaddirOptions,
);

const opendirDefaults: opts.IOpendirOptions = {
  encoding: 'utf8',
  bufferSize: 32,
  recursive: false,
};
export const getOpendirOptions = optsGenerator<opts.IOpendirOptions>(opendirDefaults);
export const getOpendirOptsAndCb = optsAndCbGenerator<opts.IOpendirOptions, misc.IDir>(getOpendirOptions);

const appendFileDefaults: opts.IAppendFileOptions = {
  encoding: 'utf8',
  mode: MODE.DEFAULT,
  flag: FLAGS[FLAGS.a],
};
export const getAppendFileOpts = optsGenerator<IAppendFileOptions>(appendFileDefaults);
export const getAppendFileOptsAndCb = optsAndCbGenerator<IAppendFileOptions, void>(getAppendFileOpts);

const statDefaults: opts.IStatOptions = {
  bigint: false,
};
export const getStatOptions: (options?: any) => opts.IStatOptions = (options = {}) =>
  Object.assign({}, statDefaults, options);
export const getStatOptsAndCb: (
  options: any,
  callback?: misc.TCallback<misc.IStats>,
) => [opts.IStatOptions, misc.TCallback<misc.IStats>] = (options, callback?) =>
  typeof options === 'function' ? [getStatOptions(), options] : [getStatOptions(options), validateCallback(callback)];

const statfsDefaults: opts.IStafsOptions = {
  bigint: false,
};
export const getStatfsOptions: (options?: any) => opts.IStafsOptions = (options = {}) =>
  Object.assign({}, statfsDefaults, options);
export const getStatfsOptsAndCb: (
  options: any,
  callback?: misc.TCallback<misc.IStatFs>,
) => [opts.IStafsOptions, misc.TCallback<misc.IStatFs>] = (options, callback?) =>
  typeof options === 'function'
    ? [getStatfsOptions(), options]
    : [getStatfsOptions(options), validateCallback(callback)];

const realpathDefaults: opts.IReadFileOptions = optsDefaults;
export const getRealpathOptions = optsGenerator<opts.IRealpathOptions>(realpathDefaults);
export const getRealpathOptsAndCb = optsAndCbGenerator<opts.IRealpathOptions, misc.TDataOut>(getRealpathOptions);

export const writeFileDefaults: opts.IWriteFileOptions = {
  encoding: 'utf8',
  mode: MODE.DEFAULT,
  flag: FLAGS[FLAGS.w],
};
export const getWriteFileOptions = optsGenerator<opts.IWriteFileOptions>(writeFileDefaults);

export function getWriteFileSyncOptions(
  options: opts.IWriteFileSyncOptions | string | null | undefined,
  defaultFlag: 'w' | 'a',
) {
  const {
    encoding,
    flag,
    mode,
    flush = false,
  } = getOptions<opts.IWriteFileSyncOptions>(defaultFlag === 'w' ? writeFileDefaults : appendFileDefaults, options);
  validateBoolean(flush, 'options.flush');
  return { encoding: encoding ?? undefined, flag: flag ?? defaultFlag, mode: mode ?? MODE.DEFAULT, flush };
}
