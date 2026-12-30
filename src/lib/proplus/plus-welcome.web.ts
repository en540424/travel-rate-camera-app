/** Web は Pro+ の案内を自動では出さない（`/proplus/welcome` を直に開けば見える）。 */
import { createPlusWelcomeStore } from './plus-welcome-core';

export const plusWelcomeStore = createPlusWelcomeStore(null);
