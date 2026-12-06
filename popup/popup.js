import { getAllPlays, getAllTracks } from '../lib/db.js';
import { summarize } from '../lib/stats.js';
import { getSettings } from '../lib/settings.js';
import { fmtAgo, fmtDuration, fmtNum, esc } from '../lib/util.js';
import { $, trackRow } from '../shared/ui.js';

let lastPlayTs = null;

async function renderStatus() {
  const { webState } = await chrome.storage.local.get('webState');
  const settings = await getSettings();
  const live = webState && Date.now() - webState.at < 30000;
  const pill = $('#status');
  if (settings.webTracking === false) { pill.className = 'pill bad'; pill.textContent = 'Tracking is off'; }
  else if (live) { pill.className = 'pill ok'; pill.textContent = webState.nowPlaying ? 'Tracking · playing' : 'Tracking · Spotify tab open'; }
  else { pill.className = 'pill warn'; pill.textContent = 'Open open.spotify.com'; }
  const d = webState?.diag;
  $('#diag').textContent = !live ? 'The Spotify tab is not reporting. Reload the open.spotify.com tab (Ctrl+R) and press play.' : d ? `Page check: player bar ${d.bar ? 'found' : 'NOT found'} · song ${d.name ? 'read' : 'NOT read'} · time ${d.pos ? 'read' : 'NOT read'}${d.error ? ' · error: ' + d.error : ''}` : '';
  $('#sync').textContent = live && webState.nowPlaying ? `Now playing: ${webState.nowPlaying.name}` : `Last recorded play: ${fmtAgo(lastPlayTs)}`;
}

async function render() {
  const [plays, tracks] = await Promise.all([getAllPlays(), getAllTracks()]);
  const s = summarize(plays, tracks);
  lastPlayTs = s.lastTs;
  $('#plays').textContent = fmtNum(s.totalPlays);
  $('#time').innerHTML = esc(fmtDuration(s.confirmedMs)) + (s.estimatedMs ? ` <small class="est">+ ~${esc(fmtDuration(s.estimatedMs))} est.</small>` : '');
  $('#top').innerHTML = s.rankedTracks.length
    ? s.rankedTracks.slice(0, 5).map((r, i) => trackRow(r, i + 1, tracks)).join('')
    : '<div class="empty">No plays recorded yet. Play music at open.spotify.com in this browser, or import your Spotify history from the dashboard.</div>';
  await renderStatus();
}

$('#dashBtn').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html') }));
$('#settingsLink').addEventListener('click', (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });
$('#top').addEventListener('click', (e) => { if (e.target.closest('[data-track]')) { e.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html') }); } });
chrome.storage.onChanged.addListener((c) => { if (c.webPlayTick) render(); else if (c.webState || c.settings) renderStatus(); });
render();
