/** 3 つの命令の出し方（出す先 `print` は命令が渡す）。終了コードは最初に 1 にし、problems が空の時だけ 0 にする */
export async function run(main, passText, print) {
  process.exitCode = 1;
  try {
    const { problems, notes, warnings = [] } = await main(process.argv.slice(2));
    for (const note of notes) print(note);
    if (problems.length === 0) {
      print(passText);
      if (warnings.length > 0) print(['', '!!!!!!!! 注意 !!!!!!!!', ...warnings, '!!!!!!!!!!!!!!!!!!!!!!'].join('\n'));
      process.exitCode = 0;
    } else {
      print('不合格（審査に出さない）：');
      for (const p of problems) print(`- ${p}`);
    }
  } catch (e) {
    print(`不合格（審査に出さない）：検査できませんでした：${e.message}`);
  }
}
