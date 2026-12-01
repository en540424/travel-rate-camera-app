// 既存のアプリと並べて入れる開発専用のアプリ（旅レートカメラ DEV・com.estep.travelratecamera.dev）用の開発サーバー。
// eas.json の development-isolated と同じ env で app.config.js を解決してから `expo start --dev-client` を起動する
// （Expo の文書「Configure multiple app variants」の「Run development server」）。追加の引数（--tunnel 等）はそのまま渡す。
import { spawn } from 'node:child_process';

const env = { ...process.env, TABIRATE_APP_VARIANT: 'dev-isolated', TABIRATE_IOS_LANGUAGE_MENU: '1' };
const child = spawn('npx', ['expo', 'start', '--dev-client', ...process.argv.slice(2)], { stdio: 'inherit', env, shell: true });
child.on('exit', (code) => process.exit(code ?? 1));
