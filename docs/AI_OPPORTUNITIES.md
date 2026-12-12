# AI Opportunities

**Intelligence → AI Opportunities** shows the [scanner](SCANNER.md)'s top 8 instruments as cards. Each card shows the score, last close and change, regime, RSI, relative volume, any strategy signals and the points from each score component. Nothing on this page places or suggests orders.

## AI explanations

- **Explain with AI** asks your paired AI server why an instrument ranks where it does, what would weaken the setup, and which risks to check before a paper trade.
- **Compare the top three** asks what separates the leaders.
- Both prompts tell the model not to give buy or sell instructions and not to invent prices or news. Answers stream in and can be stopped.

Each request sends a read-only **scanner ranking snapshot** (context scope `opportunities`, source `SCANNER_RANKING_CLOSED_5M_CANDLES`), and only after you tick the consent box. The snapshot holds the top 8 results only: rank, instrument key, score and component points, last close and change, regime, ADX, RSI, 20-candle return, relative volume, and strategy names. No candles, broker data, credentials or order tools are included.

The snapshot is fenced as untrusted data on the AI server like every other snapshot. Strategy names are user text, so any that look like instructions are flagged on the answer.

The same snapshot is also available in AI Workspace as **Scanner ranking**.

Explanations are unverified model output; check the numbers on the card and the chart. They are kept on the page only and disappear when you leave it.
