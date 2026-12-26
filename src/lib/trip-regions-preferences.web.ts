/**
 * Web 版の「行く国・地域」の置き場。旅行の行と同じく `localStorage` に置く（読み込み直しで消えない）。
 */
import { createTripRegionsStore, TRIP_REGIONS_STORAGE_KEY } from '@/lib/trip-regions-core';

const WEB_KEY = `travelrate:${TRIP_REGIONS_STORAGE_KEY}`;

export const tripRegionsStore = createTripRegionsStore({
  get: async () => localStorage.getItem(WEB_KEY),
  set: async (value) => localStorage.setItem(WEB_KEY, value),
  remove: async () => localStorage.removeItem(WEB_KEY),
});
