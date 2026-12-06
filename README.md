# Spotify Listening Intelligence

A Chrome extension that tracks what you play on Spotify's web player and builds your own all-time stats. Everything stays on your computer.

> Made by AI (Claude, by Anthropic). Tested on mock pages, not extensively on the live Spotify site. Not affiliated with Spotify.

## What it does

- Records every song you listen to for 30 seconds or more at open.spotify.com
- Imports your Spotify data export for your older history
- Shows your all-time top songs, artists and albums, plus daily, weekly, monthly and yearly stats
- Searchable history, CSV/JSON export, backup and restore

No Spotify API, no login, no Premium, and no network requests.

## Install

1. Download and unzip this repo.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder with `manifest.json`.
4. Open (or reload) open.spotify.com and play a song.

The popup should say "Tracking · playing". After 30 seconds of listening the song appears in the dashboard.

## Import your old history

1. Request **Extended streaming history** at spotify.com/account/privacy (can take up to 30 days).
2. Open the extension's dashboard, then **Import & Backup**.
3. Select all the `Streaming_History_Audio_*.json` files and click **Import**.

Importing twice is safe, duplicates are skipped.

## Limits

- Only sees plays in the web player in this Chrome, while a Spotify tab is open. Phone and desktop app plays come in through the import.
- If Spotify changes its page, tracking may stop. The popup's "Page check" line shows what it can read.
- Removing the extension deletes its data, so back up now and then.

## Troubleshooting

| Problem | Fix |
|---|---|
| Nothing recorded | Reload the Spotify tab after installing, and check Settings → Browser tracking is on |
| Popup says "Open open.spotify.com" | Open Spotify's web player in this same Chrome profile |
| "player bar NOT found" | Spotify's layout changed, see `lib/webreader.js` |

## License

MIT
