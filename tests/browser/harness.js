import * as db from '../../lib/db.js';
import { importFiles } from '../../lib/importer.js';
import { handle, cleanupLegacy } from '../../background.js';
import { makePlayId } from '../../lib/dedupe.js';
import { summarize } from '../../lib/stats.js';
import { readNowPlaying, createSessionTracker, diagnose } from '../../lib/webtrack.js';

window.__bg = handle;
const results = [];
const assert = (c, m) => { if (!c) throw new Error(`Assertion failed: ${m}`); };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const t = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, err: e.stack || String(e) }); } };
const reset = async () => { chrome.__reset(); await db.clearAll(); };
const SP = 'https://open.spotify.com/';

async function run() {
  db._useDatabaseName('sli-test-' + Date.now());

  await t('no network is ever used by the extension code', async () => {
    let calls = 0; const real = window.fetch; window.fetch = (...a) => { calls++; return real(...a); };
    await reset(); await window.__bg({ type: 'GET_STATUS' }, { id: 'testid' });
    window.fetch = real; eq(calls, 0, 'fetch calls');
  });

  await t('database: add, dedupe, persist across reconnect', async () => {
    await reset();
    const p = (id, ts, src = 'web', ms = null) => ({ id: makePlayId(id, ts), trackId: id, trackName: id, artists: ['A'], albumName: 'X', ts, msPlayed: ms, msKind: ms == null ? 'unknown' : 'reported', trackDurationMs: 1000, source: src });
    eq(await db.addPlays([p('a', 1000000), p('a', 1000000), p('b', 2000000)]), { added: 2, duplicates: 1, upgraded: 0 }, 'first add');
    eq(await db.addPlays([p('a', 1000000), p('a', 5000000)]), { added: 1, duplicates: 1, upgraded: 0 }, 'second add');
    eq(await db.addPlays([p('b', 2002000, 'import', 150000)]), { added: 0, duplicates: 1, upgraded: 1 }, 'cross-source near duplicate upgrades record');
    db.closeDB();
    const plays = await db.getAllPlays();
    eq(plays.length, 3, 'count after reopen'); eq(plays.find((x) => x.trackId === 'b').msPlayed, 150000, 'upgrade persisted');
  });

  await t('importer: multi-file import, re-import is idempotent, web overlap merged', async () => {
    await reset();
    const rows = (n, off = 0) => Array.from({ length: n }, (_, i) => ({ ts: new Date(Date.UTC(2020, 0, 1) + (i + off) * 600000).toISOString(), ms_played: 180000, master_metadata_track_name: 'Song ' + (i % 25), master_metadata_album_artist_name: 'Artist ' + (i % 5), master_metadata_album_album_name: 'Album', spotify_track_uri: 'spotify:track:T' + (i % 25), reason_end: 'trackdone', platform: 'web' }));
    const f1 = new File([JSON.stringify([...rows(600), { ts: '2020-02-01T00:00:00Z', ms_played: 9e5, master_metadata_track_name: null, episode_name: 'Pod' }, { ts: '2020-02-01T00:10:00Z', ms_played: 4000, master_metadata_track_name: 'skip', master_metadata_album_artist_name: 'A', spotify_track_uri: 'spotify:track:S' }])], 'Streaming_History_Audio_2020_0.json');
    const f2 = new File([JSON.stringify(rows(300, 600))], 'Streaming_History_Audio_2020_1.json');
    let r = await importFiles([f1, f2, new File(['not json'], 'broken.json')], {});
    eq([r.added, r.duplicates, r.podcasts, r.belowThreshold, r.files, r.errors.length], [900, 0, 1, 1, 2, 1], 'first import');
    r = await importFiles([f1, f2], {}); eq([r.added, r.duplicates], [0, 900], 're-import adds nothing');
    const ts = Date.UTC(2020, 0, 1) + 5 * 600000 + 2500;
    const web = { id: makePlayId('T5', ts), trackId: 'T5', trackName: 'Song 5', artists: ['Artist 0'], albumName: null, ts, msPlayed: 179000, msKind: 'observed', trackDurationMs: 200000, source: 'web' };
    eq((await db.addPlays([web])).added, 0, 'web play overlapping imported history is not double counted');
    const s = summarize(await db.getAllPlays(), await db.getAllTracks());
    eq([s.totalPlays, s.uniqueTracks, s.uniqueArtists, s.rankedTracks[0].plays], [900, 25, 5, 36], 'summary');
    await db.addPlays([{ ...web, id: makePlayId('T1', Date.UTC(2020, 0, 1, 1)), trackId: 'T1', ts: Date.UTC(2020, 0, 1, 1) }]);
    r = await importFiles([new File([JSON.stringify(rows(1000, 2000))], 'later.json')], { onlyBeforeFirstLive: true });
    assert(r.afterLiveSkipped > 0 || r.added === 0, 'plays after first browser play skipped when requested');
  });

  await t('backup: export, wipe, restore (replace and merge), invalid file rejected', async () => {
    await reset();
    const mk = (i) => ({ id: makePlayId('T' + (i % 7), 1e12 + i * 1e6), trackId: 'T' + (i % 7), trackName: 'S' + (i % 7), artists: ['A'], albumName: 'B', ts: 1e12 + i * 1e6, msPlayed: 1000 * i, msKind: 'reported', trackDurationMs: null, source: 'import' });
    await db.addPlays(Array.from({ length: 50 }, (_, i) => mk(i)));
    await db.putTracks([{ id: 'T1', name: 'S1', artists: [{ name: 'A' }], artworkUrl: 'u', enriched: true }]);
    await db.setMeta('importLog', [{ at: 1, files: ['a'], added: 50, duplicates: 0 }]);
    const backup = JSON.parse(JSON.stringify(await db.exportAll()));
    await db.clearAll(); eq(await db.countPlays(), 0, 'wiped');
    let r = await db.restoreAll(backup, 'replace'); eq(r.added, 50, 'replace restore');
    eq((await db.getAllTracks()).get('T1').artworkUrl, 'u', 'tracks restored'); eq((await db.getMeta('importLog')).length, 1, 'meta restored');
    r = await db.restoreAll(backup, 'merge'); eq([r.added, r.duplicates], [0, 50], 'merge skips duplicates');
    let err = ''; try { await db.restoreAll({ format: 'other' }, 'merge'); } catch (e) { err = e.message; }
    assert(/backup/i.test(err), 'invalid backup rejected');
  });

  await t('web tracking: reads a now-playing bar fixture and records a play via the background handler', async () => {
    await reset();
    const host = document.createElement('div');
    host.innerHTML = `<footer data-testid="now-playing-bar"><div data-testid="now-playing-widget">
      <img data-testid="cover-art-image" src="https://i.scdn.co/image/abc">
      <a data-testid="context-item-link" href="/track/4uLU6hMCjMI75M1A2tKUQC">Never Gonna Give You Up</a>
      <span data-testid="context-item-info-subtitles"><a data-testid="context-item-info-artist" href="/artist/0gxyHStUsqpMadRV0Di1Qt">Rick Astley</a></span></div>
      <div data-testid="playback-position">1:05</div><div data-testid="playback-duration">3:33</div></footer>`;
    document.body.appendChild(host);
    const np = readNowPlaying(document);
    eq([np.trackId, np.name, np.artists, np.positionMs, np.durationMs], ['4uLU6hMCjMI75M1A2tKUQC', 'Never Gonna Give You Up', ['Rick Astley'], 65000, 213000], 'parsed');
    host.remove(); eq(readNowPlaying(document), null, 'null when no player bar');
    const tr = createSessionTracker({ minMs: 30000 }); let now = Date.now() - 60000; const evs = [];
    tr.update({ ...np, positionMs: 0 }, now);
    for (let p = 1000; p <= 45000; p += 1000) { now += 1000; evs.push(...tr.update({ ...np, positionMs: p }, now)); }
    evs.push(...tr.flush(now));
    eq([evs.length, evs[0].msPlayed], [1, 45000], 'one finished session');
    const send = (event, url = SP) => window.__bg({ type: 'WEB_PLAY', event }, { id: 'testid', url });
    eq((await send(evs[0])).added, 1, 'stored'); eq((await send(evs[0])).added, 0, 'double delivery not double counted');
    eq((await send(evs[0], 'https://evil.example/')).ok, false, 'foreign page rejected');
    eq((await send({ ...evs[0], msPlayed: 5 })).ok, false, 'invalid event rejected');
    const p = (await db.getAllPlays())[0];
    eq([p.source, p.msKind, p.msPlayed, p.trackName], ['web', 'observed', 45000, 'Never Gonna Give You Up'], 'stored play');
    eq((await db.getAllTracks()).get('4uLU6hMCjMI75M1A2tKUQC').artworkUrl, 'https://i.scdn.co/image/abc', 'artwork kept');
    const imp = { ...p, id: makePlayId(p.trackId, p.ts + 1500), ts: p.ts + 1500, source: 'import', msPlayed: 45200, msKind: 'reported' };
    eq((await db.addPlays([imp])).added, 0, 'export overlap deduplicated');
  });

  await t('background messaging: heartbeat, status, foreign extension ignored, legacy cleanup', async () => {
    await reset();
    const call = (msg, senderId = 'testid', url = SP) => new Promise((resolve) => { const keep = window.__onMessage(msg, { id: senderId, url }, resolve); if (keep === false) resolve('IGNORED'); });
    eq(await call({ type: 'GET_STATUS' }, 'evil'), 'IGNORED', 'foreign extension ignored');
    eq((await call({ type: 'NOPE' })).ok, false, 'unknown type');
    eq((await call({ type: 'WEB_HEARTBEAT', nowPlaying: { name: 'X', artists: ['Y'] } })).ok, true, 'heartbeat');
    eq((await call({ type: 'GET_STATUS' })).webState.nowPlaying.name, 'X', 'status shows now playing');
    eq((await call({ type: 'WEB_HEARTBEAT', nowPlaying: null }, 'testid', 'https://evil.example/')).ok, false, 'heartbeat from foreign page rejected');
    await chrome.storage.local.set({ auth: { refreshToken: 'old' }, tracker: { x: 1 }, settings: { clientId: 'abc', pollMinutes: 1, webTracking: true } });
    await cleanupLegacy();
    eq(Object.keys(chrome.storage.local.data).filter((k) => ['auth', 'tracker'].includes(k)), [], 'old tokens removed');
    eq(chrome.storage.local.data.settings, { webTracking: true }, 'old API settings removed');
  });

  await t('reader fallbacks: no data-testid markers, media session metadata, plain clock texts', async () => {
    const host = document.createElement('div');
    host.innerHTML = `<footer><div><span>Some Song</span></div><div><span>0:42</span><div role="progressbar"></div><span>4:10</span></div></footer>`;
    document.body.appendChild(host);
    const nav = { mediaSession: { metadata: { title: 'Some Song', artist: 'Some Artist', album: 'Some Album', artwork: [{ src: 'https://i.scdn.co/image/small' }, { src: 'https://i.scdn.co/image/big' }] } } };
    const np = readNowPlaying(document, nav);
    eq([np.name, np.artists, np.albumName, np.positionMs, np.durationMs, np.via, np.artworkUrl], ['Some Song', ['Some Artist'], 'Some Album', 42000, 250000, 'mediaSession', 'https://i.scdn.co/image/big'], 'fallback parse');
    assert(np.trackId.startsWith('name:'), 'synthetic id when no track link');
    const d = diagnose(document, nav); eq([d.bar, d.name, d.pos, d.media], [true, true, true, true], 'diagnose');
    host.remove();
    eq(diagnose(document, { }).bar, false, 'diagnose reports missing bar');
  });

  await t('content script (generated file) runs end to end: heartbeat, diagnostics, 40 s play stored with album', async () => {
    await reset();
    const code = await (await fetch('/content/spotify-web.js')).text();
    const sent = []; let nowMs = Date.now() - 120000, tickFn = null, clearedCount = 0;
    const realSend = chrome.runtime.sendMessage;
    chrome.runtime.sendMessage = async (m) => { sent.push(m); return window.__bg(m, { id: 'testid', url: SP }); };
    const realNow = Date.now, realSI = window.setInterval, realCI = window.clearInterval;
    Date.now = () => nowMs; window.setInterval = (fn) => { tickFn = fn; return 1; }; window.clearInterval = () => { clearedCount++; };
    delete window.__sliWebTracker;
    const host = document.createElement('div');
    host.innerHTML = `<footer data-testid="now-playing-bar"><div data-testid="now-playing-widget"><img data-testid="cover-art-image" src="https://i.scdn.co/image/z">
      <a data-testid="context-item-link" href="/track/5ChkMS8OtdzJeqyybCc9R5">Billie Jean</a><a data-testid="context-item-info-artist" href="/artist/3fMbdgg4jU18AjLCKBhRSm">Michael Jackson</a></div>
      <div data-testid="playback-position" id="pos">0:00</div><div data-testid="playback-duration">4:54</div></footer>`;
    document.body.appendChild(host);
    const nav = navigator; Object.defineProperty(navigator, 'mediaSession', { value: { metadata: { title: 'Billie Jean', artist: 'Michael Jackson', album: 'Thriller', artwork: [] } }, configurable: true });
    new Function(code)();
    try {
      assert(typeof tickFn === 'function', 'script started its timer');
      for (let sec = 0; sec <= 40; sec++) { nowMs += 1000; document.getElementById('pos').textContent = `0:${String(sec).padStart(2, '0')}`; tickFn(); }
      document.getElementById('pos').textContent = '0:00'; host.querySelector('[data-testid="context-item-link"]').textContent = 'Next'; host.querySelector('[data-testid="context-item-link"]').setAttribute('href', '/track/AAAAAAAAAAAAAAAAAAAAAA');
      nowMs += 1000; tickFn();
      await new Promise((r) => setTimeout(r, 50));
      const hb = sent.find((m) => m.type === 'WEB_HEARTBEAT');
      assert(hb && hb.diag.bar && hb.diag.name && hb.diag.pos, 'heartbeat with diagnostics');
      const plays = await db.getAllPlays();
      eq(plays.length, 1, 'one play recorded'); eq([plays[0].trackName, plays[0].albumName, plays[0].source], ['Billie Jean', 'Thriller', 'web'], 'play fields');
      assert(plays[0].msPlayed >= 39000 && plays[0].msPlayed <= 41000, 'measured about 40 s, got ' + plays[0].msPlayed);
      assert(chrome.storage.local.data.webState.diag.bar === true, 'diag stored for the popup');
    } finally {
      Date.now = realNow; window.setInterval = realSI; window.clearInterval = realCI; chrome.runtime.sendMessage = realSend; host.remove(); delete navigator.mediaSession; delete window.__sliWebTracker;
    }
  });
  return results;
}
window.runAll = run;

// deterministic seed for the dashboard smoke test
window.seed = async () => {
  db._useDatabaseName('sli-db'); // the name the real pages use
  await reset();
  let s = 42; const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const artists = ['Aurora Vale', 'The Night Owls', 'Mira Sol', 'Kite & Co', 'Brass Theory', 'Lumen', 'Echo Harbor', 'Pale Fire', 'Nova Lane', 'Ruby Static'];
  const col = (i) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'><rect width='64' height='64' fill='hsl(${i * 47 % 360},55%,40%)'/><circle cx='32' cy='32' r='14' fill='rgba(0,0,0,.35)'/></svg>`)}`;
  const tracks = Array.from({ length: 60 }, (_, i) => ({ id: 'TR' + i, name: `Track ${String.fromCharCode(65 + (i % 26))}${i}`, artists: [{ id: null, name: artists[i % 10] }], albumName: `Album ${Math.floor(i / 4)}`, artworkUrl: col(i), releaseDate: `20${10 + (i % 15)}-0${1 + (i % 9)}-15`, durationMs: 150000 + i * 3000, url: 'https://open.spotify.com/track/TR' + i, popularity: null, enriched: i % 3 !== 0, source: 'spotify' }));
  await db.putTracks(tracks);
  const counts = new Map(), plays = [], start = Date.UTC(2023, 0, 1), end = Date.now() - 3600000;
  for (let i = 0; i < 5200; i++) {
    const w = Math.floor(Math.pow(rnd(), 2.2) * 60); // skewed toward low ids
    const ts = Math.floor(start + rnd() * (end - start));
    const live = ts > Date.UTC(2026, 6, 1), known = !live || rnd() > 0.5;
    const tr = tracks[w];
    const id = makePlayId(tr.id, ts);
    plays.push({ id, trackId: tr.id, trackName: tr.name, artists: [tr.artists[0].name], albumName: tr.albumName, ts, msPlayed: known ? tr.durationMs - Math.floor(rnd() * 40000) : null, msKind: known ? (live ? 'observed' : 'reported') : 'unknown', trackDurationMs: live ? tr.durationMs : null, source: live ? 'live' : 'import' });
  }
  const r = await db.addPlays(plays);
  const all = await db.getAllPlays();
  for (const p of all) counts.set(p.trackName, (counts.get(p.trackName) || 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || 0).slice(0, 5).map(([name, plays]) => ({ name, plays }));
  return { total: all.length, added: r.added, top };
};
window.countNow = () => db.countPlays();
window.harnessReady = true;
