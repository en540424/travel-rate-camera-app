import { readFileSync } from 'node:fs';
// 1 回目の検品の見本 891 行（直しに使った）
export const SAMPLES = JSON.parse(readFileSync(new URL('../../src/utils/price-reading-samples.json', import.meta.url), 'utf8'));
