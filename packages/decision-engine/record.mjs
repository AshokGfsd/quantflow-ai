// Summary fields of an automated paper decision, stored as columns so the journal can sort and filter on them.
export const RISK_RESULTS = Object.freeze(['PASSED', 'BLOCKED', 'UNCONFIRMED', 'NOT_EVALUATED']);

export function decisionColumns(report) {
  const m = report?.model, risk = report?.risk?.result, ms = report?.timing?.processingMs;
  const probability = m?.status === 'SCORED' ? (m.calibratedProbability ?? m.rawProbability) : null;
  return [
    typeof m?.modelId === 'string' ? m.modelId.slice(0, 64) : null,
    typeof probability === 'number' && Number.isFinite(probability) && probability >= 0 && probability <= 1 ? probability : null,
    RISK_RESULTS.includes(risk) ? risk : null,
    Number.isSafeInteger(ms) && ms >= 0 && ms < 4_294_967_296 ? ms : null,
  ];
}

// Risk outcome of a paper order attempt. `limit` is the named limit from riskLimitFrom when one blocked it.
export function riskOutcome({order, error = null, limit = null}) {
  if (!order) return {result: 'NOT_EVALUATED', reason: 'No order to check'};
  if (!error) return {result: 'PASSED', reason: 'All configured paper risk limits and entry controls passed'};
  if (limit) return {result: 'BLOCKED', limit: limit.key, reason: limit.label + ' reached'};
  if (/Insufficient virtual funds/.test(error.message ?? '')) return {result: 'BLOCKED', limit: 'funds', reason: 'Insufficient virtual funds'};
  return {result: 'UNCONFIRMED', reason: 'Execution blocked or commit not confirmed; inspect the paper ledger'};
}
