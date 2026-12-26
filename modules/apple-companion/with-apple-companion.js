/**
 * AW-05：橋渡しの部品（`tabirate-apple-companion/`）を、印の在る Build にだけつなぐ config plugin（app.config.js の withAppleTargets から呼ぶ）。
 * `modules/` の直下に `expo-module.config.json` を置くと、Expo は印に関わらず全部の Build（本番を含む）へ入れる。それを避けるため 1 段深く置き、
 * Podfile の `use_expo_modules!` に探す場所として渡す（`searchPaths`。expo-modules-autolinking 56.0.13 の autolinking_manager.rb の `base_command_args`）。
 */
const { withPodfile } = require('expo/config-plugins');

const CALL = /^([ \t]*)use_expo_modules![ \t]*$/m;

/** Podfile の文を直す。呼び出しが 1 つに決まらない時は止める（黙って部品の無い Build を作らない） */
function addSearchPath(contents) {
  if ((contents.match(new RegExp(CALL.source, 'gm')) ?? []).length !== 1) throw new Error('Podfile の use_expo_modules! が想定と違う（modules/apple-companion/with-apple-companion.js）');
  return contents.replace(CALL, "$1use_expo_modules!(searchPaths: [File.expand_path('../modules/apple-companion', __dir__)])");
}

module.exports = (config) =>
  withPodfile(config, (c) => {
    c.modResults.contents = addSearchPath(c.modResults.contents);
    return c;
  });
module.exports.addSearchPath = addSearchPath;
