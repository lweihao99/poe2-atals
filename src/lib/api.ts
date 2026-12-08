import type {
  AlertCondition,
  CurrencyRates,
  CurrencyUnit,
  HelperIngestResponse,
  HelperLookupResultItem,
  IngestListingInput,
  MarketItem,
  PriceAlert,
  PriceSnapshot,
} from '../shared/types';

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
  items: MarketItem[];
}

export interface RuntimeConfig {
  tokenRequired: boolean;
  leagues: string[];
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
  limit = 48
): Promise<PriceSnapshot[]> {
  const res = await fetch(
    `/api/market/history?league=${encodeURIComponent(league)}&item=${encodeURIComponent(itemName)}&limit=${limit}`
  );
  const data = await parseJsonOrThrow<{ snapshots: PriceSnapshot[] }>(res);
  return data.snapshots;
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
