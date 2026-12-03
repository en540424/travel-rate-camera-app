// Web 版の撮影用 bundle の中だけで、アプリのあるモジュールを別のファイルへ差し替える（node の --require で読み込む前置き）。
//
// 目的：アプリの多言語の画面は公開フラグ（src/config/feature-flags.ts の SHOW_MULTILINGUAL_UI=false）で止まっている。
// アプリのファイルは変えずに、撮影用の bundle の中だけで言語を決められるようにする（draft 用。web-preview.mjs の exportWeb が使う）。
//
// 仕組み：アプリの metro.config.js は `require('expo/metro-config')` の getDefaultConfig で設定を作る。
// ここでその戻り値の resolver.resolveRequest を包み、解決した先が「差し替え元」のファイルなら、「差し替え先」のファイルへ向ける。
// 差し替え先は run のフォルダーに作った複製（フラグの行だけを変えたもの）で、アプリの src/ は読むだけで書き換えない。
// 環境変数 STORE_ASSETS_METRO_OVERRIDES に、{ overrides:[{ from, to }], usedFile } の JSON ファイルのパスを渡す（無ければ何もしない）。
// 差し替えが1回でも効いたら usedFile に印を書く（効かなかった bundle を、言語を切り替えた撮影用として使わないため）。
'use strict';
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const specFile = process.env.STORE_ASSETS_METRO_OVERRIDES;

function norm(p) {
  return path.resolve(p).replace(/\\/g, '/').toLowerCase();
}

if (specFile) {
  const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
  const map = new Map(spec.overrides.map((o) => [norm(o.from), path.resolve(o.to)]));
  const wrapConfig = (config) => {
    if (!config || !config.resolver || config.__storeAssetsOverride) return config;
    const prev = config.resolver.resolveRequest;
    config.resolver.resolveRequest = (context, moduleName, platform) => {
      const res = prev ? prev(context, moduleName, platform) : context.resolveRequest(context, moduleName, platform);
      if (res && res.type === 'sourceFile' && typeof res.filePath === 'string') {
        const to = map.get(norm(res.filePath));
        if (to) {
          if (spec.usedFile) { try { fs.appendFileSync(spec.usedFile,`${res.filePath} -> ${to}\n`); } catch { /* 印が書けなくても bundle は続ける（後で検査が止める） */ } }
          return { type: 'sourceFile', filePath: to };
        }
      }
      return res;
    };
    config.__storeAssetsOverride = true;
    return config;
  };
  const load = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    const exported = load.apply(this, arguments);
    if (request === 'expo/metro-config' && exported && typeof exported.getDefaultConfig === 'function') {
      return new Proxy(exported, {
        get(target, key) {
          if (key === 'getDefaultConfig') return (...args) => wrapConfig(target.getDefaultConfig(...args));
          return target[key];
        },
      });
    }
    return exported;
  };
}
