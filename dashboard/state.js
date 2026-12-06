import { getAllPlays, getAllTracks } from '../lib/db.js';
import { summarize } from '../lib/stats.js';
import { getSettings } from '../lib/settings.js';

export const ctx = { plays: [], tracks: new Map(), summary: null, settings: { webTracking: true }, webState: null };
const listeners = new Set();
export const onRefresh = (fn) => listeners.add(fn);

export async function refresh() {
  ctx.plays = await getAllPlays();
  ctx.tracks = await getAllTracks();
  ctx.summary = summarize(ctx.plays, ctx.tracks);
  ctx.settings = await getSettings();
  ctx.webState = (await chrome.storage.local.get('webState')).webState || null;
  for (const fn of listeners) fn();
}
