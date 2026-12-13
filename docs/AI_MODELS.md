# AI models

QuantFlow uses three different kinds of model. They are separate, and none of them can place an order.

| Kind | Where it runs | Used for | Docs |
| --- | --- | --- | --- |
| Language model (Ollama, for example `qwen3.5:4b`) | AI server | Chat, strategy ideas, the read-only research assistant, JSON strategy generation | `AI_GATEWAY.md`, `AI_CONTEXT.md`, `AI_FALLBACK.md` |
| LightGBM classifier | Trained in the research worker, scored in Core | A probability that a strategy may use as a filter | `ML_RESEARCH.md`, `ML_MONITORING.md`, `CANDIDATE_RETRAINING.md` |
| FinBERT | A separate worker | Sentiment of news and Telegram text | `FINBERT_WORKER.md`, `TELEGRAM_FINBERT.md` |

## Language models

- Only models named in `QF_AI_MODELS` can be used. The AI Workspace **Model manager** can download, load, unload, benchmark and remove them.
- The benchmark runs four fixed probes (speed, a JSON trade signal, Tamil text, arithmetic) with temperature 0. It measures this machine; it does not say a model trades well.
- The gateway sends `think:false` for Qwen3.5. Other families were not checked for this option.
- A fallback chat model is used only when the owner has selected one.

## LightGBM models

- A model is trained on archived or supplied candles, with walk-forward evaluation and calibration.
- Core stores its registry (`core_ml_model_registry`). A model never used before must pass a **paper check** on live paper predictions before it can be activated (`ML_RESEARCH.md`). A model can also be rejected explicitly. Check `ML_RESEARCH.md` for exactly what happens to the active model.
- Approval is for research and paper use. Nothing here is evidence of profit.

## FinBERT

- Runs on its own and returns sentiment labels. Tamil news items are left out of the sentiment export.
- The tests use a mocked service. Real FinBERT weights were not available to test with, so accuracy and the pinned transformers and torch versions are unverified (tracker QF-131).

## Limits to keep in mind

- No model's accuracy on real market data has been measured by this project.
- The AI server returns text and numbers. Core decides what to do with them, and live orders are locked.
