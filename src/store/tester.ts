'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Candle } from '@/lib/market/types';
import type { BrokerSettings, CommissionType, Sizing } from '@/lib/script/lang/broker';
import type { RunResult } from '@/lib/script/run';
import { safeStorage } from './storage';

/** Tester settings as typed. An empty field leaves the script's own setting. */
export interface TesterForm {
  capital: string;
  sizing: '' | Sizing;
  sizeValue: string;
  commissionType: '' | CommissionType;
  commission: string;
  spread: string;
  slippage: string;
  leverage: string;
  from: string;
  to: string;
  pyramiding: string;
}

export const EMPTY_FORM: TesterForm = {
  capital: '', sizing: '', sizeValue: '', commissionType: '', commission: '', spread: '', slippage: '', leverage: '', from: '', to: '', pyramiding: '',
};

const SIZE_DEFAULTS: Record<Sizing, number> = { percent: 100, risk: 1, lots: 0.1, fixed: 1 };

/** `pip` converts spread and slippage typed in pips; 0 means they are prices. */
export function brokerSettings(form: TesterForm, pip: number): Partial<BrokerSettings> {
  const out: Partial<BrokerSettings> = {};
  const read = (text: string, min: number) => {
    const n = Number(text);
    return text.trim() !== '' && Number.isFinite(n) && n >= min ? n : undefined;
  };
  const set = <K extends keyof BrokerSettings>(key: K, value: BrokerSettings[K] | undefined) => {
    if (value !== undefined) out[key] = value;
  };
  set('initialCapital', read(form.capital, 1));
  if (form.sizing) [out.sizing, out.sizeValue] = [form.sizing, SIZE_DEFAULTS[form.sizing]];
  set('sizeValue', read(form.sizeValue, Number.MIN_VALUE));
  if (form.commissionType) out.commissionType = form.commissionType;
  set('commission', read(form.commission, 0));
  const spread = read(form.spread, 0);
  const slippage = read(form.slippage, 0);
  if (spread !== undefined) out.spread = spread * (pip || 1);
  if (slippage !== undefined) out.slippage = slippage * (pip || 1);
  set('leverage', read(form.leverage, 1));
  set('pyramiding', read(form.pyramiding, 1));
  const day = (text: string) => (/^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00Z`) / 1000 : undefined);
  set('from', day(form.from));
  const to = day(form.to);
  if (to !== undefined) out.to = to + 86399;
  return out;
}

export interface TesterRun {
  result: RunResult;
  /** What was tested, so stale results can be recognised. */
  scriptId: string;
  symbol: string;
  timeframe: string;
  bars: number;
  first: number;
  last: number;
}

interface TesterState {
  scriptId: string | null;
  form: TesterForm;
  /** Bars loaded beyond what the chart holds. */
  history: { key: string; candles: Candle[]; complete: boolean } | null;
  run: TesterRun | null;
  patch(form: Partial<TesterForm>): void;
}

export const useTester = create<TesterState>()(
  persist(
    (set) => ({
      scriptId: null,
      form: EMPTY_FORM,
      history: null,
      run: null,
      patch: (form) => set((s) => ({ form: { ...s.form, ...form } })),
    }),
    {
      name: 'forexcharts.tester',
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      partialize: (s) => ({ scriptId: s.scriptId, form: s.form }),
    },
  ),
);
