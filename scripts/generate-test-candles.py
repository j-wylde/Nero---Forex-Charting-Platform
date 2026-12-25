"""Regenerates tests/fixtures/candles.json, the input of the indicator tests.

The input is a seeded random walk used only as a test input. It is not market data.
tests/indicators.test.ts computes the TA-Lib reference from it with the `ta-lib` npm package.
Run: pip install numpy && python3 scripts/generate-test-candles.py
"""
import json
import pathlib

import numpy as np

rng = np.random.default_rng(7)
n = 600
close = 100 + np.cumsum(rng.normal(0, 0.8, n))
open_ = np.concatenate([[100], close[:-1]]) + rng.normal(0, 0.2, n)
high = np.maximum(open_, close) + rng.uniform(0.05, 0.9, n)
low = np.minimum(open_, close) - rng.uniform(0.05, 0.9, n)
volume = rng.integers(100, 5000, n).astype(float)

candles = [
    {"time": 1_700_000_000 + i * 3600, "open": float(open_[i]), "high": float(high[i]),
     "low": float(low[i]), "close": float(close[i]), "volume": float(volume[i])}
    for i in range(n)
]
out = pathlib.Path(__file__).parent.parent / "tests" / "fixtures" / "candles.json"
out.write_text(json.dumps({"candles": candles}))
print(out)
