/**
 * 開いている時に届くリンクは、下タブをいちばん下にする直しの前と同じ（`tabs-bottom.test.mjs` が 2 分に収まるように分けた）。
 */
import { afterEach, test } from 'node:test';

import { device } from '../../tools/test-helpers/expo-router-app.mjs';
import {
  app,
  link,
  answer,
  sameAsBefore,
  ROOT_PATHS,
  close,
  reset,
} from '../../tools/test-helpers/tabs-bottom-app.mjs';

afterEach(async () => {
  await close();
  reset();
});

test('開いている時に届くリンクは、直す前と同じ（書きかけの有無・上の画面の有無）', async () => {
  for (const path of [...ROOT_PATHS, '/x/history', '/x/calendar', '/']) {
    for (const draft of [false, true]) {
      for (const above of [false, true]) {
        const steps = [() => app.press('tabs.records')];
        if (draft) steps.push(() => app.router('push', '/history/item-edit'));
        if (above) steps.push(() => app.router('push', '/help'));
        steps.push(() => link(path));
        steps.push(() => (device.alerts.length > 0 ? answer('destructive') : undefined));
        await sameAsBefore(null, steps, `${path} 書きかけ=${draft} 上=${above}`, { drafts: draft ? { '(tabs)/(records)/history/item-edit': { tab: true } } : {} });
      }
    }
  }
});
