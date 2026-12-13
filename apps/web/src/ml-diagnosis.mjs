// Sorts an AI-server error message into something the owner can act on. The messages come from Core and
// start with "Invalid operation:", so they are safe to show.
export function diagnose(message) {
  const m = String(message ?? '');
  if (/worker is not running/.test(m)) return {kind: 'NOT_ENABLED', label: 'Not enabled (configuration)', next: m.replace(/^Invalid operation: /, '')};
  if (/could not be reached/.test(m)) return {kind: 'UNREACHABLE', label: 'Unreachable (outage or network)', next: 'Check that the AI server is running and reachable over HTTPS, then re-check.'};
  if (/pairing key/.test(m)) return {kind: 'PAIRING', label: 'Pairing problem', next: 'Pair again in AI Workspace.'};
  if (/AI origin not configured/.test(m)) return {kind: 'NOT_CONFIGURED', label: 'Not configured', next: 'Add the AI server address and pair it in AI Workspace.'};
  return {kind: 'FAILED', label: 'Request failed', next: 'The AI server answered but refused the request. Check its logs; this page cannot tell more.'};
}
