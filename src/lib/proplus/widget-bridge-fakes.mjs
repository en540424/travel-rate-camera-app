/**
 * `widget-bridge.ts` を動かす偽の環境（テストではない）：メモリの `expo-file-system`・偽の native・表示言語。ほかの import は本物。
 * 偽の置き換えは iOS の実装と同じ順（移動先を消してから移す）。`fail.move` はその間で失敗させる。
 */
import { register } from 'node:module';

register('./ts-resolve-hook.mjs', import.meta.url);

const real = {
  '@/config/apple-companion': await import('../../config/apple-companion.ts'),
  '@/config/proplus-limits': await import('../../config/proplus-limits.ts'),
  './apple-labels-core': await import('./apple-labels-core.ts'),
  './apple-projection-core': await import('./apple-projection-core.ts'),
  './schedule-nav-core': await import('./schedule-nav-core.ts'),
  './trip-events-core': await import('./trip-events-core.ts'),
  './proplus-storage-core': await import('./proplus-storage-core.ts'),
  './proplus-store-core': await import('./proplus-store-core.ts'),
  './proplus-v2-core': await import('./proplus-v2-core.ts'),
};
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const { APPLE_COMPANION_NATIVE: N } = real['@/config/apple-companion'];

/** `load` は `tools/test-helpers/mini-render.mjs` の物。`opts.native: null` は module が無い Build */
export function createCompanionWorld(load, opts = {}) {
  const files = new Map();
  const log = [];
  const fail = { write: false, move: false, delete: false };
  const calls = { reload: [], watch: [], requireModule: 0, containers: 0, fileSystem: 0, runtime: 0 };
  const listeners = new Set();
  const reply = { value: 'sent' };
  const lang = { value: 'ja' };

  class Entry {
    constructor(...parts) { this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/'); }
    get name() { return this.uri.slice(this.uri.lastIndexOf('/') + 1); }
  }
  class File extends Entry {
    get exists() { return files.has(this.uri); }
    textSync() { return files.get(this.uri); }
    write(text) {
      log.push(`write ${this.uri}`);
      if (fail.write) throw new Error('EIO write');
      files.set(this.uri, text);
    }
    delete() {
      log.push(`delete ${this.uri}`);
      if (fail.delete) throw new Error('EIO delete');
      files.delete(this.uri);
    }
    moveSync(to, options) {
      log.push(`move ${this.uri} -> ${to.uri}`);
      if (files.has(to.uri) && !options?.overwrite) throw new Error('exists');
      files.delete(to.uri);
      if (fail.move) throw new Error('EIO move');
      files.set(to.uri, files.get(this.uri));
      files.delete(this.uri);
      this.uri = to.uri;
    }
  }
  class Directory extends Entry {
    get exists() { return [...files.keys()].some((k) => k.startsWith(`${this.uri}/`)); }
    list() { return [...files.keys()].filter((k) => k.startsWith(`${this.uri}/`) && !k.slice(this.uri.length + 1).includes('/')).map((k) => new File(k)); }
  }

  const native = opts.native === null ? null : {
    reloadWidgets: (kinds) => calls.reload.push(kinds),
    updateWatchContext: async (json) => { calls.watch.push(json); return reply.value; },
    addListener: (event, cb) => {
      if (event !== N.opsEvent) return { remove: () => {} };
      listeners.add(cb);
      return { remove: () => listeners.delete(cb) };
    },
  };
  const containers = opts.containers ?? { [N.appGroups.prod]: 'grp' };
  const stubs = {
    ...real,
    expo: { requireOptionalNativeModule: (name) => { calls.requireModule++; if (opts.throws === 'module') throw new Error('x'); return name === N.moduleName ? native : null; } },
    get 'expo-file-system'() {
      calls.fileSystem++;
      return {
        File, Directory,
        Paths: { get appleSharedContainers() { calls.containers++; if (opts.throws === 'containers') throw new Error('x'); return Object.fromEntries(Object.entries(containers).map(([k, v]) => [k, new Directory(v)])); } },
      };
    },
    'react-native': { Platform: { OS: opts.os ?? 'ios' } },
    '@/i18n': { getAppLanguage: () => lang.value, getT: () => createTranslator(DICTIONARIES, lang.value) },
  };
  let shared;
  Object.defineProperty(stubs, './apple-shared-location', { enumerable: true, get: () => (shared ??= load('lib/proplus/apple-shared-location.ts', stubs)) });
  let runtime;
  Object.defineProperty(stubs, './widget-bridge-runtime', {
    enumerable: true,
    get: () => {
      calls.runtime++;
      return (runtime ??= load('lib/proplus/widget-bridge-runtime.ts', stubs));
    },
  });
  let loaded;
  const module = () => (loaded ??= load('lib/proplus/widget-bridge.ts', stubs));
  return { files, log, fail, calls, listeners, reply, lang, native, module };
}
