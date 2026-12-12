// NSE equity (capital market segment) trading calendar.
// Dates are Asia/Kolkata calendar dates (YYYY-MM-DD). A date is a regular trading day only
// when its year is covered by a verified source and no source marks it as a holiday or a
// special session. Anything else is reported as such and never treated as tradable.

const IST_OFFSET_MS = 19800000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Verified from the exchange's own circulars. Add a year only from its official circular.
export const NSE_EQ_BASELINE = Object.freeze({
  2026: Object.freeze({
    sources: Object.freeze([
      Object.freeze({ref: 'NSE/FAOP/71777', issued: '2025-12-12', title: 'Trading holidays for the calendar year 2026', url: 'https://nsearchives.nseindia.com/content/circulars/FAOP71777.pdf'}),
      Object.freeze({ref: 'NSE/CMTR/72260', issued: '2026-01-12', title: 'Trading holiday on January 15, 2026 (Capital Market Segment)', url: 'https://nsearchives.nseindia.com/content/circulars/CMTR72260.pdf'})
    ]),
    holidays: Object.freeze({
      '2026-01-15': 'Municipal Corporation Election in Maharashtra',
      '2026-01-26': 'Republic Day',
      '2026-03-03': 'Holi',
      '2026-03-26': 'Shri Ram Navami',
      '2026-03-31': 'Shri Mahavir Jayanti',
      '2026-04-03': 'Good Friday',
      '2026-04-14': 'Dr. Baba Saheb Ambedkar Jayanti',
      '2026-05-01': 'Maharashtra Day',
      '2026-05-28': 'Bakri Id',
      '2026-06-26': 'Muharram',
      '2026-09-14': 'Ganesh Chaturthi',
      '2026-10-02': 'Mahatma Gandhi Jayanti',
      '2026-10-20': 'Dussehra',
      '2026-11-10': 'Diwali-Balipratipada',
      '2026-11-24': 'Prakash Gurpurb Sri Guru Nanak Dev',
      '2026-12-25': 'Christmas'
    }),
    specialSessions: Object.freeze({
      '2026-11-08': 'Muhurat trading (Diwali Laxmi Pujan); timings notified separately'
    })
  })
});

export function istDate(ms) {
  if (!Number.isSafeInteger(ms) || ms < 0) throw Error('Invalid clock');
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function validDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const ms = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

function addDays(date, days) {
  return new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
}

function weekend(date) {
  const day = new Date(date + 'T12:00:00Z').getUTCDay();
  return day === 0 || day === 6;
}

// Parse Upstox GET /v2/market/holidays into NSE equity calendar entries for one year.
// A date counts as a holiday when NSE is among closed_exchanges, and as a special session when
// NSE trades on it outside a normal weekday (for example Muhurat trading). Settlement-only
// holidays on which NSE trades normally are not trading holidays and are left out.
export function normalizeUpstoxHolidays(response, year) {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw Error('Invalid calendar year');
  if (response?.status !== 'success' || !Array.isArray(response.data) || response.data.length > 200) throw Error('Invalid holiday response');
  const entries = new Map();
  for (const row of response.data) {
    if (!row || !validDate(row.date) || Number(row.date.slice(0, 4)) !== year) throw Error('Invalid holiday date');
    const closed = Array.isArray(row.closed_exchanges) ? row.closed_exchanges : [];
    const open = Array.isArray(row.open_exchanges) ? row.open_exchanges : [];
    if (closed.some(x => typeof x !== 'string') || open.some(x => !x || typeof x.exchange !== 'string')) throw Error('Invalid holiday exchanges');
    const description = typeof row.description === 'string' ? row.description.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 160) : '';
    let kind = null;
    if (closed.includes('NSE')) kind = 'HOLIDAY';
    else if (open.some(x => x.exchange === 'NSE') && (row.holiday_type === 'SPECIAL_TIMING' || weekend(row.date))) kind = 'SPECIAL_SESSION';
    if (!kind) continue;
    const prior = entries.get(row.date);
    entries.set(row.date, {date: row.date, kind: prior?.kind === 'HOLIDAY' ? 'HOLIDAY' : kind, description: description || (kind === 'HOLIDAY' ? 'Trading holiday' : 'Special session')});
  }
  if (![...entries.values()].some(e => e.kind === 'HOLIDAY')) throw Error('Holiday response lists no NSE trading holiday');
  return [...entries.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export class TradingCalendar {
  constructor({baseline = NSE_EQ_BASELINE, synced = []} = {}) {
    this.baseline = baseline;
    this.setSynced(synced);
  }

  // synced: [{source, year, retrievedAt, entries: [{date, kind, description}]}]
  setSynced(list) {
    if (!Array.isArray(list)) throw Error('Invalid synced calendar');
    this.synced = list.map(s => ({source: s.source, year: s.year, retrievedAt: s.retrievedAt ?? null, entries: new Map(s.entries.map(e => [e.date, e]))}));
  }

  covered(year) {
    return Object.hasOwn(this.baseline, String(year)) || this.synced.some(s => s.year === year);
  }

  coverage() {
    const years = new Set([...Object.keys(this.baseline).map(Number), ...this.synced.map(s => s.year)]);
    return [...years].sort((a, b) => a - b).map(year => ({
      year,
      sources: [
        ...(this.baseline[year]?.sources ?? []).map(s => ({kind: 'EXCHANGE_CIRCULAR', ...s})),
        ...this.synced.filter(s => s.year === year).map(s => ({kind: 'BROKER_API', ref: s.source, retrievedAt: s.retrievedAt}))
      ]
    }));
  }

  // Dates where the verified baseline and a broker sync disagree, for the owner to review.
  discrepancies() {
    const out = [];
    for (const s of this.synced) {
      const base = this.baseline[s.year];
      if (!base) continue;
      const dates = new Set([...Object.keys(base.holidays), ...Object.keys(base.specialSessions ?? {}), ...s.entries.keys()]);
      for (const date of [...dates].sort()) {
        const a = base.holidays[date] ? 'HOLIDAY' : base.specialSessions?.[date] ? 'SPECIAL_SESSION' : null;
        const b = s.entries.get(date)?.kind ?? null;
        if (a !== b) out.push({date, baseline: a, [s.source]: b});
      }
    }
    return out;
  }

  day(date) {
    if (!validDate(date)) throw Error('Invalid calendar date');
    const year = Number(date.slice(0, 4)), base = this.baseline[year];
    const marks = [];
    if (base?.holidays[date]) marks.push({kind: 'HOLIDAY', description: base.holidays[date], source: 'EXCHANGE_CIRCULAR'});
    if (base?.specialSessions?.[date]) marks.push({kind: 'SPECIAL_SESSION', description: base.specialSessions[date], source: 'EXCHANGE_CIRCULAR'});
    for (const s of this.synced) {
      const e = s.year === year ? s.entries.get(date) : null;
      if (e) marks.push({kind: e.kind, description: e.description, source: s.source});
    }
    const holiday = marks.find(m => m.kind === 'HOLIDAY'), special = marks.find(m => m.kind === 'SPECIAL_SESSION');
    // A holiday from any source wins: closing on a doubtful day is the safe side.
    if (holiday) return {date, status: 'HOLIDAY', description: holiday.description, sources: marks.map(m => m.source)};
    if (special) return {date, status: 'SPECIAL_SESSION', description: special.description, sources: marks.map(m => m.source)};
    if (weekend(date)) return {date, status: 'WEEKEND', description: 'Weekend', sources: []};
    if (!this.covered(year)) return {date, status: 'UNVERIFIED', description: `No verified NSE calendar for ${year}`, sources: []};
    return {date, status: 'TRADING', description: 'Regular trading day', sources: []};
  }

  isTradingDay(date) {
    return this.day(date).status === 'TRADING';
  }

  // Next regular trading day after date, or null when the search reaches an unverified year.
  nextTradingDay(date) {
    let d = date;
    for (let i = 0; i < 30; i++) {
      d = addDays(d, 1);
      const status = this.day(d).status;
      if (status === 'TRADING') return d;
      if (status === 'UNVERIFIED') return null;
    }
    return null;
  }

  // Days on which the market is not on a regular session, from date onward.
  upcoming(date, days = 120) {
    const out = [];
    for (let i = 0, d = date; i < days; i++, d = addDays(d, 1)) {
      const day = this.day(d);
      if (day.status === 'HOLIDAY' || day.status === 'SPECIAL_SESSION') out.push(day);
      if (day.status === 'UNVERIFIED') { out.push({date: d, status: 'UNVERIFIED', description: day.description, sources: []}); break; }
    }
    return out;
  }
}

// The calendar the trading engines consult. CalendarStore keeps its broker-synced part current.
export const nseCalendar = new TradingCalendar();

export function calendarSnapshot(calendar, now) {
  const today = calendar.day(istDate(now));
  return {
    exchange: 'NSE_EQ',
    timezone: 'Asia/Kolkata',
    today,
    nextTradingDay: calendar.nextTradingDay(today.date),
    upcoming: calendar.upcoming(today.date).slice(0, 12),
    coverage: calendar.coverage(),
    discrepancies: calendar.discrepancies(),
    regularSession: {open: '09:15', close: '15:30'},
    executionAllowed: false
  };
}
