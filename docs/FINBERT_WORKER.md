# Optional private FinBERT inference

The optional sentiment service is intentionally separate from LightGBM/DuckDB to avoid running both auxiliary workloads on a small host. Provision a trusted ProsusAI/finbert safetensors checkpoint (including config and tokenizer files) at runtime/ai/finbert, review the model license and hashes, and ensure the container user can read that directory. The model is mounted read-only, downloads and remote model code are disabled. On the AI host:

```sh
bash deploy.sh research-disable
bash deploy.sh sentiment-enable
```

Stop with `bash deploy.sh sentiment-disable` before enabling the research worker. Installer checks disk and running auxiliary services. The CPU image pins torch 2.9.1 (official CPU wheel index) and Transformers 4.57.3; dependency/image security review and actual model benchmark remain required. No model weights are downloaded by the application.

The News page can explicitly authorize automatic processing of previously stored eligible articles, up to five every two minutes, or process the next batch immediately. Only article ID, heading, summary and text hash are transmitted over signed HTTPS to the paired AI gateway, which proxies to private loopback port 8767. The Core validates exact returned IDs, hashes, labels and score sums before transactional persistence. Paired classifier output is labeled unverified, separately from owner-imported reports. Restart or AI pairing change disables automatic processing. Disabling prevents starting subsequent batches; already transmitted data cannot be recalled. If a stored article changes or expires during inference, the entire import is rejected. No new news provider, trading order, execution signal or claim of actual classifier accuracy is introduced. CI mocks inference, not model weights. Actual CPU image build and provider entitlements require host verification.
