import test from 'node:test';
import { createSessionTracker, buildWebRecords, parseClock } from '../lib/webtrack.js';
const samp = (pos, id = 'abcdefghij1', extra = {}) => ({ trackId: id, name: 'S', artists: ['A'], positionMs: pos, durationMs: 200000, artworkUrl: null, ...extra });
import assert from 'node:assert/strict';
import { partitionNew, makePlayId } from '../lib/dedupe.js';
import { normalizeRow, parseHistory } from '../lib/importer.js';
import * as S from '../lib/stats.js';
import { playsToCsv } from '../lib/export.js';
import { b64url, sha256, randomString, syntheticTrackId } from '../lib/util.js';
import { mergeTrack } from '../lib/db.js';

const play = (trackId, ts, source = 'live', msPlayed = null) => ({ id: makePlayId(trackId, ts), trackId, trackName: trackId, artists: ['A'], albumName: 'Al', ts, msPlayed, msKind: msPlayed == null ? 'unknown' : 'reported', trackDurationMs: 200000, source });

test('dedupe: same event polled repeatedly is counted once', () => {
  const p = play('t1', 1_700_000_000_123);
  const first = partitionNew([p], new Map());
  assert.equal(first.fresh.length, 1);
  const existing = new Map([['t1', [{ id: p.id, ts: p.ts, source: 'live', msPlayed: null }]]]);
  const second = partitionNew([{ ...p }, { ...p }], existing);
  assert.equal(second.fresh.length, 0); assert.equal(second.dups.length, 2);
});
test('dedupe: duplicates inside one batch', () => {
  const p = play('t1', 1_700_000_000_000);
  assert.equal(partitionNew([p, { ...p }, play('t1', 1_700_000_300_000)]).fresh.length, 2);
});
test('dedupe: import vs live within 5s is one event; far apart are two; same track repeated is kept', () => {
  const live = play('t1', 1_700_000_000_400, 'live', null);
  const existing = new Map([['t1', [{ id: live.id, ts: live.ts, source: 'live', msPlayed: null }]]]);
  const imp = play('t1', 1_700_000_002_000, 'import', 187000);
  const r = partitionNew([imp, play('t1', 1_700_000_400_000, 'import', 180000)], existing);
  assert.equal(r.fresh.length, 1); assert.equal(r.dups.length, 1);
  assert.deepEqual(r.upgrades, [{ id: live.id, msPlayed: 187000, msKind: 'reported' }]);
});

test('importer: extended format, podcasts, short streams, no-URI rows', () => {
  const rows = [
    { ts: '2021-03-04T12:34:56Z', ms_played: 200000, master_metadata_track_name: 'Song', master_metadata_album_artist_name: 'Artist', master_metadata_album_album_name: 'Album', spotify_track_uri: 'spotify:track:abc123', reason_end: 'trackdone' },
    { ts: '2021-03-04T12:40:00Z', ms_played: 5000, master_metadata_track_name: 'Skipped', master_metadata_album_artist_name: 'Artist', spotify_track_uri: 'spotify:track:zzz' },
    { ts: '2021-03-04T13:00:00Z', ms_played: 900000, master_metadata_track_name: null, episode_name: 'Pod ep', spotify_episode_uri: 'spotify:episode:e1' },
    { ts: '2021-03-04T14:00:00Z', ms_played: 100000, master_metadata_track_name: 'Local', master_metadata_album_artist_name: 'Me', spotify_track_uri: null },
    { ts: 'garbage', ms_played: 1, master_metadata_track_name: 'x', master_metadata_album_artist_name: 'y' },
    { endTime: '2019-01-02 03:04', artistName: 'Old Artist', trackName: 'Old Song', msPlayed: 60000 }
  ];
  const r = parseHistory(JSON.stringify(rows));
  assert.deepEqual(r.stats, { rows: 6, imported: 3, podcasts: 1, belowThreshold: 1, invalid: 1, noUri: 2 });
  const song = r.plays.find((p) => p.trackName === 'Song');
  assert.equal(song.trackId, 'abc123'); assert.equal(song.ts, Date.parse('2021-03-04T12:34:56Z')); assert.equal(song.msPlayed, 200000); assert.equal(song.source, 'import');
  assert.equal(r.plays.find((p) => p.trackName === 'Old Song').ts, Date.parse('2019-01-02T03:04:00Z'));
  assert.equal(r.plays.find((p) => p.trackName === 'Local').trackId, syntheticTrackId('Me', 'Local'));
  assert.throws(() => parseHistory('{"a":1}'), /array/); assert.throws(() => parseHistory('nope'), /JSON/);
  assert.equal(normalizeRow(null).status, 'invalid');
});

test('stats: ranking, time accounting keeps confirmed and estimated apart', () => {
  const plays = [
    play('a', 1000, 'import', 100), play('a', 2000, 'import', 100), play('b', 3000, 'live', null), play('b', 4000, 'live', null), play('b', 5000, 'live', null), play('c', 6000, 'import', 999999)
  ];
  const tracks = new Map();
  const s = S.summarize(plays, tracks);
  assert.equal(s.totalPlays, 6);
  assert.equal(s.rankedTracks[0].trackId, 'b'); assert.equal(s.rankedTracks[0].plays, 3);
  assert.equal(s.rankedTracks[0].c, 0); assert.equal(s.rankedTracks[0].e, 600000);
  assert.equal(s.confirmedMs, 200 + 999999); assert.equal(s.estimatedMs, 600000);
  assert.equal(s.uniqueTracks, 3); assert.equal(s.uniqueArtists, 1);
  assert.equal(S.dataQuality(plays).unknown, 3);
});
test('stats: periods use Monday weeks and local days', () => {
  const wed = new Date(2024, 5, 12, 15).getTime();
  assert.equal(new Date(S.startOfWeek(wed)).getDay(), 1);
  assert.equal(new Date(S.startOfWeek(new Date(2024, 5, 9, 10).getTime())).getDate(), 3); // Sunday -> previous Monday
  const plays = [play('a', wed), play('a', wed + 3600000), play('b', S.addDays(wed, 10))];
  assert.equal(S.periodSummary(plays, new Map(), S.startOfDay(wed), S.addDays(S.startOfDay(wed), 1)).plays, 2);
  assert.equal(S.monthlySeries(plays, new Map(), 2024)[5].plays, 3);
});
test('stats: search filters', () => {
  const plays = [{ ...play('a', 10), trackName: 'Hello', artists: ['Adele'], albumName: '25' }, { ...play('b', 20), trackName: 'Other', artists: ['X'], albumName: 'Y' }];
  assert.equal(S.searchHistory(plays, new Map(), { q: 'adele' }).length, 1);
  assert.equal(S.searchHistory(plays, new Map(), { album: 'y' }).length, 1);
  assert.equal(S.searchHistory(plays, new Map(), { from: 15 }).length, 1);
});

test('csv export escapes quotes, commas and neutralises spreadsheet formulas', () => {
  const p = { ...play('t', 1700000000000, 'import', 1000), trackName: '=HYPERLINK("x")', artists: ['A, B'], albumName: 'He said "hi"' };
  const csv = playsToCsv([p], new Map());
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/); assert.match(csv, /"A, B"/); assert.match(csv, /"He said ""hi"""/);
  assert.equal(csv.split('\r\n')[0].split(',')[0], 'played_at_iso');
});
test('track merge never replaces enriched data with nulls', () => {
  const e = { id: 't', name: 'N', artworkUrl: 'u', enriched: true };
  assert.equal(mergeTrack(e, { id: 't', name: 'N', artworkUrl: null, enriched: false }).artworkUrl, 'u');
  assert.equal(mergeTrack({ id: 't', name: 'N', enriched: false }, e).artworkUrl, 'u');
});
test('web: parseClock', () => { assert.equal(parseClock('1:23'), 83000); assert.equal(parseClock('1:02:03'), 3723000); assert.equal(parseClock('x'), null); });
test('web: measures real listening, ignores pauses and seeks', () => {
  const tr = createSessionTracker({ minMs: 30000 });
  let now = 1_000_000, ev = [];
  const tick = (pos) => { now += 1000; ev.push(...tr.update(samp(pos), now)); };
  tr.update(samp(0), now);
  for (let p = 1000; p <= 20000; p += 1000) tick(p);          // 20 s played
  for (let i = 0; i < 30; i++) tick(20000);                    // paused 30 s
  tick(120000);                                                // seek forward: not counted
  for (let p = 121000; p <= 140000; p += 1000) tick(p);        // 20 more seconds
  ev.push(...tr.update(samp(0, 'zzzzzzzzzz2'), now + 1000));   // skip to another track
  assert.equal(ev.length, 1); assert.equal(ev[0].msPlayed, 40000); // 20 s + 20 s; pause and seek not counted
});
test('web: skips under 30 s are not plays; repeat of same track is a new play', () => {
  const tr = createSessionTracker({ minMs: 30000 });
  let now = 0, ev = []; tr.update(samp(0), now);
  for (let p = 1000; p <= 10000; p += 1000) { now += 1000; ev.push(...tr.update(samp(p), now)); }
  ev.push(...tr.update(null, now + 1000)); assert.equal(ev.length, 0);
  const t2 = createSessionTracker({ minMs: 30000 }); now = 0; ev = []; t2.update(samp(175000), now);
  for (let p = 176000; p <= 200000; p += 1000) { now += 1000; ev.push(...t2.update(samp(p), now)); }
  for (let p = 0; p <= 40000; p += 1000) { now += 1000; ev.push(...t2.update(samp(p), now)); }
  ev.push(...t2.flush(now)); // first pass was only 25 s (dropped); the replay counts
  assert.equal(ev.length, 1); assert.ok(ev[0].msPlayed >= 39000);
});
test('web: event validation rejects junk and foreign artwork hosts', () => {
  const good = { trackId: 'abcdefghij1', name: 'N', artists: ['A'], artworkUrl: 'https://i.scdn.co/image/x', durationMs: 1000, msPlayed: 45000, ts: Date.now() - 1000 };
  const r = buildWebRecords(good); assert.equal(r.play.source, 'web'); assert.equal(r.play.msKind, 'observed'); assert.equal(r.track.artworkUrl, 'https://i.scdn.co/image/x');
  assert.equal(buildWebRecords({ ...good, artworkUrl: 'https://evil.example/x.png' }).track.artworkUrl, null);
  for (const bad of [null, { ...good, trackId: '<script>' }, { ...good, msPlayed: 10 }, { ...good, ts: Date.now() + 9e9 }, { ...good, artists: 'x' }]) assert.equal(buildWebRecords(bad), null);
});

import fs from 'node:fs';
test('generated content script is up to date with lib/webreader.js', async () => {
  const before = fs.readFileSync(new URL('../content/spotify-web.js', import.meta.url), 'utf8');
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, [new URL('../tools/build-content.mjs', import.meta.url).pathname]);
  assert.equal(fs.readFileSync(new URL('../content/spotify-web.js', import.meta.url), 'utf8'), before);
  assert.ok(!/^\s*(import|export)\b/m.test(before), 'content script must be a classic script');
});
