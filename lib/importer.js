// Importer for Spotify "Download your data" files.
// Supported: Streaming_History_Audio_*.json and endsong_*.json (extended history),
// plus the basic StreamingHistory*.json (artistName/trackName/endTime/msPlayed).
import { MIN_PLAY_MS } from './config.js';
import { makePlayId } from './dedupe.js';
import { addPlays, putTracks, getMeta, setMeta } from './db.js';
import { syntheticTrackId, spotifyTrackUrl } from './util.js';

/** Converts one export row to {status, play?, track?}. */
export function normalizeRow(row) {
  if (!row || typeof row !== 'object') return { status: 'invalid' };
  let ts, ms, name, artist, album, uri, extra = {};
  if ('master_metadata_track_name' in row || 'ts' in row) { // extended / endsong
    ts = Date.parse(row.ts);
    ms = row.ms_played;
    name = row.master_metadata_track_name;
    artist = row.master_metadata_album_artist_name;
    album = row.master_metadata_album_album_name;
    uri = row.spotify_track_uri;
    extra = { reasonEnd: row.reason_end ?? null, platform: row.platform ?? null };
    if (!name && (row.episode_name || row.spotify_episode_uri || row.audiobook_title)) return { status: 'podcast' };
  } else if ('trackName' in row) { // basic StreamingHistory
    ts = Date.parse(String(row.endTime || '').replace(' ', 'T') + (String(row.endTime || '').length === 16 ? ':00Z' : 'Z'));
    ms = row.msPlayed; name = row.trackName; artist = row.artistName; album = null; uri = null;
  } else return { status: 'invalid' };

  if (!Number.isFinite(ts) || typeof ms !== 'number' || ms < 0 || !name || !artist) return { status: 'invalid' };
  let trackId, hasUri = false;
  const m = typeof uri === 'string' && uri.match(/^spotify:track:([A-Za-z0-9]+)$/);
  if (m) { trackId = m[1]; hasUri = true; } else trackId = syntheticTrackId(artist, name);

  return {
    status: 'ok', hasUri,
    play: {
      id: makePlayId(trackId, ts), trackId, trackName: name, artists: [artist], albumName: album || null,
      ts, msPlayed: ms, msKind: 'reported', trackDurationMs: null, source: 'import', ...extra
    },
    track: { id: trackId, name, artists: [{ id: null, name: artist }], albumName: album || null, artworkUrl: null, url: spotifyTrackUrl(trackId), enriched: false, source: 'import' }
  };
}

export function parseHistory(text, { minMs = MIN_PLAY_MS } = {}) {
  let rows;
  try { rows = JSON.parse(text); } catch { throw new Error('File is not valid JSON.'); }
  if (!Array.isArray(rows)) throw new Error('Expected a JSON array of streaming records.');
  const out = { plays: [], tracks: new Map(), stats: { rows: rows.length, imported: 0, podcasts: 0, belowThreshold: 0, invalid: 0, noUri: 0 } };
  for (const row of rows) {
    const r = normalizeRow(row);
    if (r.status === 'podcast') { out.stats.podcasts++; continue; }
    if (r.status !== 'ok') { out.stats.invalid++; continue; }
    if (r.play.msPlayed < minMs) { out.stats.belowThreshold++; continue; }
    if (!r.hasUri) out.stats.noUri++;
    out.plays.push(r.play);
    out.tracks.set(r.track.id, r.track);
    out.stats.imported++;
  }
  return out;
}

/**
 * @param files File[] (from <input type=file multiple>)
 * @param opts {minMs, onlyBeforeFirstLive}
 */
export async function importFiles(files, opts = {}, onProgress = () => {}) {
  const total = { files: 0, rows: 0, candidates: 0, podcasts: 0, belowThreshold: 0, invalid: 0, noUri: 0, added: 0, duplicates: 0, upgraded: 0, afterLiveSkipped: 0, errors: [] };
  const firstLive = opts.onlyBeforeFirstLive ? await firstLiveTs() : null;
  let i = 0;
  for (const file of files) {
    i++;
    onProgress({ phase: 'reading', file: file.name, index: i, count: files.length });
    try {
      const parsed = parseHistory(await file.text(), { minMs: opts.minMs ?? MIN_PLAY_MS });
      let plays = parsed.plays;
      if (firstLive != null) {
        const before = plays.length;
        plays = plays.filter((p) => p.ts < firstLive);
        total.afterLiveSkipped += before - plays.length;
      }
      await putTracks([...parsed.tracks.values()]);
      for (let k = 0; k < plays.length; k += 5000) {
        const r = await addPlays(plays.slice(k, k + 5000));
        total.added += r.added; total.duplicates += r.duplicates; total.upgraded += r.upgraded;
        onProgress({ phase: 'writing', file: file.name, index: i, count: files.length, done: Math.min(k + 5000, plays.length), of: plays.length });
      }
      total.files++;
      total.rows += parsed.stats.rows; total.candidates += parsed.stats.imported;
      total.podcasts += parsed.stats.podcasts; total.belowThreshold += parsed.stats.belowThreshold;
      total.invalid += parsed.stats.invalid; total.noUri += parsed.stats.noUri;
    } catch (e) {
      total.errors.push(`${file.name}: ${e.message}`);
    }
  }
  const log = await getMeta('importLog', []);
  log.push({ at: Date.now(), files: files.map((f) => f.name), added: total.added, duplicates: total.duplicates });
  await setMeta('importLog', log.slice(-50));
  return total;
}

async function firstLiveTs() {
  const { getAllPlays } = await import('./db.js');
  const live = (await getAllPlays()).filter((p) => p.source !== 'import');
  return live.length ? live[0].ts : null;
}
