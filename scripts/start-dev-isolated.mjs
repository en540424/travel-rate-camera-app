// 既存のアプリと並べて入れる開発専用のアプリ（旅レートカメラ DEV・com.estep.travelratecamera.dev）用の開発サーバー。
// eas.json の development-isolated と同じ env で app.config.js を解決してから `expo start --dev-client` を起動する
// （Expo の文書「Configure multiple app variants」の「Run development server」）。追加の引数（--tunnel 等）はそのまま渡す。
// QR の scheme は DEV 版だけが持つ `travelratecameraappdev` にする（既定の `exp+travel-rate-camera-app` は正式版の Build も持つため、
// QR がどちらのアプリで開くか決まらない＝独立監査 S3）。shell を使わず node で Expo の CLI を直接起動する（引数が分かれない）
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const cli = require.resolve('expo/bin/cli');
const env = { ...process.env, TABIRATE_APP_VARIANT: 'dev-isolated', TABIRATE_IOS_LANGUAGE_MENU: '1' };
const args = [cli, 'start', '--dev-client', '--scheme', 'travelratecameraappdev', ...process.argv.slice(2)];
const child = spawn(process.execPath, args, { stdio: 'inherit', env });
child.on('exit', (code) => process.exit(code ?? 1));
