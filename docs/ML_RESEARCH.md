# Offline ML research

Use a Python 3.12 virtual environment on the AI server, install services/ml-engine/requirements.txt, and run:

```sh
python services/ml-engine/research.py --root runtime/ml train authorized-candles.json --cost-bps 10
python services/ml-engine/research.py --root runtime/ml inspect RUN_ID
python services/ml-engine/research.py --root runtime/ml predict RUN_ID authorized-candles.json
```

Cost is an explicit illustrative round-trip assumption, not a broker fee schedule. Features use completed candles only; target is the next-open to subsequent-open return after the cost assumption. Training/validation/test are chronological, with a two-row purge between partitions. Reports compare actual LightGBM holdout metrics with a constant-probability baseline; they are not profitability claims. Artifacts are saved as native LightGBM text (not pickle), with SHA-256 integrity checks. Do not import untrusted artifacts. CI trains on synthetic test fixtures only. No calibrated probabilities, XGBoost comparison, remote dashboard training control, production approval or live inference path yet. Run training outside trading hours and respect RAM limits.

Saved runs now include three expanding-window test folds comparing LightGBM against constant probability and logistic regression. Test labels never cross the validation boundary. The local operator may review and promote only a research model that beats both baselines on Brier score in every fold and satisfies explicitly chosen minimum test observations and maximum Brier score. No model is automatically promoted.

```sh
python services/ml-engine/registry.py --root runtime/ml promote RUN_ID --min-test-rows MIN_ROWS --max-brier MAX_SCORE --confirm APPROVE_RESEARCH_ONLY
python services/ml-engine/registry.py --root runtime/ml status
python services/ml-engine/registry.py --root runtime/ml predict authorized-candles.json
python services/ml-engine/registry.py --root runtime/ml revoke
```

The pointer binds the report and model hashes, but this is local artifact integrity, not independent provenance certification. A promoted research model cannot place orders. Synthetic CI data does not establish trading performance.

## XGBoost comparison

Each training run also trains an XGBoost model (`xgboost-cpu` 3.4.1, CPU only) on exactly the same rows: the same training, validation and untouched test splits, and the same three walk-forward folds. Its settings mirror LightGBM's: depth 4 (about 15 leaves), learning rate 0.05, minimum leaf weight 20, up to 150 rounds with early stopping after 15 on the validation rows, 2 threads and a fixed seed, so results repeat.

The report adds:

- `xgboost`: XGBoost's test metrics and rounds used.
- `walkForward.folds[].xgboost`: XGBoost's metrics for each fold.
- `modelComparison`: which library had the lower log loss and Brier score on the holdout, the differences, and how many folds each won on log loss.

The ML Research page shows this as a table for each finished run. Runs trained before this change show no table.

**XGBoost is a comparison only.** Its model is never saved, approved or used for predictions. Approval still requires LightGBM to beat the constant and logistic baselines on every fold. If XGBoost keeps winning on your own archived data across many runs and instruments, that is a reason to consider making it a full model, but one holdout is not.
