//+------------------------------------------------------------------+
//| NeroBridge.mq4 - sends this terminal's market data to the        |
//| charting app. Read mt-bridge/README.md first.                    |
//|                                                                  |
//| STATUS: written against the MQL4 documentation but NOT yet       |
//| compiled in MetaEditor or run against a live terminal.           |
//| Protocol: docs/metatrader-bridge.md (src/lib/market/bridge).     |
//+------------------------------------------------------------------+
#property copyright "ChartingPips"
#property version   "1.00"
#property strict
#property description "Streams Market Watch prices and chart history to the ChartingPips app."

input string InpUrl            = "http://localhost:3000"; // App address (must be allowed under Tools > Options > Expert Advisors)
input string InpToken          = "";                      // Same value as MT_BRIDGE_TOKEN on the server
input string InpName           = "mybroker";              // Short name for this terminal: letters, digits, hyphen, max 10
input string InpSymbols        = "";                      // Comma separated symbols; empty = every symbol in Market Watch
input string InpServerTimezone = "auto";                  // auto, UTC, NY+7, or a zone name such as Europe/Athens
input int    InpSyncMs         = 400;                     // Pause between syncs (200 to 5000)

#define PROTOCOL_VERSION 1
#define FULL_SYNC_SECONDS 300
#define MAX_SYMBOLS 3000

string   g_symbols[];
double   g_lastBid[];
datetime g_lastTime[];
string   g_watchSymbol[];
int g_watchTf[];
string   g_watchTfName[];
datetime g_lastFull = 0;
int      g_nextMs = 400;
bool     g_busy = false;
long     g_lastOffset = -1000000;   // last plausible measured server offset in seconds
bool     g_haveOffset = false;
bool     g_warnedUrl = false;

//--- timeframe names used by the protocol
bool TfFromName(const string name, int &tf)
  {
   if(name == "M1")  { tf = PERIOD_M1;  return true; }
   if(name == "M5")  { tf = PERIOD_M5;  return true; }
   if(name == "M15") { tf = PERIOD_M15; return true; }
   if(name == "M30") { tf = PERIOD_M30; return true; }
   if(name == "H1")  { tf = PERIOD_H1;  return true; }
   if(name == "H4")  { tf = PERIOD_H4;  return true; }
   if(name == "D1")  { tf = PERIOD_D1;  return true; }
   return false;
  }

//--- text fields: no separators, no line breaks, plain ASCII
string Clean(string text)
  {
   string out = "";
   int n = StringLen(text);
   for(int i = 0; i < n; i++)
     {
      ushort c = StringGetCharacter(text, i);
      if(c == '|' || c < 32)      out += " ";
      else if(c > 126)            out += "?";
      else                        out += ShortToString(c);
     }
   return out;
  }

string Num(const double v, const int digits) { return DoubleToString(v, digits); }

//--- server time minus UTC, only trusted when it is a clean multiple of 15 minutes
string MeasureOffset()
  {
   // MT4 has no TimeTradeServer(); the last quote time is used, so a stale quote (weekend) is rejected below.
   long diff = (long)TimeCurrent() - (long)TimeGMT();
   long rounded = (long)MathRound((double)diff / 900.0) * 900;
   if(MathAbs(diff - rounded) <= 120 && MathAbs(rounded) <= 14 * 3600)
     {
      g_lastOffset = rounded;
      g_haveOffset = true;
     }
   return g_haveOffset ? IntegerToString(g_lastOffset) : "?";
  }

//--- POST text to the app; returns the HTTP status, reply text in `reply`
int Post(const string path, const string body, string &reply)
  {
   char data[], result[];
   string headers = "Content-Type: text/plain\r\nX-Bridge-Token: " + InpToken + "\r\n";
   string responseHeaders;
   int len = StringLen(body);
   StringToCharArray(body, data, 0, len, CP_UTF8);
   ResetLastError();
   int status = WebRequest("POST", InpUrl + path, headers, 5000, data, result, responseHeaders);
   if(status == -1)
     {
      int err = GetLastError();
      if(err == 4060 && !g_warnedUrl)
        {
         g_warnedUrl = true;
         Print("NeroBridge: add ", InpUrl, " under Tools > Options > Expert Advisors > Allow WebRequest for listed URL.");
        }
      else if(err != 4060)
         Print("NeroBridge: WebRequest failed, error ", err);
      reply = "";
      return -1;
     }
   reply = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   return status;
  }

//--- which symbols to share
void LoadSymbols()
  {
   string list[];
   int count = 0;
   if(StringLen(InpSymbols) > 0)
     {
      string parts[];
      int n = StringSplit(InpSymbols, ',', parts);
      ArrayResize(list, n);
      for(int i = 0; i < n; i++)
        {
         StringTrimLeft(parts[i]);
         StringTrimRight(parts[i]);
         if(StringLen(parts[i]) == 0) continue;
         SymbolSelect(parts[i], true);
         list[count++] = parts[i];
        }
     }
   else
     {
      int total = SymbolsTotal(true);
      if(total > MAX_SYMBOLS) total = MAX_SYMBOLS;
      ArrayResize(list, total);
      for(int i = 0; i < total; i++)
         list[count++] = SymbolName(i, true);
     }
   ArrayResize(g_symbols, count);
   ArrayResize(g_lastBid, count);
   ArrayResize(g_lastTime, count);
   for(int i = 0; i < count; i++)
     {
      g_symbols[i] = list[i];
      g_lastBid[i] = 0;
      g_lastTime[i] = 0;
     }
  }

string SymbolLines()
  {
   string out = "";
   for(int i = 0; i < ArraySize(g_symbols); i++)
     {
      string s = g_symbols[i];
      int digits = (int)MarketInfo(s, MODE_DIGITS);
      double prev = iClose(s, PERIOD_D1, 1);
      out += "S|" + s + "|" + IntegerToString(digits) + "|" + (prev > 0 ? Num(prev, digits) : "") + "|" +
             Clean(SymbolInfoString(s, SYMBOL_PATH)) + "|" + Clean(SymbolInfoString(s, SYMBOL_DESCRIPTION)) + "\n";
     }
   return out;
  }

string QuoteLines()
  {
   string out = "";
   for(int i = 0; i < ArraySize(g_symbols); i++)
     {
      double bid = MarketInfo(g_symbols[i], MODE_BID);
      double ask = MarketInfo(g_symbols[i], MODE_ASK);
      datetime when = (datetime)MarketInfo(g_symbols[i], MODE_TIME);
      if(bid <= 0 || when <= 0) continue;
      if(bid == g_lastBid[i] && when == g_lastTime[i]) continue;
      g_lastBid[i] = bid;
      g_lastTime[i] = when;
      int digits = (int)MarketInfo(g_symbols[i], MODE_DIGITS);
      out += "Q|" + g_symbols[i] + "|" + IntegerToString((long)when) + "|" + Num(bid, digits) + "|" + Num(ask, digits) + "\n";
     }
   return out;
  }

//--- the two newest bars of every chart the app is showing
string LiveBarLines()
  {
   string out = "";
   for(int w = 0; w < ArraySize(g_watchSymbol); w++)
     {
      MqlRates r[];
      ArraySetAsSeries(r, false);
      int got = CopyRates(g_watchSymbol[w], g_watchTf[w], 0, 2, r);
      if(got <= 0) continue;
      int digits = (int)MarketInfo(g_watchSymbol[w], MODE_DIGITS);
      for(int i = 0; i < got; i++)
         out += "L|" + g_watchSymbol[w] + "|" + g_watchTfName[w] + "|" + IntegerToString((long)r[i].time) + "|" +
                Num(r[i].open, digits) + "|" + Num(r[i].high, digits) + "|" + Num(r[i].low, digits) + "|" +
                Num(r[i].close, digits) + "|" + IntegerToString((long)r[i].tick_volume) + "\n";
     }
   return out;
  }

//--- answer one history request
void RunTask(const string id, const string symbol, const string tfName, const long before, const int count)
  {
   int tf;
   string body = "";
   if(!TfFromName(tfName, tf) || count <= 0 || count > 5000)
     {
      body = "E|0|0|bad request\n";
     }
   else
     {
      SymbolSelect(symbol, true);
      MqlRates r[];
      ArraySetAsSeries(r, false);
      int got = -1;
      for(int attempt = 0; attempt < 6; attempt++)
        {
         ResetLastError();
         if(before <= 0)
            got = CopyRates(symbol, tf, 0, count, r);
         else
           {
            int shift = iBarShift(symbol, tf, (datetime)(before - 1), false);
            got = (shift < 0) ? 0 : CopyRates(symbol, tf, shift, count, r);
           }
         if(got > 0 || (before > 0 && got == 0)) break;
         Sleep(250);   // history is still being synchronised from the broker
        }
      if(got <= 0)
         body = "E|0|0|no history from terminal (error " + IntegerToString(GetLastError()) + ")\n";
      else
        {
         int digits = (int)MarketInfo(symbol, MODE_DIGITS);
         for(int i = 0; i < got; i++)
            body += "B|" + IntegerToString((long)r[i].time) + "|" + Num(r[i].open, digits) + "|" + Num(r[i].high, digits) + "|" +
                    Num(r[i].low, digits) + "|" + Num(r[i].close, digits) + "|" + IntegerToString((long)r[i].tick_volume) + "\n";
         body += "E|1|" + (got >= count ? "1" : "0") + "|\n";
        }
     }
   string reply;
   Post("/api/bridge/result?bridge=" + InpName + "&id=" + id, body, reply);
  }

//--- read what the app asked for
void HandleReply(const string reply)
  {
   string lines[];
   int n = StringSplit(reply, '\n', lines);
   string wSym[];
   int wTf[];
   string wName[];
   int wCount = 0;
   ArrayResize(wSym, n); ArrayResize(wTf, n); ArrayResize(wName, n);
   string tasks[];
   ArrayResize(tasks, n);
   int taskCount = 0;
   for(int i = 0; i < n; i++)
     {
      string line = lines[i];
      StringTrimRight(line);
      if(StringLen(line) < 2) continue;
      if(StringGetCharacter(line, 0) == 'N')
        {
         string f[];
         if(StringSplit(line, '|', f) >= 2)
            g_nextMs = (int)MathMax(100, MathMin(5000, StringToInteger(f[1])));
        }
      else if(StringGetCharacter(line, 0) == 'W')
        {
         string f[];
         int tf;
         if(StringSplit(line, '|', f) >= 3 && TfFromName(f[2], tf) && SymbolSelect(f[1], true))
           { wSym[wCount] = f[1]; wTf[wCount] = tf; wName[wCount] = f[2]; wCount++; }
        }
      else if(StringGetCharacter(line, 0) == 'T')
         tasks[taskCount++] = line;
     }
   ArrayResize(g_watchSymbol, wCount);
   ArrayResize(g_watchTf, wCount);
   ArrayResize(g_watchTfName, wCount);
   for(int i = 0; i < wCount; i++)
     { g_watchSymbol[i] = wSym[i]; g_watchTf[i] = wTf[i]; g_watchTfName[i] = wName[i]; }
   for(int i = 0; i < taskCount; i++)
     {
      string f[];
      if(StringSplit(tasks[i], '|', f) >= 6)
         RunTask(f[1], f[2], f[3], StringToInteger(f[4]), (int)StringToInteger(f[5]));
     }
  }

void Sync()
  {
   if(g_busy) return;
   g_busy = true;
   bool full = (g_lastFull == 0 || TimeLocal() - g_lastFull >= FULL_SYNC_SECONDS);
   if(full || ArraySize(g_symbols) == 0) LoadSymbols();
   string body = "H|" + IntegerToString(PROTOCOL_VERSION) + "|" + InpName + "|MT5|" + Clean(AccountInfoString(ACCOUNT_COMPANY)) + "|" +
                 Clean(AccountInfoString(ACCOUNT_SERVER)) + "|" + Clean(InpServerTimezone) + "|" + MeasureOffset() + "\n";
   if(full) body += SymbolLines();
   body += QuoteLines();
   body += LiveBarLines();
   string reply;
   int status = Post("/api/bridge/sync", body, reply);
   if(status == 200)
     {
      if(full) g_lastFull = TimeLocal();
      HandleReply(reply);
     }
   else if(status > 0)
      Print("NeroBridge: app answered HTTP ", status, " ", StringSubstr(reply, 0, 200));
   g_busy = false;
  }

int OnInit()
  {
   if(StringLen(InpToken) < 16) { Print("NeroBridge: set InpToken (at least 16 characters, same as MT_BRIDGE_TOKEN)."); return INIT_PARAMETERS_INCORRECT; }
   if(StringLen(InpName) < 1 || StringLen(InpName) > 10) { Print("NeroBridge: InpName must be 1 to 10 characters."); return INIT_PARAMETERS_INCORRECT; }
   g_nextMs = (int)MathMax(200, MathMin(5000, InpSyncMs));
   EventSetMillisecondTimer(g_nextMs);
   Comment("NeroBridge running: ", InpName, " -> ", InpUrl);
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   Comment("");
  }

void OnTimer()
  {
   Sync();
   EventSetMillisecondTimer(g_nextMs);
  }

void OnTick() {}
