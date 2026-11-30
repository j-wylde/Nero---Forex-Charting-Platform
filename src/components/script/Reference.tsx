const SECTIONS: Array<[string, string]> = [
  ['Start', 'indicator(title, overlay=true)\nstrategy(title, overlay=true, initial_capital, default_qty_type, default_qty_value, pyramiding, commission_type, commission_value)'],
  ['Series', 'open high low close volume hl2 hlc3 ohlc4 time bar_index\nclose[1] is the previous bar'],
  ['Variables', 'x = 1\nvar total = 0   // keeps its value\ntotal := total + 1'],
  ['Blocks', 'Indent with 4 spaces.\nif / else if / else, for i = 0 to 9, for v in list, while\nf(a, b) => a + b'],
  ['Inputs', 'input.int, input.float, input.bool, input.string, input.source, input.color'],
  ['ta.*', 'sma ema rma wma hma vwma rsi macd bb stoch cci wpr dmi supertrend vwap atr tr stdev highest lowest highestbars lowestbars change mom roc crossover crossunder cross rising falling cum barssince valuewhen pivothigh pivotlow'],
  ['math.* / str.*', 'abs max min avg sum round round_to_mintick floor ceil sqrt pow log exp sign\nstr.tostring length contains upper lower'],
  ['array.*', 'new_float from push pop shift unshift get set size clear sum avg min max includes indexof insert remove first last'],
  ['Drawing', 'plot, hline, plotshape, plotchar, bgcolor, label.new, color.new(c, transparency)'],
  ['Alerts', 'alertcondition(condition, title, message)\nalert(message)'],
  ['Strategy', 'strategy.entry(id, strategy.long|short, qty, limit, stop)\nstrategy.exit(id, from_entry, profit, limit, loss, stop, trail_price, trail_points, trail_offset)\nstrategy.close(id), strategy.close_all(), strategy.cancel(id)\nstrategy.position_size, strategy.equity'],
  ['Not supported', 'request.security (other timeframes or symbols), user types, methods, maps, matrices, tables, lines and boxes, switch, libraries'],
];

export function Reference() {
  return (
    <dl className="space-y-2">
      {SECTIONS.map(([title, body]) => (
        <div key={title}>
          <dt className="font-semibold">{title}</dt>
          <dd className="font-mono text-[11px] break-words whitespace-pre-wrap text-mute">{body}</dd>
        </div>
      ))}
    </dl>
  );
}
