import { readFileSync } from 'node:fs';
// 2 回目の検品の見本 620 行
export const SAMPLES = JSON.parse(readFileSync(new URL('../../design/gx19-review-samples-2-2026-12.json', import.meta.url), 'utf8'));
