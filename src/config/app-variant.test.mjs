/**
 * 既存のアプリと並べて入れる開発専用のアプリ（旅レートカメラ DEV・2026-12-01 Human 決定）の設定。
 * - 正式の Bundle ID（com.estep.travelratecamera）・表示名・scheme は env が無い時に変わらない（production・preview・development・Pro+ の検証用）
 * - eas.json の development-isolated だけが TABIRATE_APP_VARIANT=dev-isolated を持ち、Bundle ID・表示名・scheme だけを変える
 * - 知らない値・想定と違う app.json では止める（黙って正式の Bundle ID の Build を作らない）
 */
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const dynamic = require('../../app.config.js');
const appJson = JSON.parse(readFileSync('app.json', 'utf8')).expo;
const eas = JSON.parse(readFileSync('eas.json', 'utf8')).build;

function withEnv(vars, fn) {
  const keys = ['TABIRATE_APP_VARIANT', 'TABIRATE_IOS_LANGUAGE_MENU'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  try {
    for (const k of keys) delete process.env[k];
    Object.assign(process.env, vars);
    return fn();
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

const profileEnv = (name) => eas[name].env ?? {};

test('正式のアプリの値は app.json のまま（env が無い・言語のメニューだけの時）', () => {
  equal(appJson.ios.bundleIdentifier, 'com.estep.travelratecamera');
  equal(appJson.name, '旅レートカメラ');
  equal(appJson.scheme, 'travelratecameraapp');
  for (const name of ['production', 'preview', 'testflight-proplus-qa', 'development']) {
    const out = withEnv(profileEnv(name), () => dynamic({ config: structuredClone(appJson) }));
    equal(out.ios.bundleIdentifier, 'com.estep.travelratecamera', name);
    equal(out.name, '旅レートカメラ', name);
    equal(out.scheme, 'travelratecameraapp', name);
  }
});

test('DEV（development-isolated）：Bundle ID・表示名・scheme だけが変わり、言語のメニューも出る', () => {
  const env = profileEnv('development-isolated');
  deepEqual(env, { TABIRATE_IOS_LANGUAGE_MENU: '1', TABIRATE_APP_VARIANT: 'dev-isolated' });
  equal(eas['development-isolated'].developmentClient, true);
  equal(eas['development-isolated'].distribution, 'internal');
  const base = structuredClone(appJson);
  const out = withEnv(env, () => dynamic({ config: base }));
  equal(out.ios.bundleIdentifier, 'com.estep.travelratecamera.dev');
  equal(out.name, '旅レートカメラ DEV');
  equal(out.scheme, 'travelratecameraappdev');
  ok(out.plugins.some((p) => Array.isArray(p) && p[0] === 'expo-localization'), '言語のメニュー');
  // 変えたもの以外は同じ（infoPlist・権限の説明文・plugin の並び・projectId）
  const dev = withEnv(profileEnv('development'), () => dynamic({ config: structuredClone(appJson) }));
  deepEqual({ ...out, name: dev.name, scheme: dev.scheme, ios: { ...out.ios, bundleIdentifier: dev.ios.bundleIdentifier } }, dev);
  equal(out.extra.eas.projectId, appJson.extra.eas.projectId);
  // 元の設定を書き換えない
  equal(base.ios.bundleIdentifier, 'com.estep.travelratecamera');
  // DEV の印を持つのは development-isolated だけ
  for (const [name, p] of Object.entries(eas)) if (name !== 'development-isolated') equal(p.env?.TABIRATE_APP_VARIANT, undefined, name);
});

test('知らない値・想定と違う Bundle ID では止める', () => {
  throws(() => withEnv({ TABIRATE_APP_VARIANT: 'dev' }, () => dynamic({ config: structuredClone(appJson) })), /分からない/);
  const wrong = { ...structuredClone(appJson), ios: { ...appJson.ios, bundleIdentifier: 'com.example.other' } };
  throws(() => withEnv({ TABIRATE_APP_VARIANT: 'dev-isolated' }, () => dynamic({ config: wrong })), /想定と違う/);
  // 空の値は印なしと同じ
  equal(withEnv({ TABIRATE_APP_VARIANT: '' }, () => dynamic({ config: structuredClone(appJson) })).ios.bundleIdentifier, 'com.estep.travelratecamera');
});

test('開発サーバーの起動の script は development-isolated と同じ env で expo start --dev-client を起動する', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  equal(pkg.scripts['start:dev-isolated'], 'node scripts/start-dev-isolated.mjs');
  const script = readFileSync('scripts/start-dev-isolated.mjs', 'utf8');
  ok(script.includes("TABIRATE_APP_VARIANT: 'dev-isolated'") && script.includes("TABIRATE_IOS_LANGUAGE_MENU: '1'"));
  ok(script.includes("['expo', 'start', '--dev-client'"));
});
