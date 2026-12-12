// Reads /api/ai/chat-stream and builds the answer as events arrive.
export async function streamChat(payload, {onUpdate, signal, fetcher = fetch}) {
  const r = await fetcher('/api/ai/chat-stream', {method: 'POST', cache: 'no-store', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload), signal});
  if (r.status === 401) window.dispatchEvent(new Event('qf-session-expired'));
  if (!r.ok || !(r.headers.get('content-type') || '').startsWith('application/x-ndjson')) {
    const data = await r.json().catch(() => ({}));
    throw Error(data.error || 'Request failed');
  }
  const answer = {text: '', model: payload.model, requestedModel: payload.model, fallbackUsed: false, outputWarnings: [], untrustedInstructionsDetected: 0};
  const reader = r.body.getReader(), decoder = new TextDecoder();
  let buffer = '';
  const apply = e => {
    if (e.type === 'context') answer.context = e.context;
    else if (e.type === 'meta') Object.assign(answer, {model: e.model, requestedModel: e.requestedModel, fallbackUsed: e.fallbackUsed});
    else if (e.type === 'delta') answer.text += e.text;
    else if (e.type === 'done') { Object.assign(answer, {outputWarnings: e.outputWarnings ?? [], untrustedInstructionsDetected: e.untrustedInstructionsDetected ?? 0}); answer.complete = true; }
    else if (e.type === 'error') answer.error = e.error;
  };
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, {stream: true});
      let n;
      while ((n = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, n); buffer = buffer.slice(n + 1); if (line.trim()) { apply(JSON.parse(line)); onUpdate({...answer}); } }
    }
  } catch (e) {
    if (signal?.aborted) { answer.error = 'Stopped'; return answer; }
    throw e;
  }
  if (!answer.complete && !answer.error) answer.error = 'Answer ended early; it may be incomplete';
  return answer;
}
