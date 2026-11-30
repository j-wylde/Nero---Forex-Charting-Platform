"""Regenerates tests/fixtures/talib.json from TA-Lib, an independent implementation.

The input is a seeded random walk used only as a test input. It is not market data.
Run: pip install TA-Lib numpy && python3 scripts/generate-indicator-reference.py
"""
import json
import pathlib

import numpy as np
import talib

rng = np.random.default_rng(7)
n = 600
close = 100 + np.cumsum(rng.normal(0, 0.8, n))
open_ = np.concatenate([[100], close[:-1]]) + rng.normal(0, 0.2, n)
high = np.maximum(open_, close) + rng.uniform(0.05, 0.9, n)
low = np.minimum(open_, close) - rng.uniform(0.05, 0.9, n)
volume = rng.integers(100, 5000, n).astype(float)

macd, signal, hist = talib.MACD(close, 12, 26, 9)
upper, middle, lower = talib.BBANDS(close, 20, 2, 2, 0)
slowk, slowd = talib.STOCH(high, low, close, 14, 3, 0, 3, 0)
aroondown, aroonup = talib.AROON(high, low, 14)

ref = {
    "sma": talib.SMA(close, 20), "ema": talib.EMA(close, 20), "wma": talib.WMA(close, 20),
    "rsi": talib.RSI(close, 14), "macd": macd, "macdSignal": signal, "macdHist": hist,
    "bbUpper": upper, "bbBasis": middle, "bbLower": lower, "stochK": slowk, "stochD": slowd,
    "atr": talib.ATR(high, low, close, 14), "cci": talib.CCI(high, low, close, 20),
    "willr": talib.WILLR(high, low, close, 14), "mom": talib.MOM(close, 10),
    "roc": talib.ROC(close, 9), "mfi": talib.MFI(high, low, close, volume, 14),
    "adx": talib.ADX(high, low, close, 14), "plusDi": talib.PLUS_DI(high, low, close, 14),
    "minusDi": talib.MINUS_DI(high, low, close, 14), "aroonUp": aroonup, "aroonDown": aroondown,
    "sar": talib.SAR(high, low, 0.02, 0.2), "stdev": talib.STDDEV(close, 20, 1),
    "obv": talib.OBV(close, volume),
}

def clean(values):
    return [None if np.isnan(v) else round(float(v), 10) for v in values]

candles = [
    {"time": 1_700_000_000 + i * 3600, "open": float(open_[i]), "high": float(high[i]),
     "low": float(low[i]), "close": float(close[i]), "volume": float(volume[i])}
    for i in range(n)
]
out = pathlib.Path(__file__).parent.parent / "tests" / "fixtures" / "talib.json"
out.write_text(json.dumps({"talib": talib.__version__, "candles": candles,
                           "reference": {k: clean(v) for k, v in ref.items()}}))
print(out)
