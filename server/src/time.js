const DAY = 864e5;
const TZ = 'Europe/Amsterdam';

// --- time helpers (wall clock in Amsterdam)
export function amsParts(ms) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
  }).formatToParts(new Date(ms));
  const g = (t) => Number(parts.find((p) => p.type === t).value);
  return { y: g('year'), mo: g('month') - 1, d: g('day'), h: g('hour'), mi: g('minute') };
}
export function amsTime(y, mo, d, h, mi) {
  const guess = Date.UTC(y, mo, d, h, mi);
  const p = amsParts(guess);
  const off = Date.UTC(p.y, p.mo, p.d, p.h, p.mi) - guess;
  return guess - off;
}
export function fmtAms(ms) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
}

export function parseWhen(w, now = Date.now()) {
  w = w.trim().toLowerCase();
  if (!w || w === 'now') return null;
  const rel = w.match(/^(?:in\s*)?(\d+(?:\.\d+)?)\s*(m|min|mins|minutes?|h|hr|hrs|hours?|d|days?)$/);
  if (rel) {
    const n = Number(rel[1]);
    const unit = rel[2][0];
    return now + n * (unit === 'm' ? 60e3 : unit === 'h' ? 3600e3 : DAY);
  }
  const t = amsParts(now);
  if (w === 'tonight' || w === 'vanavond') {
    const at = amsTime(t.y, t.mo, t.d, 20, 0);
    return at > now ? at : amsTime(t.y, t.mo, t.d + 1, 20, 0);
  }
  if (w === 'tomorrow' || w === 'morgen') return amsTime(t.y, t.mo, t.d + 1, 9, 0);
  if (/^\d{10,13}$/.test(w)) return Number(w.length === 10 ? w + '000' : w);
  const hm = w.match(/^(\d{1,2})[:.](\d{2})$/);
  if (hm) {
    const at = amsTime(t.y, t.mo, t.d, Number(hm[1]), Number(hm[2]));
    return at > now ? at : amsTime(t.y, t.mo, t.d + 1, Number(hm[1]), Number(hm[2]));
  }
  const parsed = Date.parse(w.toUpperCase());
  return Number.isFinite(parsed) ? parsed : null;
}
