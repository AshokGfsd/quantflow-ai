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
