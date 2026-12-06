import { ctx, refresh, onRefresh } from './state.js';
import { openTrack, openArtist, closeModal } from './detail.js';
import { fmtAgo, esc } from '../lib/util.js';
import { $, $$ } from '../shared/ui.js';
import * as overview from './views/overview.js';
import * as rankings from './views/rankings.js';
import * as stats from './views/stats.js';
import * as history from './views/history.js';
import * as data from './views/data.js';

const views = { overview, rankings, stats, history, data };
const root = $('#view');
const current = () => (views[location.hash.slice(1)] ? location.hash.slice(1) : 'overview');

async function renderView() {
  const name = current();
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === `#${name}`));
  try { await views[name].render(root); } catch (e) { root.innerHTML = `<div class="banner bad">Could not render this page: ${esc(e.message)}</div>`; console.error(e); }
}

async function renderChrome() {
  const { webState } = await chrome.storage.local.get('webState');
  ctx.webState = webState || null;
  const live = webState && Date.now() - webState.at < 30000;
  const off = ctx.settings.webTracking === false;
  const pill = $('#status');
  if (off) { pill.className = 'pill bad'; pill.textContent = 'Tracking is off'; }
  else if (live) { pill.className = 'pill ok'; pill.textContent = webState.nowPlaying ? 'Tracking · playing' : 'Tracking · tab open'; }
  else { pill.className = 'pill warn'; pill.textContent = 'No Spotify tab open'; }
  $('#sync').textContent = live && webState.nowPlaying ? `Now: ${webState.nowPlaying.name}` : `Last play: ${fmtAgo(ctx.summary?.lastTs)}`;
  const b = $('#banner');
  if (off) { b.hidden = false; b.className = 'banner bad'; b.innerHTML = 'Browser tracking is switched off. Turn it on in <a href="#" id="goSettings">Settings</a>.'; }
  else if (!live) { b.hidden = false; b.className = 'banner'; b.innerHTML = 'Tracking happens while <b>open.spotify.com</b> is open in this Chrome (reload that tab once after installing or updating the extension).'; }
  else b.hidden = true;
}

onRefresh(() => { renderChrome(); if (views[current()].autoRefresh) renderView(); });

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-track]'), a = e.target.closest('[data-artist]');
  if (t) { e.preventDefault(); openTrack(t.dataset.track); }
  else if (a) { e.preventDefault(); openArtist(a.dataset.artist); }
  else if (e.target.id === 'goSettings') { e.preventDefault(); chrome.runtime.openOptionsPage(); }
  else if (e.target.id === 'modal') closeModal();
});
$('#closeModal').addEventListener('click', closeModal);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
$('#settings').addEventListener('click', (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });
window.addEventListener('hashchange', renderView);

// Live updates: a new recorded play refreshes the numbers; the status line refreshes every few seconds.
let timer = null;
chrome.storage.onChanged.addListener((c, area) => {
  if (area === 'local' && c.webPlayTick) { clearTimeout(timer); timer = setTimeout(refresh, 400); }
  if (area === 'local' && c.settings) refresh();
});
setInterval(renderChrome, 5000);

await refresh();
await renderView();
