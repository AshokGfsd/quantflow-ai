import React, {useEffect, useMemo, useRef, useState} from 'react';
import {indicatorSeries} from '../../../packages/strategy-engine/indicators.mjs';
import {regimeSeries} from '../../../packages/strategy-engine/regime.mjs';
import {INTERVALS, INTRADAY, changeSummary, clampWindow, defaultRange, istToday, layout, pan, timeLabel, timeTicks, zoom} from './chart-model.mjs';

const INSTRUMENT = /^NSE_EQ\|[A-Z0-9]{12}$/;
const OVERLAYS = [
  {id: 'sma20', label: 'SMA 20', ops: [{kind: 'sma', period: 20}]},
  {id: 'ema50', label: 'EMA 50', ops: [{kind: 'ema', period: 50}]},
  {id: 'vwap', label: 'VWAP', ops: [{kind: 'vwap'}], intraday: true},
  {id: 'bollinger', label: 'Bollinger 20, 2', ops: [{kind: 'bollingerUpper', period: 20, multiplier: 2}, {kind: 'bollingerLower', period: 20, multiplier: 2}]},
  {id: 'supertrend', label: 'Supertrend 10, 3', ops: [{kind: 'supertrend', period: 10, multiplier: 3}]},
];
const rupees = p => typeof p === 'number' && Number.isFinite(p) ? '₹' + (p / 100).toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2}) : '—';
const signed = (p, pct) => (p >= 0 ? '+' : '−') + rupees(Math.abs(p)).slice(0) + ` (${(p >= 0 ? '+' : '−') + Math.abs(pct * 100).toFixed(2)}%)`;

// Candlestick research chart from authorized broker history, with overlays and the live price when the feed carries it.
export default function TradingTerminal({api, onBacktest, initialInstrument = ''}) {
  const today = istToday();
  const [form, setForm] = useState({instrument: initialInstrument, interval: '5m', ...defaultRange('5m', today)});
  const [data, setData] = useState(null), [win, setWin] = useState(null), [cursor, setCursor] = useState(null);
  const [overlays, setOverlays] = useState(['sma20']), [suggestions, setSuggestions] = useState([]), [live, setLive] = useState(null);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const svg = useRef(null);

  useEffect(() => {
    let alive = true;
    Promise.allSettled([api('market/watchlists'), api('market/status')]).then(([w, s]) => {
      if (!alive) return;
      const keys = new Set([...(w.value ?? []).flatMap(l => l.instruments), ...(s.value?.instruments ?? [])]);
      setSuggestions([...keys].filter(k => INSTRUMENT.test(k)).sort());
    });
    return () => { alive = false; };
  }, []);

  // Live price for the charted instrument, only when the Market Watch feed is subscribed to it.
  useEffect(() => {
    if (!data) return;
    let alive = true, active = false;
    async function tick() {
      if (active) return; active = true;
      try { const s = await api('market/status'); if (alive) setLive(s.quotes?.find(q => q.instrument === data.instrument) ?? null); } catch { if (alive) setLive(null); } finally { active = false; }
    }
    void tick(); const timer = setInterval(tick, 3000);
    return () => { alive = false; clearInterval(timer); };
  }, [data?.instrument]);

  const candles = data?.candles ?? [];
  const series = useMemo(() => OVERLAYS.filter(o => overlays.includes(o.id) && !(o.intraday && !INTRADAY.has(data?.interval))).flatMap(o => o.ops.map((op, k) => ({id: o.id + k, overlay: o.id, label: o.label, values: indicatorSeries(op, candles)}))), [candles, overlays, data?.interval]);
  const regime = useMemo(() => candles.length ? regimeSeries(candles).findLast(r => r) ?? null : null, [candles]);
  const livePaise = live ? Number(live.pricePaise) : null;
  const w = win && candles.length ? clampWindow(candles.length, win) : null;
  const L = w ? layout(candles, w, {overlays: series, live: livePaise}) : null;
  const shown = L ? (cursor ?? L.slice.length - 1) : null, candle = L?.slice[shown], before = L ? candles[w.start + shown - 1] : null, change = changeSummary(candle, before);

  function update(field, value) {
    setForm(f => field === 'interval' ? {...f, interval: value, ...defaultRange(value, today)} : {...f, [field]: value});
  }
  // Opened from the scanner: chart that instrument straight away.
  useEffect(() => { if (initialInstrument) void fetchChart(form); }, []);
  function load(e) { e.preventDefault(); void fetchChart(form); }
  async function fetchChart(form) {
    setError('');
    const instrument = form.instrument.trim().toUpperCase();
    if (!INSTRUMENT.test(instrument)) return setError('Use an Upstox NSE equity key such as NSE_EQ|INE002A01018. Search for it in Market Watch.');
    setBusy(true);
    try {
      const r = await api('brokers/upstox/history', {instrument, from: form.from, to: form.to, interval: form.interval});
      if (!r.candles.length) throw Error('No candles for this range. Markets may have been closed.');
      if (r.clampedFrom) setError(`History at this interval starts on ${r.from}; showing from then.`);
      setData(r); setWin(clampWindow(r.candles.length)); setCursor(null); setLive(null);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  function pointer(e) {
    if (!L) return;
    const box = svg.current.getBoundingClientRect(), px = (e.clientX - box.left) * L.width / box.width;
    setCursor(px < L.left || px > L.left + L.plotWidth ? null : L.indexAt(px));
  }
  function key(e) {
    if (!w) return;
    const n = candles.length, at = shown ?? 0, act = {
      ArrowLeft: () => e.shiftKey ? setWin(pan(n, w, -Math.ceil(w.count / 4))) : setCursor(Math.max(0, at - 1)),
      ArrowRight: () => e.shiftKey ? setWin(pan(n, w, Math.ceil(w.count / 4))) : setCursor(Math.min(L.slice.length - 1, at + 1)),
      Home: () => setCursor(0), End: () => setCursor(null),
      '+': () => setWin(zoom(n, w, 0.67)), '=': () => setWin(zoom(n, w, 0.67)), '-': () => setWin(zoom(n, w, 1.5)),
    }[e.key];
    if (act) { e.preventDefault(); act(); }
  }

  return <>
    <section className="terminal-controls">
      <h2>Chart</h2>
      <p>Authorized Upstox history, read-only: 1-minute to weekly candles. Long ranges are fetched in several requests (minute data from January 2022, daily and weekly from 2000). Times are IST. Nothing on this page places an order.</p>
      {error && <p className="alert" role="alert">{error}</p>}
      <form className="terminal-form" onSubmit={load}>
        <label>Instrument key<input name="instrument" list="terminal-instruments" placeholder="NSE_EQ|INE002A01018" value={form.instrument} onChange={e => update('instrument', e.target.value)} required/></label>
        <datalist id="terminal-instruments">{suggestions.map(k => <option key={k} value={k}/>)}</datalist>
        <label>Interval<select name="interval" value={form.interval} onChange={e => update('interval', e.target.value)}>{Object.entries(INTERVALS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
        <label>From<input type="date" name="from" value={form.from} max={form.to} onChange={e => update('from', e.target.value)} required/></label>
        <label>To<input type="date" name="to" value={form.to} max={today} onChange={e => update('to', e.target.value)} required/></label>
        <button disabled={busy}>{busy ? 'Loading…' : 'Load chart'}</button>
      </form>
    </section>
    {L && <section className="terminal-chart" aria-labelledby="terminal-chart-heading">
      <h2 id="terminal-chart-heading">{data.instrument} · {INTERVALS[data.interval].label}</h2>
      <div className="mini-metrics">
        <div><small>Last close</small><strong>{rupees(candles.at(-1).close)}</strong></div>
        <div><small>Live price</small><strong>{livePaise !== null ? rupees(livePaise) : 'Not in feed'}</strong></div>
        <div><small>Regime (latest candle)</small><strong>{regime ? regime.trend.replace('_', ' ').toLowerCase() + (regime.volatility ? ', ' + regime.volatility.toLowerCase() + ' volatility' : '') : 'Too few candles'}</strong></div>
        <div><small>Candles shown</small><strong>{w.count} of {candles.length}</strong></div>
      </div>
      <fieldset className="overlay-picker"><legend>Overlays</legend>{OVERLAYS.map(o => <label key={o.id} className={'overlay-' + o.id}><input type="checkbox" checked={overlays.includes(o.id)} disabled={o.intraday && !INTRADAY.has(data.interval)} onChange={e => setOverlays(v => e.target.checked ? [...v, o.id] : v.filter(x => x !== o.id))}/>{o.label}</label>)}</fieldset>
      <p className="chart-readout" aria-live="polite" data-testid="chart-readout">{timeLabel(candle.timestamp, data.interval)} · O {rupees(candle.open)} H {rupees(candle.high)} L {rupees(candle.low)} C {rupees(candle.close)} · Vol {candle.volume.toLocaleString('en-IN')}{change && ` · ${signed(change.change, change.percent)}`}</p>
      <div className="chart-frame" tabIndex={0} onKeyDown={key} aria-label="Chart controls: arrow keys move between candles, Shift with arrows pans, plus and minus zoom" aria-describedby="terminal-chart-heading">
        <svg ref={svg} viewBox={`0 0 ${L.width} ${L.height}`} role="img" aria-label={`Candlestick chart, ${data.instrument}, ${w.count} candles`} onPointerMove={pointer} onPointerLeave={() => setCursor(null)}>
          {L.ticks.map(t => <g key={t} className="chart-grid"><line x1={L.left} x2={L.left + L.plotWidth} y1={L.y(t)} y2={L.y(t)}/><text x={L.width - L.right + 6} y={L.y(t) + 4}>{(t / 100).toLocaleString('en-IN', {maximumFractionDigits: 2})}</text></g>)}
          {timeTicks(L.slice, data.interval).map(t => <text key={t.index} className="chart-axis" x={L.x(t.index)} y={L.height - 8} textAnchor="middle">{t.label}</text>)}
          {L.slice.map((c, i) => <g key={c.timestamp} className={c.close >= c.open ? 'candle-up' : 'candle-down'}>
            <rect className="volume-bar" x={L.x(i) - L.dx * 0.35} y={L.volumeY(c.volume)} width={Math.max(1, L.dx * 0.7)} height={L.volumeBase - L.volumeY(c.volume)}/>
            <line x1={L.x(i)} x2={L.x(i)} y1={L.y(c.high)} y2={L.y(c.low)}/>
            <rect x={L.x(i) - L.dx * 0.32} y={Math.min(L.y(c.open), L.y(c.close))} width={Math.max(1, L.dx * 0.64)} height={Math.max(1, Math.abs(L.y(c.open) - L.y(c.close)))}/>
          </g>)}
          {series.map((s, k) => <polyline key={s.id} className={'overlay-line overlay-' + s.overlay} fill="none" points={L.lines[k].map((v, i) => v === null ? null : `${L.x(i).toFixed(1)},${L.y(v).toFixed(1)}`).filter(Boolean).join(' ')}/>)}
          {livePaise !== null && <g className="live-line"><line x1={L.left} x2={L.left + L.plotWidth} y1={L.y(livePaise)} y2={L.y(livePaise)}/><text x={L.width - L.right + 6} y={L.y(livePaise) + 4}>Live</text></g>}
          {cursor !== null && <line className="crosshair" x1={L.x(cursor)} x2={L.x(cursor)} y1={L.top} y2={L.volumeBase}/>}
        </svg>
      </div>
      <div className="action-row">
        <button className="secondary" onClick={() => setWin(zoom(candles.length, w, 0.67))} disabled={w.count <= 20}>Zoom in</button>
        <button className="secondary" onClick={() => setWin(zoom(candles.length, w, 1.5))} disabled={w.count >= candles.length}>Zoom out</button>
        <button className="secondary" onClick={() => setWin(pan(candles.length, w, -Math.ceil(w.count / 4)))} disabled={w.start === 0}>Earlier</button>
        <button className="secondary" onClick={() => setWin(pan(candles.length, w, Math.ceil(w.count / 4)))} disabled={w.end === candles.length}>Later</button>
        <button className="secondary" onClick={() => { setWin(clampWindow(candles.length)); setCursor(null); }}>Reset view</button>
        {onBacktest && <button onClick={() => onBacktest(candles)}>Backtest these candles</button>}
      </div>
      <p>Retrieved {new Date(data.retrievedAt).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata'})} IST. {live ? `Live price from the Market Watch feed, received ${new Date(live.receivedAt).toLocaleTimeString('en-IN', {timeZone: 'Asia/Kolkata'})} IST.` : 'Subscribe to this instrument in Market Watch to see its live price here.'} Historical candles do not update by themselves; load again to refresh.</p>
    </section>}
  </>;
}
