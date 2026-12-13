import React, {useEffect, useId, useRef, useState} from 'react';
import {latestOnly, instrumentLabel, usableResults, shortQuery, addSelection, removeSelection, labelForKey} from './instrument-search.mjs';

// Company names for instrument keys. Keys stay internal; the interface shows names.
export function useInstrumentNames(api, keys) {
  const [names, setNames] = useState({}), list = [...new Set((keys ?? []).filter(k => typeof k === 'string' && k.startsWith('NSE_EQ|')))].sort().join(',');
  useEffect(() => {
    if (!list) return;
    let alive = true;
    api('instruments/names?keys=' + encodeURIComponent(list)).then(r => { if (alive) setNames(n => ({...n, ...r})); }).catch(() => {});
    return () => { alive = false; };
  }, [list]);
  return names;
}
export function InstrumentName({names, instrument}) { return <span title={names?.[instrument]?.symbol}>{labelForKey(names, instrument)}</span>; }

// Type a company name or symbol, pick from the list. The Upstox key is filled in for you and never shown.
function Search({api, onPick, label, placeholder, disabled}) {
  const id = useId(), [q, setQ] = useState(''), [items, setItems] = useState([]), [open, setOpen] = useState(false), [active, setActive] = useState(-1);
  const [state, setState] = useState('idle'), [note, setNote] = useState(''), guard = useRef(latestOnly()), timer = useRef(null);
  useEffect(() => {
    clearTimeout(timer.current);
    if (shortQuery(q)) { guard.current.cancel(); setItems([]); setState('idle'); setNote(''); return; }
    setState('loading');
    timer.current = setTimeout(async () => {
      const ticket = guard.current.begin();
      try {
        const r = await api('market/search', {query: q.trim(), page: 1});
        if (!guard.current.current(ticket)) return;
        setItems(usableResults(r.items)); setNote(r.note ?? ''); setState('done'); setActive(-1);
      } catch (e) { if (guard.current.current(ticket)) { setItems([]); setState('error'); setNote(e.message); } }
    }, 220);
    return () => clearTimeout(timer.current);
  }, [q]);
  function choose(item) { onPick(item); setQ(''); setItems([]); setOpen(false); setState('idle'); }
  function key(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(a => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
    else if (e.key === 'Enter' && open && active >= 0 && items[active]) { e.preventDefault(); choose(items[active]); }
    else if (e.key === 'Escape') { setOpen(false); }
  }
  const showList = open && !shortQuery(q);
  return <div className="instrument-picker">
    <label htmlFor={id}>{label}</label>
    <input id={id} role="combobox" aria-expanded={showList} aria-controls={id + '-list'} aria-autocomplete="list" aria-activedescendant={active >= 0 ? `${id}-o${active}` : undefined}
      autoComplete="off" disabled={disabled} value={q} placeholder={placeholder ?? 'Type a company name or symbol, for example Reliance'}
      onChange={e => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={key}/>
    {showList && <ul id={id + '-list'} role="listbox" className="instrument-list">
      {state === 'loading' && <li role="presentation" className="instrument-note">Searching…</li>}
      {state === 'error' && <li role="presentation" className="instrument-note">{note || 'Search failed.'} Check the broker connection in Connections.</li>}
      {state === 'done' && !items.length && <li role="presentation" className="instrument-note">No NSE equity matches “{q.trim()}”. Try the company name or its exchange symbol.</li>}
      {items.map((it, i) => <li key={it.instrument} id={`${id}-o${i}`} role="option" aria-selected={i === active} className={i === active ? 'active' : ''} onMouseDown={e => { e.preventDefault(); choose(it); }}>{instrumentLabel(it)}</li>)}
      {state === 'done' && note && <li role="presentation" className="instrument-note">{note}</li>}
    </ul>}
  </div>;
}

// Keeps what the user picked in this session, so a just-chosen company shows its name before the names list refreshes.
function useKnown(api, keys) {
  const fetched = useInstrumentNames(api, keys), [picked, setPicked] = useState({});
  return [{...fetched, ...picked}, item => setPicked(p => ({...p, [item.instrument]: {symbol: item.symbol, name: item.name}}))];
}

// One stock, held as its Upstox key. The key stays inside; the user sees and picks company names.
export function InstrumentKeyPicker({api, value, onChange, label = 'Stock', disabled}) {
  const [names, remember] = useKnown(api, value ? [value] : []);
  return <div>
    <Search api={api} label={label} disabled={disabled} onPick={it => { remember(it); onChange(it.instrument); }}/>
    {value ? <p className="instrument-chosen" role="status">Selected: <strong><InstrumentName names={names} instrument={value}/></strong> <button type="button" className="link-button" onClick={() => onChange('')}>Change</button></p> : <p className="instrument-hint">No stock selected.</p>}
  </div>;
}

// Several stocks, held as keys, earlier choices kept.
export function InstrumentKeyListPicker({api, keys, onChange, max = 25, label = 'Add a stock'}) {
  const [names, remember] = useKnown(api, keys), [msg, setMsg] = useState('');
  function pick(item) {
    const r = addSelection(keys.map(k => ({instrument: k})), item, max);
    setMsg(r.added ? '' : r.reason === 'duplicate' ? `${instrumentLabel(item)} is already in the list.` : r.reason === 'full' ? `The list is limited to ${max} stocks.` : 'Only NSE equities can be added.');
    if (r.added) { remember(item); onChange(r.list.map(x => x.instrument)); }
  }
  return <div>
    <Search api={api} label={label} onPick={pick}/>
    {msg && <p role="status" className="instrument-hint">{msg}</p>}
    {keys.length === 0 ? <p className="instrument-hint">No stocks yet. Search above and pick from the list.</p> :
      <ul className="instrument-chips" aria-label="Selected stocks">{keys.map(k => <li key={k}><InstrumentName names={names} instrument={k}/> <button type="button" aria-label={`Remove ${labelForKey(names, k)}`} onClick={() => onChange(removeSelection(keys.map(x => ({instrument: x})), k).map(x => x.instrument))}>×</button></li>)}</ul>}
    <p className="instrument-hint">{keys.length} of {max} stocks</p>
  </div>;
}
