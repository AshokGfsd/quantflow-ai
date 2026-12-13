import React, {useEffect, useState} from 'react';
import ModelInventory from './ModelInventory.jsx';

// Download, load, benchmark, tune and remove models on the paired AI server.
export default function ModelManager({api, onNavigate}) {
  const [status, setStatus] = useState(null);
  useEffect(() => { api('ai/status').then(setStatus).catch(() => setStatus({reachable: false})); }, []);
  if (!status) return <section><h2>Model manager</h2><p>Checking the AI server…</p></section>;
  if (!status.reachable) return <section><h2>Model manager</h2><p>The AI server is not reachable or not paired, so models cannot be managed. Pair it in AI Workspace, or check its health on the Cluster page.</p>{onNavigate && <div className="action-row"><button onClick={() => onNavigate('AI Workspace')}>Open AI Workspace</button><button className="secondary" onClick={() => onNavigate('Cluster')}>Open Cluster</button></div>}</section>;
  return <ModelInventory api={api}/>;
}
