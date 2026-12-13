# Private historical archive (AI host)

The Connections page exports normalized authorized historical responses. On the AI host, use a dedicated virtual environment and local directory. The offline archive uses DuckDB 1.4.5 (verified package release) and writes genuine compressed Parquet or the exact OHLCV JSON used by the backtest and ML research modules. It never receives broker credentials or connects to a provider. Imported metadata is owner-supplied and unverified; no signed provenance is asserted.

```sh
python3 -m venv .venv-archive
. .venv-archive/bin/activate
pip install --only-binary=:all: -r services/historical-archive/requirements.txt
mkdir -p runtime/history
chmod 700 runtime/history
python services/historical-archive/archive.py --db runtime/history/archive.duckdb import /private/quantflow-history.json
python services/historical-archive/archive.py --db runtime/history/archive.duckdb inventory
python services/historical-archive/archive.py --db runtime/history/archive.duckdb export upstox 'NSE_EQ|INE002A01018' 1m 2026-12-09 2026-12-09 runtime/history/candles.json
python services/historical-archive/archive.py --db runtime/history/archive.duckdb export upstox 'NSE_EQ|INE002A01018' 1m 2026-12-09 2026-12-09 runtime/history/candles.parquet --format parquet
```

Example instrument and date are illustrative. Imports validate exact schema, ascending timestamps, date bounds, prices and volume; provider/instrument/interval/timestamp is a unique series key. Duplicate overlapping data is accepted without double counting, while any conflicting candle aborts the entire batch. The archive retains an input hash, retrieval declaration and import counts. No automatic corrections or gap filling. Export hashes identify both canonical dataset and output file, and existing outputs are never overwritten.

Bounded for small hosts: 2 CPU threads, 512 MB DuckDB memory target, 20,000 rows per import, 2 million total rows, 10,000 import records, 100,000 rows per export. Use a single local archive process; concurrent cross-process writes are not supported. Transfer and backup only as permitted by your data license; broker entitlements are not verified by the archive. Automated signed inter-server synchronization, scheduling, retention policies, archive backup and dashboard inventory remain pending. See https://pypi.org/project/duckdb/1.4.5/ and https://duckdb.org/docs/stable/data/parquet/overview .

## Backtests from the archive

The **Backtesting** tab can read candles straight from the archive instead of pasted JSON. Choose an archived series and a first and last day (IST); **Check range** shows how many candles that holds. Running the backtest then loads the candles on the server.

- **Path:** Core validates the request against the archive's inventory, then calls the signed gateway path `POST /v1/archive/candles`. The gateway relays it to the private research worker (`POST /archive/candles`), which only reads. Nothing in the archive changes.
- **Limits:** at most 5,000 candles per run, the same as a pasted backtest. For 1-minute bars that is about 13 trading days. A longer range is refused with advice to choose fewer days. Core refuses a series that is not in the archive and a range outside the days it holds.
- **Busy worker:** while a training job runs, the worker answers busy and the page says the range could not be returned and to try again later. The gateway does not pass the worker's reason through, so one message covers too many candles and a busy worker.
- **Data source:** the archive holds what you imported. It is not checked against an exchange. The saved report says `OWNER_ARCHIVE_UNVERIFIED` and shows the series, the days and the candle count, and the Backtesting page repeats this under the report heading. Pasted candles are shown as supplied by you.
- **Prices:** archive candles are integer paise, the same format the backtest expects, so nothing is converted.
- **API:** `POST /api/ai/archive/candles` with `{provider, instrument, interval, first, last}` returns `{candles, source}`. `POST /api/research/backtest` accepts either `candles` or `archive` (the same five fields), never both.

The archive and worker tests (`services/historical-archive`) now run in the `ml-research` CI job.

