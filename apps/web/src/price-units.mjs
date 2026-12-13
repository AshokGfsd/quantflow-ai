// Operands whose values are prices in paise. A constant compared with one of these is entered in rupees.
export const PRICE_KINDS = ['close', 'open', 'high', 'low', 'vwap', 'sma', 'ema', 'highestHigh', 'lowestLow', 'bollingerUpper', 'bollingerLower', 'supertrend', 'atr', 'macd', 'macdSignal', 'macdHistogram', 'openingRangeHigh', 'openingRangeLow'];
export const isPriceKind = kind => PRICE_KINDS.includes(kind);
