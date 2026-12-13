// Virtual account reset (master plan §21). The ledger is not deleted: fills, positions and
// pending orders move to a halted archive account (owner:archived:<ms>) that stays readable
// for the trade journal and tax export, and the owner account starts again with fresh cash.
// Settings (risk limits, loss limits, cost model, entry controls) stay with the owner account.
export const RESET_CONFIRMATION = 'RESET_PAPER_ACCOUNT';
const MAX_CASH = 10n ** 13n; // ₹10,000 crore in paise, well inside the BIGINT columns
export const archiveId = ms => 'owner:archived:' + ms;
export const isArchiveId = v => typeof v === 'string' && /^owner:archived:[0-9]{13}$/.test(v);

export function resetInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Invalid account reset');
  if (input.confirmation !== RESET_CONFIRMATION) throw Error('Invalid account reset confirmation');
  if (typeof input.cash !== 'string' || !/^[1-9][0-9]{0,13}$/.test(input.cash) || BigInt(input.cash) > MAX_CASH) throw Error('Invalid starting cash: give whole paise, at most ₹10,000 crore');
  return {cash: BigInt(input.cash)};
}

async function columns(c, table) {
  const [rows] = await c.execute('SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION', [table]);
  if (!rows.length || !rows.some(r => r.name === 'account_id')) throw Error('Invalid ledger table ' + table);
  return rows.map(r => r.name);
}
// Copies every row of the owner into the archive account, column by column.
async function copy(c, table, to) {
  const cols = await columns(c, table), list = cols.map(n => '`' + n + '`').join(',');
  const select = cols.map(n => n === 'account_id' ? '?' : '`' + n + '`').join(',');
  await c.execute(`INSERT INTO \`${table}\` (${list}) SELECT ${select} FROM \`${table}\` WHERE account_id='owner'`, [to]);
}

export async function resetPaperAccount(pool, input, {clock = Date.now, guard = async () => {}} = {}) {
  const {cash} = resetInput(input);
  await guard();
  const c = await pool.getConnection();
  try {
    await c.beginTransaction();
    const [[account]] = await c.execute("SELECT * FROM paper_accounts WHERE id='owner' FOR UPDATE");
    if (!account) throw Error('Unknown paper account');
    const now = clock(), to = archiveId(now);
    const [[{fills}]] = await c.execute("SELECT COUNT(*) AS fills FROM paper_fills WHERE account_id='owner'");
    const [[{positions}]] = await c.execute("SELECT COUNT(*) AS positions FROM paper_positions WHERE account_id='owner'");
    const [[{pending}]] = await c.execute("SELECT COUNT(*) AS pending FROM paper_pending_orders WHERE account_id='owner' AND state IN ('OPEN','TRIGGERED','PARTIALLY_FILLED')");
    // 1. Archive account, halted so nothing can trade on it.
    await c.execute('INSERT INTO paper_accounts (id,initial_cash,cash,max_order_value,max_position_quantity,max_quote_age_ms,halted) VALUES (?,?,?,?,?,?,TRUE)',
      [to, account.initial_cash, account.cash, account.max_order_value, account.max_position_quantity, account.max_quote_age_ms]);
    // 2. Parents first, so the moved child rows always point at an existing parent.
    await copy(c, 'paper_fills', to);
    await copy(c, 'paper_pending_orders', to);
    // 3. Children move in place (keeping the global fill sequence numbers).
    for (const table of ['paper_fill_sequence', 'paper_fill_costs', 'paper_fill_charges', 'paper_pending_fills', 'paper_positions'])
      await c.execute(`UPDATE \`${table}\` SET account_id=? WHERE account_id='owner'`, [to]);
    // Open pending orders in the archive can never fill there; close them.
    await c.execute("UPDATE paper_pending_orders SET state='CANCELLED' WHERE account_id=? AND state IN ('OPEN','TRIGGERED','PARTIALLY_FILLED')", [to]);
    await c.execute("DELETE FROM paper_pending_orders WHERE account_id='owner'");
    await c.execute("DELETE FROM paper_fills WHERE account_id='owner'");
    // 4. Fresh start.
    await c.execute("UPDATE paper_accounts SET initial_cash=?, cash=?, halted=FALSE WHERE id='owner'", [cash.toString(), cash.toString()]);
    await c.execute('INSERT INTO paper_account_resets (archived_account_id,reset_at_ms,previous_initial_cash,final_cash,fills,open_positions,open_pending,new_initial_cash) VALUES (?,?,?,?,?,?,?,?)',
      [to, String(now), account.initial_cash, account.cash, Number(fills), Number(positions), Number(pending), cash.toString()]);
    await c.commit();
    return {archivedAccountId: to, resetAt: now, fills: Number(fills), openPositions: Number(positions), openPending: Number(pending), previousCash: String(account.cash), newCash: cash.toString()};
  } catch (e) { try { await c.rollback(); } catch { c.destroy(); } throw e; } finally { c.release(); }
}

export async function listResets(pool) {
  const [rows] = await pool.execute('SELECT * FROM paper_account_resets ORDER BY reset_at_ms DESC LIMIT 50');
  return rows.map(r => ({archivedAccountId: r.archived_account_id, resetAt: Number(r.reset_at_ms), previousInitialCash: String(r.previous_initial_cash), finalCash: String(r.final_cash),
    fills: Number(r.fills), openPositions: Number(r.open_positions), openPending: Number(r.open_pending), newInitialCash: String(r.new_initial_cash)}));
}
