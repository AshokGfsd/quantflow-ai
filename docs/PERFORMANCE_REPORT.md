# Performance report (QF-123)

Measured against the engineering budgets in section 35 of the plan. The budgets are targets, not guarantees.

**These numbers come from a development sandbox, not from the two Instabox servers.** The plan asks for measurements on the real two-server infrastructure. That has not been done, so every figure here is a lower bound on what the servers will show. Run the benchmark on the servers (below) to get the figures that count.

## Where it was measured

- 2 vCPU Intel Xeon at 2.1 GHz, 7.8 GB memory, Node 22.23.5 on Linux.
- MySQL 8.0.46 on the same machine, reached over loopback with TLS.
- 2,000 timed runs after a warm-up for each in-memory operation. The database and HTTP rows use 500 runs. The 5,000-candle row uses 300.
- Measured on 2026-12-13 with `node --experimental-strip-types scripts/benchmark.mjs --model <model.txt>`.

## Results

All times are milliseconds. A row with no budget has no target in the plan.

| Operation | What was timed | p50 | p95 | p99 | Budget (p95) |
| --- | --- | ---: | ---: | ---: | ---: |
| Indicator calculation | 6 indicators (EMA 9 and 21, RSI 14, ATR 14, MACD, VWAP) over one session of 375 one-minute candles | 0.053 | 0.187 | 0.338 | 5 |
| Indicator calculation | The same six over 5,000 candles | 0.671 | 0.887 | 1.213 | none |
| Rule evaluation | One paper decision (`decidePaper`): EMA crossover with a volume filter, 375 candles | 0.078 | 0.121 | 0.257 | 10 |
| LightGBM inference | Features from 21 candles, 300-tree model, calibration | 0.008 | 0.013 | 0.029 | 20 |
| Risk validation | Paper engine limit checks and fill arithmetic (`executePaper`), in memory | 0.001 | 0.001 | 0.002 | 5 |
| Statutory charges | `equityCharges` for one fill | 0.002 | 0.002 | 0.005 | none |
| Internal order preparation | A durable paper order: validate, price, charge and commit to MySQL | 3.035 | 5.556 | 8.140 | 50 |
| Dashboard API | `GET /api/health` over loopback HTTP | 0.770 | 1.107 | 2.832 | 100 |
| Dashboard API | `GET /api/paper/account` | 1.716 | 3.099 | 5.310 | 100 |
| Dashboard API | `GET /api/paper/accounting` | 1.752 | 2.926 | 5.343 | 100 |

Every measured operation is under its budget, with at least a factor of 8 to spare at p95 in this environment.

## What the rows do and do not show

- **Indicators are recomputed on every call.** Inside one strategy compile each series is cached, but nothing carries across candles, so the "cached" and "incremental" wording in the plan is not implemented. At 0.2 ms for a full session this does not matter yet. It would for thousands of strategies.
- **The 300-tree model was made for this test.** It was trained with LightGBM 4.6 on synthetic random data (31 leaves, 20,000 rows) to get a realistic size. It is not a trading model. The 6-tree fixture model took under 0.01 ms at p95 in the runs made while developing this, so cost grows with the number of trees. Check the figure again with a real approved model.
- **"Risk validation" is the paper engine's order checks** (order value, position size, quote age, funds). The compliance and risk-limit checks that run around an order, in the runner and in the API, are not timed separately. They are part of the durable order row.
- **"Internal order preparation"** is measured as the whole durable paper order, which is more than preparation. On the servers MySQL runs in a container, so expect more than 3 ms.
- **The dashboard endpoints are not cached.** They read MySQL on each request. The loopback HTTP time excludes the network, TLS to the browser and the Instabox proxy.
- **The benchmark leaves a `bench-` paper account and an `owner` account** in the database it uses, so it runs only on a database whose name ends in `_test` or `_bench`.

## Not measured

- **Dashboard event propagation (target p95 under 250 ms).** The dashboard polls with timers and has no push channel, so there is no propagation time to measure. The limit on freshness is the polling interval of each page.
- **Market feed latency, server-to-server latency, broker request latency, broker acknowledgement latency and exchange execution latency.** These need the real servers, a broker account and live market hours.
- **AI inference latency of the language models.** Ollama is not available in the sandbox. The AI page has a benchmark that times four fixed probes on the real AI server; use that.

## Running it again

```sh
node --experimental-strip-types scripts/benchmark.mjs                    # in-memory operations only
QF_DB_* ... node --experimental-strip-types scripts/benchmark.mjs --json # add database and HTTP rows on a *_test database
node --experimental-strip-types scripts/benchmark.mjs --model runtime/model.txt   # use a real LightGBM model
```

`packages/perf/budget.test.mjs` runs in `npm test`. It fails if the indicator, rule, inference or risk operations exceed their budgets. These take well under a millisecond, so a failure means a real slowdown, not CI noise.
