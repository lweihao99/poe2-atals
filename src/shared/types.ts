export type CurrencyUnit = 'exalted' | 'divine' | 'chaos';

export type ItemCategory =
  | 'currency'
  | 'omen'
  | 'essence'
  | 'fragment'
  | 'unique'
  | 'soul_core'
  | 'base';

export type AlertCondition = 'below' | 'above';

export type WorkbenchTab = 'arbitrage' | 'crafting' | 'bossing' | 'spikes';

export interface CurrencyRates {
  divineToExalted: number;
  chaosToExalted: number;
}

export interface PriceSnapshot {
  id: number;
  item_name: string;
  normalized_name: string;
  league: string;
  price: number;
  unit: CurrencyUnit;
  sample_count: number;
  captured_at: string;
}

export interface MarketItem {
  id: number;
  name: string;
  normalized_name: string;
  category: ItemCategory;
  league: string;
  avg_price: number;
  unit: CurrencyUnit;
  sample_count: number;
  updated_at: string;
  change_1h: number | null;
  change_4h: number | null;
  change_24h: number | null;
}

export interface PriceAlert {
  id: number;
  item_name: string;
  normalized_name: string;
  league: string;
  condition: AlertCondition;
  target_price: number;
  unit: CurrencyUnit;
  enabled: boolean;
  notes: string;
  created_at: string;
  updated_at: string;
  current_price: number | null;
  current_unit: CurrencyUnit | null;
  triggered: boolean;
}

export interface TrimmedMedianResult {
  median: number;
  rawCount: number;
  trimmedCount: number;
  droppedLow: number;
  droppedHigh: number;
  minKept: number;
  maxKept: number;
}

export interface IngestListingInput {
  name: string;
  price: number;
  unit?: string;
  category?: string;
  quantity?: number;
}

export interface HelperIngestRequest {
  league?: string;
  source?: 'trade2_search' | 'trade2_exchange' | 'manual';
  listings: IngestListingInput[];
}

export interface HelperIngestItemSummary {
  name: string;
  normalized_name: string;
  avg_price: number;
  unit: CurrencyUnit;
  raw_count: number;
  trimmed_count: number;
  dropped_low: number;
  dropped_high: number;
}

export interface HelperIngestResponse {
  ok: boolean;
  league: string;
  items_updated: number;
  total_listings: number;
  total_dropped_low: number;
  total_dropped_high: number;
  results: HelperIngestItemSummary[];
}

export interface HelperLookupResultItem {
  query: string;
  found: boolean;
  name?: string;
  category?: ItemCategory;
  avg_price?: number;
  unit?: CurrencyUnit;
  sample_count?: number;
  change_1h?: number | null;
  change_4h?: number | null;
  change_24h?: number | null;
  updated_at?: string;
  alerts?: Array<{
    id: number;
    condition: AlertCondition;
    target_price: number;
    unit: CurrencyUnit;
    triggered: boolean;
  }>;
}

export const DEFAULT_LEAGUES = [
  'Dawn of the Hunt',
  'Standard',
  'Dawn of the Hunt HC',
  'Hardcore',
] as const;

export const UNIT_LABELS: Record<CurrencyUnit, { short: string; name: string; zh: string }> = {
  exalted: { short: 'ex', name: 'Exalted Orb', zh: '崇高石' },
  divine: { short: 'div', name: 'Divine Orb', zh: '神圣石' },
  chaos: { short: 'c', name: 'Chaos Orb', zh: '混沌石' },
};

export const CATEGORY_LABELS: Record<ItemCategory, string> = {
  currency: '通货',
  omen: '预兆',
  essence: '精华',
  fragment: '门票 / 碎片',
  unique: '传奇暗金',
  soul_core: '灵魂核心',
  base: '做装基底',
};

export function normalizeItemName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/['’`]/g, "'")
    .replace(/\s+/g, ' ');
}

export function normalizeUnit(raw?: string): CurrencyUnit {
  const val = (raw ?? 'exalted').trim().toLowerCase();
  if (val === 'div' || val === 'divine' || val === 'divine orb' || val === 'd') {
    return 'divine';
  }
  if (val === 'c' || val === 'chaos' || val === 'chaos orb') {
    return 'chaos';
  }
  return 'exalted';
}

export function normalizeCategory(raw?: string): ItemCategory {
  const val = (raw ?? 'currency').trim().toLowerCase();
  if (
    val === 'currency' ||
    val === 'omen' ||
    val === 'essence' ||
    val === 'fragment' ||
    val === 'unique' ||
    val === 'soul_core' ||
    val === 'base'
  ) {
    return val;
  }
  return 'currency';
}

export function convertPrice(
  amount: number,
  fromUnit: CurrencyUnit,
  toUnit: CurrencyUnit,
  rates: CurrencyRates
): number {
  if (!Number.isFinite(amount)) return 0;
  if (fromUnit === toUnit) return amount;

  const divToEx = rates.divineToExalted > 0 ? rates.divineToExalted : 148;
  const chaosToEx = rates.chaosToExalted > 0 ? rates.chaosToExalted : 4.2;

  let inExalted = amount;
  if (fromUnit === 'divine') inExalted = amount * divToEx;
  else if (fromUnit === 'chaos') inExalted = amount * chaosToEx;

  if (toUnit === 'divine') return inExalted / divToEx;
  if (toUnit === 'chaos') return inExalted / chaosToEx;
  return inExalted;
}

export function formatCurrency(value: number, unit: CurrencyUnit): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const digits = unit === 'divine' ? (abs < 10 ? 2 : 1) : abs < 10 ? 2 : 1;
  return `${value.toFixed(digits)} ${UNIT_LABELS[unit].short}`;
}

export function formatSignedPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1)}%`;
}

/**
 * Strips the lowest 20% (price-fixing / fake lowball listings) and highest 10%
 * (outlier / troll listings) before computing the median of the remaining set.
 */
export function computeTrimmedMedian(rawPrices: number[]): TrimmedMedianResult | null {
  const valid = rawPrices
    .filter((p) => typeof p === 'number' && Number.isFinite(p) && p > 0)
    .sort((a, b) => a - b);

  if (valid.length === 0) return null;

  const n = valid.length;
  const droppedLow = Math.floor(n * 0.2);
  const droppedHigh = Math.floor(n * 0.1);
  const start = droppedLow;
  const end = Math.max(start + 1, n - droppedHigh);
  const trimmed = valid.slice(start, end);

  const mid = Math.floor(trimmed.length / 2);
  const median =
    trimmed.length % 2 === 1
      ? trimmed[mid]
      : (trimmed[mid - 1] + trimmed[mid]) / 2;

  return {
    median: Number(median.toFixed(4)),
    rawCount: n,
    trimmedCount: trimmed.length,
    droppedLow,
    droppedHigh: n - end,
    minKept: trimmed[0],
    maxKept: trimmed[trimmed.length - 1],
  };
}
