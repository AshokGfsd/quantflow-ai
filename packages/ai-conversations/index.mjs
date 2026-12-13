// Saved AI research conversations (master plan §31). Stored only on the Trading Core, only
// when the owner turns saving on, and deleted on request. Nothing here is sent to the AI server.
import {randomUUID} from 'node:crypto';

export const MAX_CONVERSATIONS = 200, MAX_TURNS = 100;
const ID = /^[0-9a-f-]{36}$/;
const clean = (v, max) => typeof v === 'string' ? v.replace(/\u0000/g, '').slice(0, max) : '';

// Keeps only the fields the workspace shows; answers are model output and stay untrusted text.
export function savedAnswer(a) {
  if (!a || typeof a !== 'object' || Array.isArray(a) || typeof a.text !== 'string' || !a.text.trim()) throw Error('Invalid answer');
  const out = {text: clean(a.text, 20000)};
  for (const k of ['model', 'requestedModel']) if (typeof a[k] === 'string') out[k] = clean(a[k], 100);
  for (const k of ['fallbackUsed', 'untrustedInstructionsDetected']) if (typeof a[k] === 'boolean') out[k] = a[k];
  if (Array.isArray(a.outputWarnings)) out.outputWarnings = a.outputWarnings.filter(w => typeof w === 'string').slice(0, 10).map(w => clean(w, 300));
  if (a.context && typeof a.context === 'object' && typeof a.context.scope === 'string') out.context = {scope: clean(a.context.scope, 40)};
  return out;
}

export class ConversationStore {
  constructor(pool, {clock = Date.now} = {}) { this.pool = pool; this.clock = clock; }

  async list() {
    const [rows] = await this.pool.execute('SELECT c.id, c.title, c.created_at_ms, c.updated_at_ms, COUNT(t.seq) AS turns FROM ai_conversations c LEFT JOIN ai_conversation_turns t ON t.conversation_id = c.id GROUP BY c.id ORDER BY c.updated_at_ms DESC LIMIT 200');
    return rows.map(r => ({id: r.id, title: r.title, createdAt: Number(r.created_at_ms), updatedAt: Number(r.updated_at_ms), turns: Number(r.turns)}));
  }

  async get(id) {
    if (typeof id !== 'string' || !ID.test(id)) throw Error('Invalid conversation');
    const [[c]] = await this.pool.execute('SELECT * FROM ai_conversations WHERE id=?', [id]);
    if (!c) throw Error('Invalid conversation');
    const [turns] = await this.pool.execute('SELECT seq, question, answer, created_at_ms FROM ai_conversation_turns WHERE conversation_id=? ORDER BY seq', [id]);
    return {id: c.id, title: c.title, createdAt: Number(c.created_at_ms), updatedAt: Number(c.updated_at_ms),
      turns: turns.map(t => ({seq: Number(t.seq), question: t.question, answer: typeof t.answer === 'string' ? JSON.parse(t.answer) : t.answer, createdAt: Number(t.created_at_ms)}))};
  }

  // Adds one finished exchange. Without a conversation ID a new conversation starts, titled
  // from the first question.
  async addTurn({conversationId = null, question, answer}) {
    const q = clean(question, 2000).trim();
    if (!q) throw Error('Invalid question');
    const a = savedAnswer(answer), now = this.clock();
    const c = await this.pool.getConnection();
    try {
      await c.beginTransaction();
      let id = conversationId;
      if (id === null) {
        const [[{n}]] = await c.execute('SELECT COUNT(*) AS n FROM ai_conversations');
        if (Number(n) >= MAX_CONVERSATIONS) throw Error('Invalid operation: 200 saved conversations reached; delete older ones first');
        id = randomUUID();
        await c.execute('INSERT INTO ai_conversations (id, title, created_at_ms, updated_at_ms) VALUES (?,?,?,?)', [id, q.replace(/\s+/g, ' ').slice(0, 80), String(now), String(now)]);
      } else {
        if (typeof id !== 'string' || !ID.test(id)) throw Error('Invalid conversation');
        const [[row]] = await c.execute('SELECT id FROM ai_conversations WHERE id=? FOR UPDATE', [id]);
        if (!row) throw Error('Invalid conversation');
      }
      const [[{last}]] = await c.execute('SELECT COALESCE(MAX(seq),0) AS last FROM ai_conversation_turns WHERE conversation_id=?', [id]);
      if (Number(last) >= MAX_TURNS) throw Error('Invalid operation: a conversation keeps at most 100 exchanges; start a new one');
      await c.execute('INSERT INTO ai_conversation_turns (conversation_id, seq, question, answer, created_at_ms) VALUES (?,?,?,?,?)', [id, Number(last) + 1, q, JSON.stringify(a), String(now)]);
      await c.execute('UPDATE ai_conversations SET updated_at_ms=? WHERE id=?', [String(now), id]);
      await c.commit();
      return {conversationId: id, seq: Number(last) + 1};
    } catch (e) { try { await c.rollback(); } catch { c.destroy(); } throw e; } finally { c.release(); }
  }

  async rename(id, title) {
    const t = clean(title, 80).trim();
    if (!t) throw Error('Invalid title');
    const [r] = await this.pool.execute('UPDATE ai_conversations SET title=? WHERE id=?', [t, typeof id === 'string' && ID.test(id) ? id : '']);
    if (!r.affectedRows) throw Error('Invalid conversation');
    return this.get(id);
  }

  async remove(id) {
    if (typeof id !== 'string' || !ID.test(id)) throw Error('Invalid conversation');
    await this.pool.execute('DELETE FROM ai_conversation_turns WHERE conversation_id=?', [id]);
    const [r] = await this.pool.execute('DELETE FROM ai_conversations WHERE id=?', [id]);
    if (!r.affectedRows) throw Error('Invalid conversation');
    return {removed: id};
  }
}
