/** 組み立ての前の検査の本体（命令は check-build.mjs）。何も読まず・書かず、渡された物だけを見る。値は結果に入れない（名前だけ）。 */

export const PLUGIN = '@bacons/apple-targets';
const isOn = (value) => !['', '0', 'off'].includes(value);

/** `extends` をたどって 1 つにする（env は名前ごとに後の物が勝つ） */
function resolveProfile(build, name, seen = []) {
  if (!Object.hasOwn(build, name) || seen.includes(name)) return null;
  const { extends: base, ...own } = build[name];
  if (base === undefined) return own;
  const parent = resolveProfile(build, base, [...seen, name]);
  return parent && { ...parent, ...own, env: { ...parent.env, ...own.env } };
}

/** `environment` を書かない profile の、EAS の既定（docs.expo.dev/eas/environment-variables/usage） */
const environmentOf = (p) => p.environment ?? (p.distribution === 'store' ? 'production' : p.developmentClient ? 'development' : 'preview');

export function checkBuild({ profile, eas, scope, git, shellNames, envNames, lock, installed }) {
  const problems = [];
  const notes = [];
  const done = () => ({ problems, notes });

  const status = git(['status', '--porcelain', '--untracked-files=all']);
  const head = git(['rev-parse', 'HEAD']);
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (!status.ok || !head.ok || !branch.ok) problems.push('git の状態が読めません');
  else {
    const dirty = status.out.split('\n').filter(Boolean).length;
    if (dirty > 0) problems.push(`保存していない変更が ${dirty} 件あります（commit してから流し直す）`);
    notes.push(`branch：${branch.out.trim()}／commit：${head.out.trim()}（組み立ての記録に残す）`);
    const pushed = git(['branch', '-r', '--contains', 'HEAD']);
    if (!pushed.ok || pushed.out.trim() === '') notes.push('注意：この commit は、まだ push されていません（手元の origin の記録で見ている）');
  }

  const rule = typeof profile === 'string' && Object.hasOwn(scope.profiles, profile) ? scope.profiles[profile] : null;
  const resolved = rule && resolveProfile(eas.build ?? {}, profile);
  if (!rule || !resolved) {
    problems.push(`profile が一覧か eas.json にありません（一覧：${Object.keys(scope.profiles).join('、')}）`);
    return done();
  }
  notes.push(`${rule.use}：${profile}`);

  if (resolved.distribution !== rule.distribution) problems.push('配り方（distribution）が一覧と違います');
  const known = new Set([...scope.neverOnExpoDev, ...rule.marks]);
  for (const [name, value] of Object.entries(resolved.env ?? {})) {
    if (!known.has(name)) problems.push(`eas.json に、一覧に無い変数があります：${name}`);
    else if (isOn(value) && !rule.marks.includes(name)) problems.push(`この profile に入れてはいけない印が入っています：${name}`);
  }
  for (const name of rule.marks) if (!isOn(resolved.env?.[name] ?? '')) problems.push(`この profile に要る印がありません：${name}`);
  // 手元に残った印は、eas が手元で設定を読む時に混ざる
  for (const name of shellNames) if (/^(?:TABIRATE_|EXPO_PUBLIC_)/.test(name)) problems.push(`手元の環境変数に、印が残っています：${name}（新しい画面で流し直す）`);

  if (environmentOf(resolved) !== rule.expoDev) problems.push('expo.dev の環境（environment）が一覧と違います');
  const wanted = scope.expoDevNames[rule.expoDev];
  if (!Array.isArray(wanted)) problems.push(`未記入：expo.dev の ${rule.expoDev} に置く変数の一覧（scripts/build-prep/build-scope.json の expoDevNames）`);
  if (typeof envNames !== 'string') problems.push(`--env-names がありません（expo.dev の ${rule.expoDev} に今在る変数の、名前だけを 1 行に 1 つ書いたファイル）`);
  else {
    const names = envNames.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (names.some((name) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))) problems.push('--env-names のファイルが、名前だけの一覧ではありません（中身は表示しない。値を消して作り直す）');
    else {
      for (const name of names) {
        if (scope.neverOnExpoDev.includes(name)) problems.push(`expo.dev に置いてはいけない変数があります：${name}`);
        else if (Array.isArray(wanted) && !wanted.includes(name)) problems.push(`expo.dev に、一覧に無い変数があります：${name}`);
      }
      for (const name of wanted ?? []) if (!names.includes(name)) problems.push(`expo.dev に、要る変数がありません：${name}`);
    }
  }

  if (rule.marks.includes('TABIRATE_APPLE_COMPANION')) {
    const version = lock.packages?.[`node_modules/${PLUGIN}`]?.version;
    if (!version || installed !== version) problems.push(`${PLUGIN} が lock と同じ版で入っていません（組み立て用の作業フォルダーで npm ci。ほかと共有の node_modules では作らない）`);
  }
  if (rule.use === '公開用') notes.push('公開用は、npm run check:release も合格している事');
  else notes.push('検証用：配るのは内部の人だけ。使い終えたら期限切れにする。審査に出さない');
  return done();
}
