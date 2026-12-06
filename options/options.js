import { getSettings, saveSettings } from '../lib/settings.js';
import { $ } from '../shared/ui.js';
(async () => { $('#web').checked = (await getSettings()).webTracking !== false; })();
$('#save').addEventListener('click', async () => { await saveSettings({ webTracking: $('#web').checked }); $('#msg').textContent = 'Saved.'; });
$('#dash').addEventListener('click', (e) => { e.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html') }); });
