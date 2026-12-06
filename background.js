// Service worker. It only receives finished listening sessions from the content
// script running on open.spotify.com and stores them locally. No network access.
import { buildWebRecords } from './lib/webtrack.js';
import { addPlays, putTracks } from './lib/db.js';

/** Removes leftovers of the older API-based edition (tokens, API settings). */
export async function cleanupLegacy() {
  await chrome.storage.local.remove(['auth', 'tracker']);
  try { await chrome.storage.session.remove('sliToken'); } catch { /* optional */ }
  const { settings } = await chrome.storage.local.get('settings');
  if (settings && ('clientId' in settings || 'pollMinutes' in settings || 'observeCurrentlyPlaying' in settings)) {
    await chrome.storage.local.set({ settings: { webTracking: settings.webTracking !== false } });
  }
  try { await chrome.action.setBadgeText({ text: '' }); } catch { /* not critical */ }
}

export async function handle(msg, sender) {
  const fromSpotify = !sender?.url || sender.url.startsWith('https://open.spotify.com/');
  switch (msg?.type) {
    case 'WEB_PLAY': {
      if (!fromSpotify) return { ok: false, error: 'bad sender' };
      const rec = buildWebRecords(msg.event);
      if (!rec) return { ok: false, error: 'invalid event' };
      await putTracks([rec.track]);
      const r = await addPlays([rec.play]);
      await chrome.storage.local.set({ webPlayTick: Date.now() });
      return { ok: true, ...r };
    }
    case 'WEB_HEARTBEAT': {
      if (!fromSpotify) return { ok: false, error: 'bad sender' };
      const np = msg.nowPlaying && typeof msg.nowPlaying.name === 'string'
        ? { name: msg.nowPlaying.name.slice(0, 200), artists: (msg.nowPlaying.artists || []).slice(0, 5).map((a) => String(a).slice(0, 100)) } : null;
      const d = msg.diag && typeof msg.diag === 'object' ? msg.diag : {};
      const diag = { bar: !!d.bar, media: !!d.media, name: !!d.name, pos: !!d.pos, dur: !!d.dur, via: String(d.via || '').slice(0, 20), error: d.error ? String(d.error).slice(0, 200) : null };
      await chrome.storage.local.set({ webState: { at: Date.now(), nowPlaying: np, diag } });
      return { ok: true };
    }
    case 'GET_STATUS': {
      const { webState } = await chrome.storage.local.get('webState');
      return { ok: true, webState: webState || null };
    }
    default: return { ok: false, error: `Unknown message type: ${msg?.type}` };
  }
}

chrome.runtime.onInstalled.addListener(() => { cleanupLegacy(); });
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false; // ignore other extensions
  handle(msg, sender).then(sendResponse).catch((e) => sendResponse({ ok: false, error: e.message }));
  return true;
});
