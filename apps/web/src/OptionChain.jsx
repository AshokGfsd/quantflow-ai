import React from 'react';
import MarketSnapshots from './MarketSnapshots.jsx';

// The Upstox option chain snapshot, on its own page. Read-only; nothing here places an order.
export default function OptionChain({api}) {
  return <MarketSnapshots api={api} show={['chain']}/>;
}
