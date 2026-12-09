import type {
  AlertCondition,
  AutomationSettings,
  BossDifficultyTier,
  BossRunDropEntry,
  BossRunRecord,
  CurrencyRates,
  CurrencyUnit,
  HelperIngestResponse,
  HelperLookupResultItem,
  IngestListingInput,
  ItemCategory,
  MappingSession,
  MappingStrategyKey,
  MarketItem,
  MarketPair,
  PriceAlert,
  PriceSnapshot,
  SavedConfigRecord,
} from '../shared/types';

export interface SyncMeta {
  source: string;
  itemCount: number;
  syncedAt: string;
}

export interface ExternalLeagueInfo {
  id: string;
  name: string;
  hardcore: boolean;
  isCurrent?: boolean;
  source: 'poe2scout' | 'poe.ninja' | 'dual_api';
  divinePrice?: number;
}

export interface LiveSyncResponse {
  ok: boolean;
  source: 'dual_api' | 'poe2scout' | 'poe.ninja';
  sourcesUsed?: Array<'poe2scout' | 'poe.ninja'>;
  league: string;
  syncedAt: string;
  itemsUpdated: number;
  uniqueItemsSynced?: number;
  currencyItemsSynced?: number;
  dualVerifiedCount?: number;
  pairsSynced?: number;
  snapshotsRecorded: number;
  divineToExalted: number;
  chaosToExalted: number;
  categories: Array<{ type: string; category: string; count: number; source?: string }>;
}

export interface MarketResponse {
  league: string;
  leagues: string[];
  rates: CurrencyRates;
  stats: {
    itemCount: number;
    snapshotCount: number;
    alertCount: number;
    triggeredAlerts: number;
  };
  syncMeta: SyncMeta | null;
  items: MarketItem[];
  pairs?: MarketPair[];
}

export interface RuntimeConfig {
  tokenRequired: boolean;
  leagues: string[];
  preferredLeague?: string;
  autoSync?: {
    enabled: boolean;
    intervalMinutes: number;
    league: string;
    running: boolean;
    lastRunAt: string | null;
    lastError: string | null;
  };
}

function buildHeaders(token?: string): HeadersInit {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token && token.trim()) {
    headers['X-Atlas-Token'] = token.trim();
  }
  return headers;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof (data as { error?: string }).error === 'string'
        ? (data as { error: string }).error
        : `请求失败 (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

export async function fetchConfig(): Promise<RuntimeConfig> {
  const res = await fetch('/api/config');
  return parseJsonOrThrow<RuntimeConfig>(res);
}

export async function fetchMarket(league: string): Promise<MarketResponse> {
  const res = await fetch(`/api/market?league=${encodeURIComponent(league)}`);
  return parseJsonOrThrow<MarketResponse>(res);
}

export async function fetchItemHistory(
  league: string,
  itemName: string,
  limit = 64
): Promise<PriceSnapshot[]> {
  const res = await fetch(
    `/api/market/history?league=${encodeURIComponent(league)}&item=${encodeURIComponent(itemName)}&limit=${limit}`
  );
  const data = await parseJsonOrThrow<{ snapshots: PriceSnapshot[] }>(res);
  return data.snapshots;
}

export async function fetchExternalLeagues(): Promise<ExternalLeagueInfo[]> {
  const res = await fetch('/api/external/leagues');
  const data = await parseJsonOrThrow<{ leagues: ExternalLeagueInfo[] }>(res);
  return data.leagues;
}

export async function syncLiveMarket(
  league: string,
  token?: string
): Promise<LiveSyncResponse> {
  const res = await fetch('/api/market/sync-live', {
    method: 'POST',
    headers: buildHeaders(token),
    body: JSON.stringify({ league }),
  });
  return parseJsonOrThrow<LiveSyncResponse>(res);
}

export async function overrideItemPrice(
  payload: {
    league: string;
    name: string;
    price: number;
    unit: CurrencyUnit;
    category?: ItemCategory;
  },
  token?: string
): Promise<MarketItem> {
  const res = await fetch('/api/market/override', {
    method: 'PUT',
    headers: buildHeaders(token),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ item: MarketItem }>(res);
  return data.item;
}

export async function seedMockMarket(
  league: string,
  token?: string
): Promise<{ itemsSeeded: number; snapshotsSeeded: number; alertsSeeded: number }> {
  const res = await fetch('/api/market/seed-mock', {
    method: 'POST',
    headers: buildHeaders(token),
    body: JSON.stringify({ league }),
  });
  return parseJsonOrThrow(res);
}

export async function fetchSettings(): Promise<{
  settings: AutomationSettings;
  autoSyncStatus: { running: boolean; lastRunAt: string | null; lastError: string | null };
}> {
  const res = await fetch('/api/settings');
  return parseJsonOrThrow(res);
}

export async function saveSettings(
  patch: Partial<AutomationSettings>,
  token?: string
): Promise<AutomationSettings> {
  const res = await fetch('/api/settings', {
    method: 'PUT',
    headers: buildHeaders(token),
    body: JSON.stringify(patch),
  });
  const data = await parseJsonOrThrow<{ settings: AutomationSettings }>(res);
  return data.settings;
}

export async function testWebhook(webhookUrl: string, token?: string): Promise<void> {
  const res = await fetch('/api/settings/test-webhook', {
    method: 'POST',
    headers: buildHeaders(token),
    body: JSON.stringify({ webhookUrl }),
  });
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

export async function fetchSavedConfigs<T = unknown>(
  kind: 'crafting_preset' | 'bossing_config' | 'stash_list',
  league?: string
): Promise<Array<SavedConfigRecord<T>>> {
  const qs = new URLSearchParams({ kind });
  if (league !== undefined) qs.set('league', league);
  const res = await fetch(`/api/configs?${qs.toString()}`);
  const data = await parseJsonOrThrow<{ configs: Array<SavedConfigRecord<T>> }>(res);
  return data.configs;
}

export async function saveConfig<T>(
  input: {
    kind: 'crafting_preset' | 'bossing_config' | 'stash_list';
    name: string;
    league?: string;
    payload: T;
  },
  token?: string
): Promise<SavedConfigRecord<T>> {
  const res = await fetch('/api/configs', {
    method: 'POST',
    headers: buildHeaders(token),
    body: JSON.stringify(input),
  });
  const data = await parseJsonOrThrow<{ config: SavedConfigRecord<T> }>(res);
  return data.config;
}

export async function deleteSavedConfig(id: number, token?: string): Promise<void> {
  const res = await fetch(`/api/configs/${id}`, {
    method: 'DELETE',
    headers: buildHeaders(token),
  });
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

export async function fetchMappingSessions(league: string): Promise<MappingSession[]> {
  const res = await fetch(`/api/mapping-sessions?league=${encodeURIComponent(league)}`);
  const data = await parseJsonOrThrow<{ sessions: MappingSession[] }>(res);
  return data.sessions;
}

export async function createMappingSession(
  payload: {
    league: string;
    strategy: MappingStrategyKey;
    maps_run: number;
    duration_minutes: number;
    investment_ex: number;
    gross_return_ex: number;
    notes?: string;
  },
  token?: string
): Promise<MappingSession> {
  const res = await fetch('/api/mapping-sessions', {
    method: 'POST',
    headers: buildHeaders(token),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ session: MappingSession }>(res);
  return data.session;
}

export async function deleteMappingSession(id: number, token?: string): Promise<void> {
  const res = await fetch(`/api/mapping-sessions/${id}`, {
    method: 'DELETE',
    headers: buildHeaders(token),
  });
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

export async function fetchAlerts(league: string): Promise<PriceAlert[]> {
  const res = await fetch(`/api/alerts?league=${encodeURIComponent(league)}`);
  const data = await parseJsonOrThrow<{ alerts: PriceAlert[] }>(res);
  return data.alerts;
}

export async function createAlert(
  payload: {
    item_name: string;
    league: string;
    condition: AlertCondition;
    target_price: number;
    unit: CurrencyUnit;
    notes?: string;
  },
  token?: string
): Promise<PriceAlert> {
  const res = await fetch('/api/alerts', {
    method: 'POST',
    headers: buildHeaders(token),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ alert: PriceAlert }>(res);
  return data.alert;
}

export async function updateAlert(
  id: number,
  patch: Partial<{
    item_name: string;
    league: string;
    condition: AlertCondition;
    target_price: number;
    unit: CurrencyUnit;
    enabled: boolean;
    notes: string;
  }>,
  token?: string
): Promise<PriceAlert> {
  const res = await fetch(`/api/alerts/${id}`, {
    method: 'PATCH',
    headers: buildHeaders(token),
    body: JSON.stringify(patch),
  });
  const data = await parseJsonOrThrow<{ alert: PriceAlert }>(res);
  return data.alert;
}

export async function deleteAlert(id: number, token?: string): Promise<void> {
  const res = await fetch(`/api/alerts/${id}`, {
    method: 'DELETE',
    headers: buildHeaders(token),
  });
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

export async function testHelperIngest(
  league: string,
  listings: IngestListingInput[],
  token?: string
): Promise<HelperIngestResponse> {
  const res = await fetch('/api/helper/ingest', {
    method: 'POST',
    headers: buildHeaders(token),
    body: JSON.stringify({ league, source: 'manual', listings }),
  });
  return parseJsonOrThrow<HelperIngestResponse>(res);
}

export async function fetchBossRuns(
  league: string,
  bossId?: string
): Promise<BossRunRecord[]> {
  const qs = new URLSearchParams({ league });
  if (bossId) qs.set('boss_id', bossId);
  const res = await fetch(`/api/boss-runs?${qs.toString()}`);
  const data = await parseJsonOrThrow<{ runs: BossRunRecord[] }>(res);
  return data.runs;
}

export async function createBossRun(
  payload: {
    league: string;
    boss_id: string;
    difficulty: BossDifficultyTier;
    ticket_cost_ex: number;
    gross_return_ex: number;
    duration_minutes: number;
    drops: BossRunDropEntry[];
    notes?: string;
  },
  token?: string
): Promise<BossRunRecord> {
  const res = await fetch('/api/boss-runs', {
    method: 'POST',
    headers: buildHeaders(token),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ run: BossRunRecord }>(res);
  return data.run;
}

export async function deleteBossRun(id: number, token?: string): Promise<void> {
  const res = await fetch(`/api/boss-runs/${id}`, {
    method: 'DELETE',
    headers: buildHeaders(token),
  });
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

export async function testHelperLookup(
  league: string,
  items: string[]
): Promise<{ results: HelperLookupResultItem[] }> {
  const res = await fetch('/api/helper/lookup', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify({ league, items }),
  });
  return parseJsonOrThrow(res);
}
