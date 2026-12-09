# Technical indicators and strategy templates

The shared validated DSL supports OHLC, volume, SMA, EMA, Wilder RSI, Wilder ATR, volume SMA, trailing high/low, percentage momentum, population-standard-deviation Bollinger bands, EMA-based MACD line/signal/histogram, ATR Supertrend and session-reset cumulative typical-price VWAP. Periods 2–500; MACD fast < slow; bounded multipliers. Null warm-up never matches a comparison. All use current and earlier closed candles only. VWAP is an approximation using supplied bar OHLCV, resets at IST calendar-day boundaries, and requires intraday bars for meaningful session interpretation. Missing candles are not reconstructed; indicator outputs depend on the supplied history and sampling interval.

The visual builder includes nine configurable educational templates. They populate rules only, not risk capital or publication authorization. No opening-range breakout, lagged extrema breakout, market-regime classifier or ML-filter template is asserted implemented. Strategy DSL validation remains authoritative on the Core; the AI gateway produces candidates only.

Existing saved backtests remain historical artifacts. New indicator formulas and parameters are tested with known values, warm-up checks and prefix-invariance tests. No model or strategy is represented as profitable.
