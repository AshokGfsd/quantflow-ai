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

## Scoring on Trading Core

The approved research model can be copied to Trading Core, so scoring keeps working when the AI server is down. Use **ML Research → Model on Trading Core**, or `POST /api/ml/core-model/sync` with `{"confirmation": "INSTALL_APPROVED_RESEARCH_MODEL_ON_CORE"}`.

- **Transfer:** Core fetches `GET /v1/ml/export` over the signed AI link. The research worker exports only the currently approved model, after re-checking its integrity. Core verifies the SHA-256 of the model text, the feature list and the model format, then stores it in `core_ml_models` (migration 027).
- **Evaluation:** `packages/ml/lightgbm.mjs` evaluates LightGBM v4 text models (binary objective, numerical splits) in JavaScript, and ports the seven research features. Its unit tests compare raw and calibrated probabilities with LightGBM 4.6.0 output on a fixture to within 1e-12. The ml-research CI job checks the committed fixture still matches the pinned LightGBM; if it fails, run `python services/ml-engine/export_fixture.py packages/ml/fixtures`.
- **Scoring:** `POST /api/ml/core-predict` fetches authorized history through the broker on Core and scores the latest candle. It works only for the model's own provider, instrument and interval, on candles newer than its training data, and needs at least 21 candles.
- **Limits:** the stored model text is re-hashed on load. A score is research output only (`executionAllowed: false`). Removing the approval on the AI server does not remove the Core copy; use **Remove from Core**.

## XGBoost comparison

Each training run also trains an XGBoost model (`xgboost-cpu` 3.4.1, CPU only) on exactly the same rows: the same training, validation and untouched test splits, and the same three walk-forward folds. Its settings mirror LightGBM's: depth 4 (about 15 leaves), learning rate 0.05, minimum leaf weight 20, up to 150 rounds with early stopping after 15 on the validation rows, 2 threads and a fixed seed, so results repeat.

The report adds:

- `xgboost`: XGBoost's test metrics and rounds used.
- `walkForward.folds[].xgboost`: XGBoost's metrics for each fold.
- `modelComparison`: which library had the lower log loss and Brier score on the holdout, the differences, and how many folds each won on log loss.

The ML Research page shows this as a table for each finished run. Runs trained before this change show no table.

**XGBoost is a comparison only.** Its model is never saved, approved or used for predictions. Approval still requires LightGBM to beat the constant and logistic baselines on every fold. If XGBoost keeps winning on your own archived data across many runs and instruments, that is a reason to consider making it a full model, but one holdout is not.

## Training hours

To keep the AI server free for chat, explanations and scanning while the market is open, model training runs outside the regular NSE session (09:15–15:30 IST on trading days, from the exchange calendar) by default:

- **ML Research training:** `POST /api/ai/ml/train` is refused during the session unless the request sets `"duringMarketHours": true` (the **Train during market hours** box). Core strips the flag before forwarding the job to the AI server.
- **Continuous candidate research:** the hourly check records `DEFERRED_MARKET_HOURS` during the session and trains on the first check after the close.

Weekends and NSE holidays are not market hours.

## Model registry on the Trading Core

Each model installed on the Trading Core is recorded in `core_ml_model_registry` (migration 042), along with its model text, SHA-256, metadata and status (Active, Replaced or Removed). The registry keeps the active model and the 10 most recent others. Installing the same model again keeps a single entry.

**Make active** (in Model on Trading Core → Model registry) reinstalls an earlier model without the AI server. Like an install, it needs the same confirmation. It checks the stored hash and that the model parses, and refuses the model if either fails. Removing the model from Core marks it Removed in the registry.
