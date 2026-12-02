export interface Template {
  id: string;
  name: string;
  kind: 'Indicator' | 'Strategy';
  source: string;
}

export const TEMPLATES: readonly Template[] = [
  {
    id: 'ma-cross',
    name: 'Moving average cross',
    kind: 'Indicator',
    source: `//@version=6
indicator("MA cross", overlay=true)
fastLength = input.int(9, "Fast length", minval=1, maxval=500)
slowLength = input.int(21, "Slow length", minval=1, maxval=500)
fast = ta.ema(close, fastLength)
slow = ta.ema(close, slowLength)
up = ta.crossover(fast, slow)
down = ta.crossunder(fast, slow)

plot(fast, "Fast", color=color.blue)
plot(slow, "Slow", color=color.orange)
plotshape(up, title="Cross up", style=shape.triangleup, location=location.belowbar, color=color.green)
plotshape(down, title="Cross down", style=shape.triangledown, location=location.abovebar, color=color.red)
alertcondition(up, "Cross up", "Fast average crossed above slow")
alertcondition(down, "Cross down", "Fast average crossed below slow")
`,
  },
  {
    id: 'rsi',
    name: 'RSI with levels',
    kind: 'Indicator',
    source: `//@version=6
indicator("RSI zones", overlay=false)
length = input.int(14, "Length", minval=2, maxval=200)
upper = input.int(70, "Upper level", minval=50, maxval=100)
lower = input.int(30, "Lower level", minval=0, maxval=50)
value = ta.rsi(close, length)

plot(value, "RSI", color=color.purple, linewidth=2)
hline(upper, "Upper")
hline(lower, "Lower")
bgcolor(value > upper ? color.new(color.red, 85) : value < lower ? color.new(color.green, 85) : na)
alertcondition(ta.crossover(value, lower), "Leaving oversold", "RSI crossed back above the lower level")
alertcondition(ta.crossunder(value, upper), "Leaving overbought", "RSI crossed back below the upper level")
`,
  },
  {
    id: 'fvg',
    name: 'Fair value gap marker',
    kind: 'Indicator',
    source: `//@version=6
indicator("FVG marker", overlay=true)
minimum = input.float(0.25, "Minimum gap in ATRs", minval=0, maxval=10, step=0.05)
atrNow = ta.atr(14)

// A gap is confirmed once the third candle exists.
bullish = low > high[2] and low - high[2] > atrNow * minimum
bearish = high < low[2] and low[2] - high > atrNow * minimum

plotshape(bullish, title="Bullish gap", style=shape.circle, location=location.belowbar, color=color.green, text="FVG")
plotshape(bearish, title="Bearish gap", style=shape.circle, location=location.abovebar, color=color.red, text="FVG")
alertcondition(bullish or bearish, "New gap", "A fair value gap formed")
`,
  },
  {
    id: 'session',
    name: 'London and New York kill zones',
    kind: 'Indicator',
    source: `//@version=6
indicator("Kill zones", overlay=true)
h = hour(time, "America/New_York")
london = h >= 2 and h < 5
newYork = h >= 7 and h < 10

bgcolor(london ? color.new(color.blue, 88) : na)
bgcolor(newYork ? color.new(color.orange, 88) : na)
`,
  },
  {
    id: 'ema-strategy',
    name: 'EMA cross strategy',
    kind: 'Strategy',
    source: `//@version=6
strategy("EMA cross", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=100)
fastLength = input.int(9, "Fast length", minval=1, maxval=500)
slowLength = input.int(21, "Slow length", minval=1, maxval=500)
stopAtr = input.float(2.0, "Stop (ATRs)", minval=0.1, maxval=20, step=0.1)
reward = input.float(2.0, "Reward to risk", minval=0.1, maxval=20, step=0.1)

fast = ta.ema(close, fastLength)
slow = ta.ema(close, slowLength)
atrNow = ta.atr(14)

var longStop = float(na)
var longTarget = float(na)
var shortStop = float(na)
var shortTarget = float(na)

if ta.crossover(fast, slow)
    longStop := close - atrNow * stopAtr
    longTarget := close + atrNow * stopAtr * reward
    strategy.entry("Long", strategy.long)
if ta.crossunder(fast, slow)
    shortStop := close + atrNow * stopAtr
    shortTarget := close - atrNow * stopAtr * reward
    strategy.entry("Short", strategy.short)

strategy.exit("Long exit", "Long", stop=longStop, limit=longTarget)
strategy.exit("Short exit", "Short", stop=shortStop, limit=shortTarget)

plot(fast, "Fast", color=color.blue)
plot(slow, "Slow", color=color.orange)
`,
  },
  {
    id: 'breakout',
    name: 'Range breakout strategy',
    kind: 'Strategy',
    source: `//@version=6
strategy("Range breakout", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=100)
length = input.int(20, "Range length", minval=2, maxval=500)
trail = input.float(3.0, "Trailing stop (ATRs)", minval=0.5, maxval=20, step=0.5)

// The range excludes the current bar.
top = ta.highest(high, length)[1]
bottom = ta.lowest(low, length)[1]
distance = ta.atr(14) * trail / syminfo.mintick

if close > top and strategy.position_size <= 0
    strategy.entry("Long", strategy.long)
if close < bottom and strategy.position_size >= 0
    strategy.entry("Short", strategy.short)

strategy.exit("Trail", loss=distance, trail_points=distance, trail_offset=distance)

plot(top, "Range high", color=color.teal)
plot(bottom, "Range low", color=color.maroon)
`,
  },
];

export const BLANK_SCRIPT = `//@version=6
indicator("My script", overlay=true)
length = input.int(20, "Length", minval=1)
plot(ta.sma(close, length), "Average", color=color.blue)
`;
