export type CurrencyUnit = 'exalted' | 'divine' | 'chaos';

export type ItemCategory =
  | 'currency'
  | 'omen'
  | 'essence'
  | 'fragment'
  | 'unique'
  | 'soul_core'
  | 'base';

export type PriceSource =
  | 'dual_api'
  | 'poe2scout'
  | 'poe.ninja'
  | 'trade2_live'
  | 'helper_ingest'
  | 'manual_override'
  | 'mock'
  | 'fallback_estimate'
  | 'auto';

export type PriceConfidence = 'high' | 'medium' | 'low';

export type AlertCondition = 'below' | 'above';

export type WorkbenchTab = 'arbitrage' | 'crafting' | 'bossing' | 'spikes' | 'tools';

export type BossDifficultyTier = 0 | 1 | 2 | 3 | 4;

export type MappingStrategyKey =
  | 'breach'
  | 'ritual'
  | 'delirium'
  | 'expedition'
  | 'boss_rush'
  | 'hybrid';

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
  bid_price?: number | null;
  ask_price?: number | null;
  price_source?: PriceSource | string;
  confidence?: PriceConfidence;
  source_divergence_pct?: number | null;
  trade_volume?: number | null;
  secondary_price?: number | null;
  change_1h: number | null;
  change_4h: number | null;
  change_24h: number | null;
}

export interface MarketPair {
  id: number;
  league: string;
  base_name: string;
  quote_name: string;
  rate: number;
  reverse_rate: number;
  volume_ex: number;
  source: string;
  updated_at: string;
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

export interface MappingSession {
  id: number;
  league: string;
  strategy: MappingStrategyKey;
  maps_run: number;
  duration_minutes: number;
  investment_ex: number;
  gross_return_ex: number;
  notes: string;
  recorded_at: string;
}

export interface BossRunDropEntry {
  itemName: string;
  qty: number;
  valueEx: number;
}

export interface BossRunRecord {
  id: number;
  league: string;
  boss_id: string;
  difficulty: BossDifficultyTier;
  ticket_cost_ex: number;
  gross_return_ex: number;
  duration_minutes: number;
  drops: BossRunDropEntry[];
  notes: string;
  recorded_at: string;
}

export interface SavedConfigRecord<T = unknown> {
  id: number;
  kind: 'crafting_preset' | 'bossing_config' | 'stash_list' | 'app_settings';
  name: string;
  league: string;
  payload: T;
  updated_at: string;
}

export interface AutomationSettings {
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: number;
  autoSyncLeague: string;
  browserNotifyEnabled: boolean;
  soundAlertEnabled: boolean;
  webhookEnabled: boolean;
  webhookUrl: string;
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
  side?: 'bid' | 'ask';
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
  bid_price?: number | null;
  ask_price?: number | null;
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
  price_source?: string;
  confidence?: PriceConfidence;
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
  'Runes of Aldur',
  'Forbidden Rites',
  'Standard',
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

export const PRICE_SOURCE_LABELS: Record<string, string> = {
  dual_api: '双源校验',
  poe2scout: 'PoE2Scout',
  'poe.ninja': 'poe.ninja',
  trade2_live: 'Trade2实盘',
  helper_ingest: 'Trade2油猴',
  manual_override: '手动校准',
  mock: '仿真行情',
  fallback_estimate: '默认估算',
  auto: '实时行情',
};

export const PRICE_CONFIDENCE_LABELS: Record<PriceConfidence, string> = {
  high: '高可信',
  medium: '中可信',
  low: '低流动性',
};

export const MAPPING_STRATEGY_LABELS: Record<MappingStrategyKey, string> = {
  breach: '裂隙 Breach',
  ritual: '祭坛 Ritual',
  delirium: '迷雾 Delirium',
  expedition: '远征 Expedition',
  boss_rush: '速刷首领 Boss Rush',
  hybrid: '混合策略 Hybrid',
};

export const ALLOWED_WEBHOOK_HOSTS = [
  'discord.com',
  'discordapp.com',
  'open.feishu.cn',
  'oapi.dingtalk.com',
  'qyapi.weixin.qq.com',
  'sctapi.ftqq.com',
  'hooks.slack.com',
] as const;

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

export function normalizeConfidence(raw?: string | null): PriceConfidence {
  if (raw === 'high' || raw === 'medium' || raw === 'low') return raw;
  return 'medium';
}

export function formatPriceSource(source?: string | null): string {
  if (!source) return '实时行情';
  return PRICE_SOURCE_LABELS[source] ?? source;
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
