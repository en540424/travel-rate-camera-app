/** 3 つの命令の出し方。終了コードは最初に 1 にし、problems が空の時だけ 0 にする */
export async function run(main, passText) {
  process.exitCode = 1;
  try {
    const { problems, notes, warnings = [] } = await main(process.argv.slice(2));
    for (const note of notes) console.log(note);
    if (problems.length === 0) {
      console.log(passText);
      if (warnings.length > 0) console.log(['', '!!!!!!!! 注意 !!!!!!!!', ...warnings, '!!!!!!!!!!!!!!!!!!!!!!'].join('\n'));
      process.exitCode = 0;
    } else {
      console.log('不合格（審査に出さない）：');
      for (const p of problems) console.log(`- ${p}`);
    }
  } catch (e) {
    console.log(`不合格（審査に出さない）：検査できませんでした：${e.message}`);
  }
}
