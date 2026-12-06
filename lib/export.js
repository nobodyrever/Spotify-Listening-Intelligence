// CSV export (spreadsheet-injection safe) and file download helper.
import { fmtDuration } from './util.js';

const CSV_COLUMNS = [
  'played_at_iso', 'timestamp_ms', 'track_id', 'track_name', 'artists', 'album', 'ms_played', 'time_kind',
  'track_duration_ms', 'source', 'spotify_url', 'release_date', 'artwork_url'
];

function cell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`; // neutralise formulas
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function playsToCsv(plays, tracks = new Map()) {
  const lines = [CSV_COLUMNS.join(',')];
  for (const p of plays) {
    const t = tracks.get(p.trackId) || {};
    lines.push([
      new Date(p.ts).toISOString(), p.ts, p.trackId, p.trackName, (p.artists || []).join('; '), p.albumName,
      p.msPlayed, p.msKind || (typeof p.msPlayed === 'number' ? 'reported' : 'unknown'),
      p.trackDurationMs ?? t.durationMs ?? '', p.source, t.url || '', t.releaseDate || '', t.artworkUrl || ''
    ].map(cell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

export function rankingToCsv(rows) {
  const lines = ['rank,name,artists,album,plays,confirmed_listening,estimated_extra,first_played,last_played'];
  rows.forEach((r, i) => lines.push([
    i + 1, r.name, Array.isArray(r.artists) ? r.artists.join('; ') : r.artist || '', r.albumName || '', r.plays,
    fmtDuration(r.c), r.e ? fmtDuration(r.e) : '', new Date(r.firstTs).toISOString(), new Date(r.lastTs).toISOString()
  ].map(cell).join(',')));
  return lines.join('\r\n') + '\r\n';
}

export function downloadText(filename, text, mime = 'text/plain') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
