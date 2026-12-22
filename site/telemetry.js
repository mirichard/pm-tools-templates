// Anonymous opt-in demo counters. Only the actual preview event is supported.
// Memory use is bounded independently of request rate or client count.
const MAX_KEYS = 2048;
const MAX_PATH = 512;

export function allowTelemetryOrigin(origin, host, protocol, fetchSite) {
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return false;
  if (!origin) return true; // Non-browser local/API clients have no origin header.
  if (typeof origin !== 'string' || typeof host !== 'string') return false;
  try {
    const parsed = new URL(origin);
    return parsed.origin === origin &&
      parsed.origin === new URL(protocol + '://' + host).origin;
  } catch { return false; }
}

export function createTelemetryStore(limit = MAX_KEYS) {
  const records = new Map();
  return {
    record(value) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return 400;
      const {event, path, ts} = value;
      if (event !== 'preview' || typeof path !== 'string' || !path || path.length > MAX_PATH ||
          !path.toLowerCase().endsWith('.md') || /[\\:\x00-\x1f\x7f]/.test(path) ||
          path.split('/').some(part => !part || part === '.' || part === '..')) return 400;
      // Retain canonical client timestamps; never retain arbitrary body values.
      let timestamp;
      if (ts === undefined) timestamp = new Date().toISOString();
      else {
        if (typeof ts !== 'string' || ts.length !== 24) return 400;
        const date = new Date(ts);
        if (Number.isNaN(date.getTime()) || date.toISOString() !== ts) return 400;
        timestamp = ts;
      }
      const key = 'preview:' + path;
      if (!records.has(key) && records.size >= limit) return 429;
      const existing = records.get(key);
      records.set(key,{count:Math.min(Number.MAX_SAFE_INTEGER,(existing?.count || 0)+1),timestamp});
      return 200;
    },
    snapshot() {
      return {
        events: Object.fromEntries([...records].map(([key, value]) => [key,value.count])),
        last: Object.fromEntries([...records].map(([key, value]) => [key,value.timestamp]))
      };
    }
  };
}
