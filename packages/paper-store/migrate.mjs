import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
export const migrationNames=Object.freeze(['001_paper.sql','002_strategy_library.sql','003_ai_connections.sql','004_brokers.sql','005_risk_research.sql','006_sandbox_news.sql','007_automation.sql','008_telegram.sql','009_news_sentiment.sql','010_paper_accounting.sql','011_paper_runner.sql','012_backtest_runs.sql','013_watchlists.sql','014_paper_fill_costs.sql','015_paper_auto_baskets.sql','016_paper_pending.sql','017_paper_portfolio_limits.sql','018_sentiment_provenance.sql','019_independent_paper_assignments.sql','020_paper_auto_protection.sql','021_archive_sync.sql','022_exchange_calendar.sql','023_paper_daily_marked_loss.sql','024_paper_entry_controls.sql','025_paper_entry_stops.sql','026_paper_cost_model.sql','027_core_ml_models.sql','028_decision_records.sql','029_compliance_settings.sql','030_broker_token_automation.sql','031_broker_analytics_tokens.sql','032_strategy_audit_actions.sql','033_audit_and_security_events.sql','034_scheduled_jobs.sql','035_telegram_settings.sql','036_paper_account_resets.sql','037_strategy_states.sql','038_ai_conversations.sql','039_ai_key_rotation.sql','040_data_retention.sql','041_nodes_health_backups.sql','042_instruments_model_registry.sql','043_users.sql','044_news_feeds.sql','045_model_paper_check.sql']);
export async function expectedMigrations(){
 return Promise.all(migrationNames.map(async name=>({name,checksum:createHash('sha256').update(await readFile(new URL('../../database/migrations/'+name,import.meta.url),'utf8')).digest('hex')})));
}
export async function verifySchema(pool){
 const expected=await expectedMigrations();
 const [rows]=await pool.query('SELECT name,checksum FROM schema_migrations');
 if(!Array.isArray(rows)||rows.length!==expected.length)throw Error('Database migration set differs from application');
 const actual=new Map(rows.map(r=>[r.name,r.checksum]));
 if(expected.some(r=>actual.get(r.name)!==r.checksum))throw Error('Database migration checksum mismatch');
 return {appliedMigrations:expected.length};
}
export async function migratePaper(pool){
 const c=await pool.getConnection();
 let locked=false;
 try {
  const [[result]]=await c.query("SELECT GET_LOCK('quantflow_schema_v1',15) AS acquired");
  if(Number(result.acquired)!==1)throw Error('Migration lock unavailable');
  locked=true;
  await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(120) PRIMARY KEY, checksum CHAR(64) NOT NULL, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB');
  for(const name of migrationNames){
   const sql=await readFile(new URL('../../database/migrations/'+name,import.meta.url),'utf8');
   const checksum=createHash('sha256').update(sql).digest('hex');
   const [previous]=await c.execute('SELECT checksum FROM schema_migrations WHERE name=?',[name]);
   if(previous.length){if(previous[0].checksum!==checksum)throw Error('Migration checksum mismatch: '+name);continue;}
   for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean))await c.query(statement);
   await c.execute('INSERT INTO schema_migrations (name,checksum) VALUES (?,?)',[name,checksum]);
  }
 }finally{
  try{if(locked)await c.query("SELECT RELEASE_LOCK('quantflow_schema_v1')");}catch{c.destroy();}
  c.release();
 }
}
