// Minimal chrome.* mock for running the extension's real modules in a plain page.
(() => {
  if (window.chrome && window.chrome.__mock) return;
  const init = window.__MOCK_INIT || {};
  const listeners = [];
  const mkArea = (name, initial) => {
    const data = structuredClone(initial || {});
    const fire = (ch) => listeners.forEach((fn) => fn(ch, name));
    return {
      data,
      async get(keys) {
        if (keys == null) return structuredClone(data);
        const out = {};
        if (typeof keys === 'string' || Array.isArray(keys)) { for (const k of [].concat(keys)) if (k in data) out[k] = structuredClone(data[k]); }
        else for (const [k, d] of Object.entries(keys)) out[k] = k in data ? structuredClone(data[k]) : d;
        return out;
      },
      async set(items) { const ch = {}; for (const [k, v] of Object.entries(items)) { ch[k] = { oldValue: data[k], newValue: v }; data[k] = structuredClone(v); } fire(ch); },
      async remove(keys) { const ch = {}; for (const k of [].concat(keys)) if (k in data) { ch[k] = { oldValue: data[k] }; delete data[k]; } fire(ch); }
    };
  };
  const local = mkArea('local', init.local), session = mkArea('session', init.session);
  const alarms = {};
  window.chrome = {
    __mock: true,
    __reset() { for (const a of [local, session]) for (const k of Object.keys(a.data)) delete a.data[k]; for (const k of Object.keys(alarms)) delete alarms[k]; window.__badge = ''; },
    storage: { local, session, onChanged: { addListener: (fn) => listeners.push(fn) } },
    runtime: {
      id: 'testid', sendMessage: async (m) => (window.__bg ? window.__bg(m) : { ok: true }),
      onMessage: { addListener: (fn) => { window.__onMessage = fn; } }, onInstalled: { addListener() {} }, onStartup: { addListener() {} },
      openOptionsPage() { window.__opened = 'options'; }, getURL: (p) => `http://127.0.0.1/${p}`
    },
    identity: { getRedirectURL: () => 'https://testid.chromiumapp.org/', launchWebAuthFlow: async (o) => window.__launchWebAuthFlow(o) },
    alarms: { create: async (n, i) => { alarms[n] = { name: n, ...i }; }, get: async (n) => alarms[n], onAlarm: { addListener() {} } },
    action: { setBadgeText: async (o) => { window.__badge = o.text; }, setBadgeBackgroundColor: async () => {} },
    tabs: { create: async (o) => { window.__tab = o; } }
  };
})();
