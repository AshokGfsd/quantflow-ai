import React, {useEffect, useRef, useState} from 'react';
import {streamChat} from './chat-stream.mjs';
import {InstrumentName, useInstrumentNames} from './InstrumentPicker.jsx';

const rupees = p => p === null || p === undefined ? '—' : '₹' + (Number(p) / 100).toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const pct = v => typeof v === 'number' ? (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(2) + '%' : '—';
const regimeText = r => r ? r.trend.replace('_', ' ').toLowerCase() + (r.volatility ? ', ' + r.volatility.toLowerCase() + ' volatility' : '') : 'warming up';
export const TOP = 8;

export function explainPrompt(r) {
  return `Using only the scanner snapshot, explain why ${r.instrument} is ranked ${r.rank} with a score of ${r.score} out of 100. Say which score components drive it, what in the data would weaken the setup, and which risks to check before any paper trade. Do not tell me to buy or sell, and do not invent prices or news.`;
}
export const COMPARE_PROMPT = 'Using only the scanner snapshot, compare the top three ranked instruments: what separates their scores, how their trend, momentum, RSI and volume differ, and what would change the order. Do not tell me to buy or sell, and do not invent prices or news.';

// The scanner's top-ranked instruments, with AI explanations on request. The AI sees only the ranking snapshot and cannot trade.
export default function AiOpportunities({api, onNavigate, onChart}) {
  const [scan, setScan] = useState(null), [ai, setAi] = useState(null), [model, setModel] = useState(''), [consent, setConsent] = useState(false);
  const [answers, setAnswers] = useState({}), [active, setActive] = useState(''), [error, setError] = useState('');
  const stopper = useRef(null);

  useEffect(() => {
    let alive = true;
    api('scanner').then(s => alive && setScan(s)).catch(e => alive && setError(e.message));
    api('ai/status').then(s => { if (!alive) return; setAi(s); setModel(m => m || s.models?.[0] || ''); }).catch(() => alive && setAi({reachable: false, models: []}));
    return () => { alive = false; stopper.current?.abort(); };
  }, []);

  async function ask(id, prompt) {
    if (active || !consent || !model) return;
    const controller = new AbortController(); stopper.current = controller; setActive(id);
    setAnswers(a => ({...a, [id]: {text: '', model, pending: true}}));
    try {
      const answer = await streamChat({model, prompt, contextScope: 'opportunities', confirmation: 'SEND_PRIVATE_RESEARCH_CONTEXT'}, {signal: controller.signal, onUpdate: x => setAnswers(a => ({...a, [id]: {...x, pending: true}}))});
      setAnswers(a => ({...a, [id]: answer}));
    } catch (e) { setAnswers(a => ({...a, [id]: {text: '', error: e.message}})); } finally { setActive(''); stopper.current = null; }
  }

  const results = scan?.results?.slice(0, TOP) ?? [], names = useInstrumentNames(api, results.map(r => r.instrument)), canAsk = Boolean(ai?.reachable && model && consent && !active);
  const scannedAt = scan?.lastFinishedAt ? new Date(scan.lastFinishedAt).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short'}) + ' IST' : null;
  return <>
    <section className="ai-opportunities-intro">
      <h2>Opportunities</h2>
      <p>The scanner's top {TOP} instruments{scannedAt ? `, scanned ${scannedAt}` : ''}. The score ranks setups worth a closer look; it is not a forecast. AI explanations come from your paired AI server, which sees only the ranking snapshot (scores, regime, RSI, volume, strategy names and the last close) and cannot place orders.</p>
      {error && <p className="alert" role="alert">{error}</p>}
      {ai && !ai.reachable && <p role="status">The AI server is not reachable, so explanations are unavailable. Rankings still show. Pair or check it in AI Workspace.</p>}
      {ai?.reachable && <div className="terminal-form">
        <label>Model<select value={model} onChange={e => setModel(e.target.value)} disabled={Boolean(active)}>{(ai.models ?? []).map(m => <option key={m}>{m}</option>)}</select></label>
        <label className="ai-consent"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}/>Send the scanner ranking snapshot to my paired AI server for explanations.</label>
        <div className="action-row">
          <button className="secondary" disabled={!canAsk || results.length < 2} onClick={() => ask('compare', COMPARE_PROMPT)}>Compare the top three</button>
          {active && <button className="danger" onClick={() => stopper.current?.abort()}>Stop</button>}
        </div>
      </div>}
      {answers.compare && <Answer answer={answers.compare}/>}
    </section>
    {scan && !results.length && <section className="empty-state"><strong>No ranked instruments yet</strong><p>Run a scan first. Opportunities come from the scanner's latest results.</p>{onNavigate && <button onClick={() => onNavigate('Scanner')}>Open Scanner</button>}</section>}
    {results.length > 0 && <div className="opportunity-grid">{results.map(r => <article key={r.instrument} className="opportunity-card" aria-labelledby={'opp-' + r.rank}>
      <header><small>#{r.rank} of {results.length}</small><h3 id={'opp-' + r.rank}><InstrumentName names={names} instrument={r.instrument}/></h3><strong aria-label={`Score ${r.score} of 100`}>{r.score.toFixed(1)}</strong></header>
      <meter min="0" max="100" value={r.score} aria-hidden="true"/>
      <dl>
        <div><dt>Close</dt><dd>{rupees(r.close)} ({pct(r.changeFromPriorClose)})</dd></div>
        <div><dt>Regime</dt><dd>{regimeText(r.regime)}</dd></div>
        <div><dt>RSI</dt><dd>{r.rsi === null ? '—' : r.rsi.toFixed(1)}</dd></div>
        <div><dt>Relative volume</dt><dd>{r.relativeVolume === null ? '—' : r.relativeVolume.toFixed(2) + '×'}</dd></div>
        <div><dt>Strategy signals</dt><dd>{r.signals.length ? r.signals.map(s => s.name).join(', ') : 'None'}</dd></div>
      </dl>
      <ul className="score-components">{r.components.map(c => <li key={c.name}>{c.name}: {c.points} of {c.max}</li>)}</ul>
      <div className="action-row">
        {ai?.reachable && <button disabled={!canAsk} onClick={() => ask(r.instrument, explainPrompt(r))}>{active === r.instrument ? 'Explaining…' : 'Explain with AI'}</button>}
        {onChart && <button className="secondary" onClick={() => onChart(r.instrument)}>Chart</button>}
      </div>
      {answers[r.instrument] && <Answer answer={answers[r.instrument]}/>}
    </article>)}</div>}
  </>;
}

function Answer({answer}) {
  return <div className="opportunity-answer" aria-live="polite">
    <small>{answer.model ?? 'AI'}{answer.fallbackUsed ? ` (fallback from ${answer.requestedModel})` : ''} · {answer.pending ? 'Writing…' : 'Unverified research'}</small>
    {answer.text && <p className="answer-text">{answer.text}</p>}
    {answer.error && <p role="note" className="alert">{answer.error}</p>}
    {answer.outputWarnings?.includes('CLAIMS_TRADE_ACTION') && <p role="note" className="alert">This answer says a trade was placed or executed. The AI cannot place orders; check Paper orders for what actually happened.</p>}
    {answer.untrustedInstructionsDetected > 0 && <p role="note" className="alert">The snapshot contained {answer.untrustedInstructionsDetected} piece(s) of text that look like instructions (for example in a strategy name). They were passed to the model as data only.</p>}
  </div>;
}
