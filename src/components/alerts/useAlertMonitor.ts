'use client';

import { useEffect } from 'react';
import { alertMessage, describeAlert, validWebhook } from '@/lib/alerts/describe';
import { afterFiring } from '@/lib/alerts/engine';
import type { Alert, AlertEvent } from '@/lib/alerts/model';
import { AlertMonitor, type MonitorDeps } from '@/lib/alerts/monitor';
import { ChartFeed } from '@/lib/feed/ChartFeed';
import { findSymbol, tickerOf } from '@/lib/market/symbols';
import { requireTimeframe } from '@/lib/market/timeframes';
import type { Candle } from '@/lib/market/types';
import { ScriptWorker } from '@/lib/script/client';
import { uid } from '@/lib/uid';
import { useRuntime } from '@/store/runtime';
import { paneDocument, useWorkspace } from '@/store/workspace';
import { beep } from './notify';

function deliver(alert: Alert, event: AlertEvent) {
  const { popup, sound, browser, webhookUrl, email } = alert.notify;
  if (popup) useRuntime.setState((s) => ({ toasts: [event, ...s.toasts].slice(0, 5) }));
  if (sound) beep();
  if (browser && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      new Notification(`${tickerOf(alert.symbol)} alert`, { body: event.message, tag: alert.id, icon: '/icon.svg' });
    } catch {
      // Some mobile browsers only allow notifications from a service worker.
    }
  }
  const wantsWebhook = Boolean(webhookUrl && validWebhook(webhookUrl));
  const wantsEmail = Boolean(email?.trim());
  if (wantsWebhook || wantsEmail) {
    // Sent by our server, which can read the reply and says so when delivery failed.
    void fetch('/api/alerts/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: alert.symbol, timeframe: alert.timeframe, message: event.message, price: event.price,
        time: new Date(event.at).toISOString(),
        ...(wantsWebhook ? { webhookUrl } : {}), ...(wantsEmail ? { email: email!.trim() } : {}),
      }),
    })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { webhook?: { ok: boolean; error?: string }; email?: { ok: boolean; error?: string }; error?: { message: string } } | null;
        const problems = [
          !response.ok ? (body?.error?.message ?? 'The alert could not be sent') : '',
          body?.webhook && !body.webhook.ok ? `Webhook failed: ${body.webhook.error ?? 'unknown error'}` : '',
          body?.email && !body.email.ok ? `Email failed: ${body.email.error ?? 'unknown error'}` : '',
        ].filter(Boolean);
        if (problems.length) useWorkspace.getState().notify(`${tickerOf(alert.symbol)} alert: ${problems.join('. ')}`);
      })
      .catch(() => useWorkspace.getState().notify(`${tickerOf(alert.symbol)} alert: the server could not be reached to send it`));
  }
}

function createDeps(worker: ScriptWorker): MonitorDeps {
  return {
    alerts: () => useWorkspace.getState().alerts,
    onScreen: (symbol, timeframe) => {
      const state = useWorkspace.getState();
      const panes = useRuntime.getState().panes;
      const key = `${symbol}|${timeframe}`;
      for (let i = 0; i < state.multi.panes.length; i += 1) {
        const pane = panes[i];
        const doc = paneDocument(state, i);
        // A replaying chart shows the past, which must never trigger a live alert.
        if (!pane?.controller || pane.replay || pane.dataKey !== key || doc.symbol !== symbol || doc.timeframe !== timeframe) continue;
        if (pane.feed.status === 'unavailable' || pane.feed.status === 'historical') continue;
        return pane.controller.bars as Candle[];
      }
      return null;
    },
    watch: (symbol, timeframe) => {
      let ready = false;
      const none: Candle[] = [];
      const show = () => { ready = true; };
      const feed = new ChartFeed(symbol, timeframe, {
        onReset: show,
        onMerge: show,
        onUpdate: show,
        onQuote: () => undefined,
        onInfo: (info) => { if (info.status === 'unavailable' || info.status === 'historical') ready = false; else if (feed.candles.length) ready = true; },
      });
      void feed.start();
      return { candles: () => (ready ? feed.candles : none), dispose: () => feed.dispose() };
    },
    drawing: (symbol, id) => useWorkspace.getState().drawings[symbol]?.find((d) => d.id === id),
    script: async (alert, candles) => {
      const condition = alert.condition;
      if (condition.kind !== 'script') return 'it is not a script condition';
      const script = useWorkspace.getState().scripts.find((s) => s.id === condition.scriptId);
      if (!script) return 'its script has been deleted';
      const market = findSymbol(alert.symbol)!;
      const result = await worker.run({
        source: script.source, inputs: condition.inputs ?? {}, candles, symbol: alert.symbol,
        timeframe: requireTimeframe(alert.timeframe), precision: market.precision, forexDay: market.category !== 'crypto',
      });
      if (!result.ok) return `the script failed on line ${result.error.line}: ${result.error.message}`;
      const signal = result.alerts.find((a) => a.title === condition.title);
      if (!signal) return `the script no longer has the condition “${condition.title}”`;
      const times = new Set(signal.times);
      return candles.map((c) => times.has(c.time));
    },
    fire: (alert, bar, price, now) => {
      const store = useWorkspace.getState();
      const description = describeAlert(alert, { drawings: store.drawings[alert.symbol], scripts: store.scripts });
      const event: AlertEvent = { id: uid(), alertId: alert.id, symbol: alert.symbol, price, at: now, message: alertMessage(alert, description, price, now) };
      store.patchAlert(alert.id, afterFiring(alert, bar, now));
      store.logAlert(event);
      deliver(alert, event);
    },
    expire: (alert) => useWorkspace.getState().patchAlert(alert.id, { status: 'expired' }),
    suspend: (alert, reason) => {
      const store = useWorkspace.getState();
      store.patchAlert(alert.id, { status: 'paused' });
      store.notify(`${tickerOf(alert.symbol)} alert paused: ${reason}.`);
    },
    now: () => Date.now(),
  };
}

/** Runs alert checks while the terminal is open, in one tab only. */
export function useAlertMonitor(ready: boolean) {
  const needed = useWorkspace((s) => s.alerts.some((a) => a.status === 'active'));
  useEffect(() => {
    if (!ready || !needed) return;
    let stop = () => {};
    let cancelled = false;
    const begin = () => {
      const worker = new ScriptWorker();
      const monitor = new AlertMonitor(createDeps(worker));
      const timer = setInterval(() => void monitor.tick(), 1000);
      stop = () => {
        clearInterval(timer);
        monitor.dispose();
        worker.dispose();
      };
    };
    const controller = new AbortController();
    if (typeof navigator !== 'undefined' && navigator.locks) {
      // Other open tabs wait here, so one alert never fires twice.
      void navigator.locks.request('forexcharts-alerts', { signal: controller.signal }, () => {
        if (cancelled) return;
        begin();
        return new Promise<void>((release) => {
          const end = stop;
          stop = () => { end(); release(); };
        });
      }).catch(() => undefined);
    } else begin();
    return () => {
      cancelled = true;
      stop();
      controller.abort();
    };
  }, [ready, needed]);
}
