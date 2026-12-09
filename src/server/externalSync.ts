import { normalizeItemName } from '../shared/types.ts';
import type { AtlasDatabase } from './db.ts';
import type { CurrencyUnit, ItemCategory, PriceConfidence } from '../shared/types.ts';

const POE_NINJA_ORIGIN = 'https://poe.ninja';
const POE2_SCOUT_ORIGIN = 'https://api.poe2scout.com';
const REQUEST_USER_AGENT = 'PoE2-Market-Atlas/2.0 (+https://github.com/poe2-market-atlas)';
const REQUEST_TIMEOUT_MS = 10000;

export interface ExternalLeagueInfo {
  id: string;
  name: string;
  hardcore: boolean;
  isCurrent: boolean;
  source: 'poe2scout' | 'poe.ninja' | 'dual_api';
  divinePrice?: number;
}

export interface LiveSyncCategoryStat {
  type: string;
  category: ItemCategory;
  count: number;
  source: 'poe2scout' | 'poe.ninja' | 'dual_api';
}

export interface LiveSyncResult {
  source: 'dual_api' | 'poe2scout' | 'poe.ninja';
  sourcesUsed: Array<'poe2scout' | 'poe.ninja'>;
  league: string;
  syncedAt: string;
  itemsUpdated: number;
  uniqueItemsSynced: number;
  currencyItemsSynced: number;
  dualVerifiedCount: number;
  pairsSynced: number;
  snapshotsRecorded: number;
  divineToExalted: number;
  chaosToExalted: number;
  categories: LiveSyncCategoryStat[];
}

interface ScoutLeagueRaw {
  Value?: string;
  ShortName?: string;
  IsCurrent?: boolean;
  DivinePrice?: number;
  ChaosDivinePrice?: number;
}

interface ScoutCategoriesRaw {
  UniqueCategories?: Array<{ ApiId?: string; Label?: string }>;
  CurrencyCategories?: Array<{ ApiId?: string; Label?: string }>;
}

interface ScoutPriceLogRaw {
  Price?: number;
  Time?: string;
  Quantity?: number;
}

interface ScoutUniqueItemRaw {
  Name?: string;
  Text?: string;
  Type?: string;
  CategoryApiId?: string;
  CurrentPrice?: number;
  CurrentQuantity?: number;
  PriceLogs?: Array<ScoutPriceLogRaw | null>;
}

interface ScoutCurrencyItemRaw {
  ApiId?: string;
  Text?: string;
  CategoryApiId?: string;
  CurrentPrice?: number;
  CurrentQuantity?: number;
  PriceLogs?: Array<ScoutPriceLogRaw | null>;
}

interface ScoutPagedResponse<T> {
  CurrentPage?: number;
  Pages?: number;
  Total?: number;
  Items?: T[];
}

interface ScoutSnapshotPairRaw {
  Volume?: number;
  CurrencyOne?: { Text?: string; ApiId?: string };
  CurrencyTwo?: { Text?: string; ApiId?: string };
  CurrencyOneData?: { RelativePrice?: number; VolumeTraded?: number };
  CurrencyTwoData?: { RelativePrice?: number; VolumeTraded?: number };
}

interface PoeNinjaLeagueEntry {
  name?: string;
  url?: string;
  displayName?: string;
  hardcore?: boolean;
  indexed?: boolean;
  isPrivate?: boolean;
}

interface PoeNinjaIndexState {
  economyLeagues?: PoeNinjaLeagueEntry[];
  oldEconomyLeagues?: PoeNinjaLeagueEntry[];
}

interface PoeNinjaOverviewResponse {
  core?: {
    rates?: {
      exalted?: number;
      chaos?: number;
    };
    primary?: string;
  };
  lines?: Array<{
    id?: string;
    primaryValue?: number;
    volumePrimaryValue?: number;
    sparkline?: {
      totalChange?: number;
      data?: Array<number | null>;
    };
  }>;
  items?: Array<{
    id?: string;
    name?: string;
    category?: string;
    detailsId?: string;
  }>;
}

interface PoeNinjaDetailsResponse {
  item?: { id?: string; name?: string };
  pairs?: Array<{
    id?: string;
    rate?: number;
    volumePrimaryValue?: number;
  }>;
}

interface FusedCandidate {
  name: string;
  normalized: string;
  category: ItemCategory;
  scoutPriceEx?: number;
  scoutSamples?: number;
  scoutLogs?: Array<{ priceEx: number; capturedAt: string; qty: number }>;
  ninjaPriceEx?: number;
  ninjaSamples?: number;
  ninjaVolumeEx?: number;
  ninjaLogs?: Array<{ priceEx: number; capturedAt: string }>;
}

const NINJA_SYNC_CATEGORIES: ReadonlyArray<{ type: string; category: ItemCategory }> = [
  { type: 'Currency', category: 'currency' },
  { type: 'Ritual', category: 'omen' },
  { type: 'Fragments', category: 'fragment' },
  { type: 'Essences', category: 'essence' },
  { type: 'SoulCores', category: 'soul_core' },
  { type: 'Breach', category: 'fragment' },
  { type: 'Delirium', category: 'fragment' },
  { type: 'Expedition', category: 'fragment' },
  { type: 'Runes', category: 'soul_core' },
  { type: 'UncutGems', category: 'currency' },
  { type: 'LineageSupportGems', category: 'unique' },
  { type: 'Abyss', category: 'fragment' },
  { type: 'Idols', category: 'fragment' },
];

const SCOUT_CURRENCY_CATEGORY_MAP: Record<string, ItemCategory> = {
  currency: 'currency',
  fragments: 'fragment',
  ritual: 'omen',
  essences: 'essence',
  runes: 'soul_core',
  ultimatum: 'soul_core',
  breach: 'fragment',
  delirium: 'fragment',
  expedition: 'fragment',
  abyss: 'fragment',
  vaultkeys: 'fragment',
  uncutgems: 'currency',
  lineagesupportgems: 'unique',
  idol: 'fragment',
  incursion: 'fragment',
  vaal: 'currency',
};

const KNOWN_CHASE_HIGH_VALUE_ITEMS = new Set([
  'mirror of kalandra',
  'temporalis',
  'astramentis',
  'original sin',
  'headhunter',
  'kaladra\'s touch',
  'kalandra\'s touch',
  'the last flame',
  'prism of belief',
  'the adorned',
]);

let cachedLeagues: { fetchedAt: number; leagues: ExternalLeagueInfo[] } | null = null;

async function fetchAllowlistedJson<T>(origin: string, pathWithQuery: string): Promise<T> {
  if (origin !== POE_NINJA_ORIGIN && origin !== POE2_SCOUT_ORIGIN) {
    throw new Error('Blocked disallowed external origin');
  }
  const url = new URL(pathWithQuery, origin);
  if (url.origin !== origin) {
    throw new Error('Blocked disallowed external host');
  }

  const res = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      'User-Agent': REQUEST_USER_AGENT,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`${origin} 返回 HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

function classifyLiveItemCategory(name: string, fallback: ItemCategory): ItemCategory {
  const lower = name.toLowerCase();
  if (lower.includes('omen of')) return 'omen';
  if (lower.includes('essence of')) return 'essence';
  if (lower.includes('soul core') || lower.includes(' rune')) return 'soul_core';
  if (
    lower.includes('audience with') ||
    lower.includes('fragment') ||
    lower.includes('breachstone') ||
    lower.includes('simulacrum') ||
    lower.includes('invitation') ||
    lower.includes('fate') ||
    lower.includes('logbook') ||
    lower.includes('reliquary') ||
    lower.includes('barya') ||
    lower.includes('ultimatum') ||
    lower.includes('distilled ')
  ) {
    return 'fragment';
  }
  return fallback;
}

export async function fetchLivePoe2Leagues(): Promise<ExternalLeagueInfo[]> {
  if (cachedLeagues && Date.now() - cachedLeagues.fetchedAt < 5 * 60 * 1000) {
    return cachedLeagues.leagues;
  }

  const byKey = new Map<string, ExternalLeagueInfo>();

  const [scoutRes, ninjaRes] = await Promise.allSettled([
    fetchAllowlistedJson<ScoutLeagueRaw[]>(POE2_SCOUT_ORIGIN, '/poe2/Leagues'),
    fetchAllowlistedJson<PoeNinjaIndexState>(POE_NINJA_ORIGIN, '/poe2/api/data/index-state'),
  ]);

  if (scoutRes.status === 'fulfilled' && Array.isArray(scoutRes.value)) {
    for (const raw of scoutRes.value) {
      const name = typeof raw?.Value === 'string' ? raw.Value.trim() : '';
      if (!name) continue;
      const key = name.toLowerCase();
      const hardcore = key.startsWith('hc ') || key.includes('hardcore');
      byKey.set(key, {
        id: name,
        name,
        hardcore,
        isCurrent: Boolean(raw.IsCurrent),
        source: 'poe2scout',
        divinePrice:
          typeof raw.DivinePrice === 'number' && raw.DivinePrice > 0 ? raw.DivinePrice : undefined,
      });
    }
  }

  if (ninjaRes.status === 'fulfilled') {
    const allNinjaLeagues = [
      ...(ninjaRes.value.economyLeagues ?? []),
      ...(ninjaRes.value.oldEconomyLeagues ?? []),
    ];
    for (const raw of allNinjaLeagues) {
      if (raw?.isPrivate || typeof raw?.name !== 'string' || !raw.name.trim()) continue;
      const name = (raw.displayName || raw.name).trim();
      const key = name.toLowerCase();
      const existing = byKey.get(key);
      if (existing) {
        existing.source = 'dual_api';
        if (raw.indexed) existing.isCurrent = true;
      } else {
        const isPermanent = key === 'standard' || key === 'hardcore';
        byKey.set(key, {
          id: raw.name.trim(),
          name,
          hardcore: Boolean(raw.hardcore),
          isCurrent: Boolean(raw.indexed) || !isPermanent,
          source: 'poe.ninja',
        });
      }
    }
  }

  const parsed = Array.from(byKey.values()).sort((a, b) => {
    // 1. Current softcore challenge leagues FIRST (newest challenge league priority)
    const rank = (x: ExternalLeagueInfo): number => {
      const lower = x.name.toLowerCase();
      const isPerm = lower === 'standard' || lower === 'hardcore';
      if (x.isCurrent && !x.hardcore && !isPerm) return 0;
      if (x.isCurrent && x.hardcore && !isPerm) return 1;
      if (lower === 'standard') return 2;
      if (lower === 'hardcore') return 3;
      return x.hardcore ? 5 : 4;
    };
    const rDiff = rank(a) - rank(b);
    if (rDiff !== 0) return rDiff;
    return a.name.localeCompare(b.name);
  });

  if (parsed.length > 0) {
    cachedLeagues = { fetchedAt: Date.now(), leagues: parsed };
    return parsed;
  }

  return [
    { id: 'Runes of Aldur', name: 'Runes of Aldur', hardcore: false, isCurrent: true, source: 'poe2scout' },
    { id: 'Forbidden Rites', name: 'Forbidden Rites', hardcore: false, isCurrent: true, source: 'poe2scout' },
    { id: 'Standard', name: 'Standard', hardcore: false, isCurrent: false, source: 'dual_api' },
    { id: 'Hardcore', name: 'Hardcore', hardcore: true, isCurrent: false, source: 'dual_api' },
  ];
}

/**
 * Reconstructs daily historical snapshots from poe.ninja's 7-day sparkline
 * using realistic 24h day spacing (instead of compressing 7 days into 24h).
 */
function buildSnapshotsFromNinja7dSparkline(
  currentPriceEx: number,
  sparkData: Array<number | null> | undefined,
  totalChange: number | undefined,
  nowMs: number
): Array<{ priceEx: number; capturedAt: string }> {
  const validPoints = Array.isArray(sparkData)
    ? sparkData.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
    : [];

  if (validPoints.length < 2 || !Number.isFinite(currentPriceEx) || currentPriceEx <= 0) {
    return [];
  }

  const finalPct =
    typeof totalChange === 'number' && Number.isFinite(totalChange)
      ? totalChange
      : validPoints[validPoints.length - 1];

  const denom = Math.max(0.05, 1 + finalPct / 100);
  const basePrice = currentPriceEx / denom;

  const historical = validPoints.slice(0, -1);
  const result: Array<{ priceEx: number; capturedAt: string }> = [];

  for (let i = 0; i < historical.length; i++) {
    const pct = historical[i];
    const factor = Math.max(0.02, 1 + pct / 100);
    const reconstructed = Number((basePrice * factor).toFixed(4));
    if (!Number.isFinite(reconstructed) || reconstructed <= 0) continue;

    // Space points evenly across 7 days back from now (most recent historical point = 24h ago)
    const daysAgo = historical.length - i;
    result.push({
      priceEx: reconstructed,
      capturedAt: new Date(nowMs - daysAgo * 24 * 3600 * 1000).toISOString(),
    });
  }

  return result;
}

/**
 * Sanitizes PoE2 Scout item prices against single-listing mirror-tier troll outliers.
 * When PriceLogs has valid history and CurrentQuantity is tiny with an extreme spike (>12x log median),
 * falls back to the median of valid PriceLogs.
 */
function sanitizeScoutPrice(
  name: string,
  currentPriceEx: number,
  quantity: number,
  logs: Array<{ priceEx: number; capturedAt: string; qty: number }>,
  divToEx: number
): { priceEx: number; isSuspiciousOutlier: boolean } {
  if (!Number.isFinite(currentPriceEx) || currentPriceEx <= 0) {
    return { priceEx: 0, isSuspiciousOutlier: true };
  }

  const norm = normalizeItemName(name);
  const isKnownChase = KNOWN_CHASE_HIGH_VALUE_ITEMS.has(norm);

  if (logs.length >= 2) {
    const sorted = logs.map((l) => l.priceEx).sort((a, b) => a - b);
    const medianLog = sorted[Math.floor(sorted.length / 2)];
    if (quantity <= 3 && medianLog > 0 && currentPriceEx > medianLog * 12 && !isKnownChase) {
      return { priceEx: medianLog, isSuspiciousOutlier: true };
    }
  }

  const divVal = divToEx > 0 ? currentPriceEx / divToEx : currentPriceEx / 250;
  if (quantity <= 3 && divVal > 600 && !isKnownChase) {
    return { priceEx: currentPriceEx, isSuspiciousOutlier: true };
  }

  return { priceEx: currentPriceEx, isSuspiciousOutlier: false };
}

export async function syncLiveMarketDualSource(
  db: AtlasDatabase,
  requestedLeague: string
): Promise<LiveSyncResult> {
  const liveLeagues = await fetchLivePoe2Leagues();
  const matched =
    liveLeagues.find((l) => l.name.toLowerCase() === requestedLeague.trim().toLowerCase()) ??
    liveLeagues.find((l) => l.id.toLowerCase() === requestedLeague.trim().toLowerCase()) ??
    liveLeagues[0];

  const targetLeague = matched.name;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const fusedMap = new Map<string, FusedCandidate>();
  const categoryStats: LiveSyncCategoryStat[] = [];
  const sourcesUsed = new Set<'poe2scout' | 'poe.ninja'>();
  const collectedPairs: Array<{
    base_name: string;
    quote_name: string;
    rate: number;
    reverse_rate: number;
    volume_ex: number;
    source: string;
    updated_at: string;
  }> = [];

  let divToEx = matched.divinePrice && matched.divinePrice > 0 ? matched.divinePrice : 0;
  let chaosToEx = 0;

  const ensureCandidate = (name: string, category: ItemCategory): FusedCandidate => {
    const normalized = normalizeItemName(name);
    let cand = fusedMap.get(normalized);
    if (!cand) {
      cand = { name: name.trim(), normalized, category };
      fusedMap.set(normalized, cand);
    }
    return cand;
  };

  // =========================================================================
  // SOURCE 1: PoE2 Scout API (Full Uniques + Currencies + Real SnapshotPairs)
  // =========================================================================
  try {
    const scoutLeagues = await fetchAllowlistedJson<ScoutLeagueRaw[]>(
      POE2_SCOUT_ORIGIN,
      '/poe2/Leagues'
    );
    const scoutMatch = Array.isArray(scoutLeagues)
      ? scoutLeagues.find((l) => l.Value?.toLowerCase() === targetLeague.toLowerCase())
      : undefined;

    if (scoutMatch && scoutMatch.Value) {
      const scoutLeagueName = scoutMatch.Value;
      if (scoutMatch.DivinePrice && scoutMatch.DivinePrice > 0) {
        divToEx = scoutMatch.DivinePrice;
      }
      if (scoutMatch.ChaosDivinePrice && scoutMatch.ChaosDivinePrice > 0 && divToEx > 0) {
        chaosToEx = divToEx / scoutMatch.ChaosDivinePrice;
      }

      const cats = await fetchAllowlistedJson<ScoutCategoriesRaw>(
        POE2_SCOUT_ORIGIN,
        `/poe2/Leagues/${encodeURIComponent(scoutLeagueName)}/Items/Categories`
      );

      const uniqueCats = (cats.UniqueCategories ?? [])
        .map((c) => c.ApiId?.trim())
        .filter((x): x is string => Boolean(x));
      const currencyCats = (cats.CurrencyCategories ?? [])
        .map((c) => c.ApiId?.trim())
        .filter((x): x is string => Boolean(x))
        .filter((x) => Boolean(SCOUT_CURRENCY_CATEGORY_MAP[x.toLowerCase()]));

      // Fetch all Unique categories in polite batches of 3
      for (let i = 0; i < uniqueCats.length; i += 3) {
        const batch = uniqueCats.slice(i, i + 3);
        const settled = await Promise.allSettled(
          batch.map(async (catApiId) => {
            const page1 = await fetchAllowlistedJson<ScoutPagedResponse<ScoutUniqueItemRaw>>(
              POE2_SCOUT_ORIGIN,
              `/poe2/Leagues/${encodeURIComponent(scoutLeagueName)}/Uniques/ByCategory?category=${encodeURIComponent(catApiId)}&page=1&perPage=200`
            );
            const allItems = [...(page1.Items ?? [])];
            const totalPages = Math.min(3, Number(page1.Pages) || 1);
            for (let p = 2; p <= totalPages; p++) {
              try {
                const nextP = await fetchAllowlistedJson<ScoutPagedResponse<ScoutUniqueItemRaw>>(
                  POE2_SCOUT_ORIGIN,
                  `/poe2/Leagues/${encodeURIComponent(scoutLeagueName)}/Uniques/ByCategory?category=${encodeURIComponent(catApiId)}&page=${p}&perPage=200`
                );
                if (Array.isArray(nextP.Items)) allItems.push(...nextP.Items);
              } catch {
                break;
              }
            }
            return { catApiId, items: allItems };
          })
        );

        for (const res of settled) {
          if (res.status !== 'fulfilled') continue;
          let count = 0;
          for (const raw of res.value.items) {
            const displayName = (raw.Name || raw.Text || '').trim();
            const rawPrice = Number(raw.CurrentPrice);
            if (!displayName || !Number.isFinite(rawPrice) || rawPrice <= 0) continue;

            const logs: Array<{ priceEx: number; capturedAt: string; qty: number }> = [];
            if (Array.isArray(raw.PriceLogs)) {
              for (const lg of raw.PriceLogs) {
                if (lg && typeof lg.Price === 'number' && lg.Price > 0 && lg.Time) {
                  logs.push({
                    priceEx: lg.Price,
                    capturedAt: new Date(lg.Time).toISOString(),
                    qty: Math.max(1, Math.round(Number(lg.Quantity) || 1)),
                  });
                }
              }
            }

            const qty = Math.max(1, Math.round(Number(raw.CurrentQuantity) || 1));
            const { priceEx, isSuspiciousOutlier } = sanitizeScoutPrice(
              displayName,
              rawPrice,
              qty,
              logs,
              divToEx || 280
            );
            if (priceEx <= 0) continue;

            const cand = ensureCandidate(displayName, 'unique');
            // Avoid overwriting higher-liquidity variant with 1-qty outlier
            if (!cand.scoutPriceEx || (!isSuspiciousOutlier && qty > (cand.scoutSamples ?? 0))) {
              cand.scoutPriceEx = priceEx;
              cand.scoutSamples = isSuspiciousOutlier ? 1 : qty;
              cand.scoutLogs = logs;
              count++;
            }
          }
          if (count > 0) {
            sourcesUsed.add('poe2scout');
            categoryStats.push({
              type: `Unique:${res.value.catApiId}`,
              category: 'unique',
              count,
              source: 'poe2scout',
            });
          }
        }
      }

      // Fetch Currency/Exchange categories from PoE2 Scout in batches of 4
      for (let i = 0; i < currencyCats.length; i += 4) {
        const batch = currencyCats.slice(i, i + 4);
        const settled = await Promise.allSettled(
          batch.map(async (catApiId) => {
            const page1 = await fetchAllowlistedJson<ScoutPagedResponse<ScoutCurrencyItemRaw>>(
              POE2_SCOUT_ORIGIN,
              `/poe2/Leagues/${encodeURIComponent(scoutLeagueName)}/Currencies/ByCategory?category=${encodeURIComponent(catApiId)}&page=1&perPage=200`
            );
            return { catApiId, items: page1.Items ?? [] };
          })
        );

        for (const res of settled) {
          if (res.status !== 'fulfilled') continue;
          const mappedCat = SCOUT_CURRENCY_CATEGORY_MAP[res.value.catApiId.toLowerCase()] ?? 'currency';
          let count = 0;
          for (const raw of res.value.items) {
            const displayName = (raw.Text || '').trim();
            const rawPrice = Number(raw.CurrentPrice);
            if (!displayName || !Number.isFinite(rawPrice) || rawPrice <= 0) continue;

            const logs: Array<{ priceEx: number; capturedAt: string; qty: number }> = [];
            if (Array.isArray(raw.PriceLogs)) {
              for (const lg of raw.PriceLogs) {
                if (lg && typeof lg.Price === 'number' && lg.Price > 0 && lg.Time) {
                  logs.push({
                    priceEx: lg.Price,
                    capturedAt: new Date(lg.Time).toISOString(),
                    qty: Math.max(1, Math.round(Number(lg.Quantity) || 1)),
                  });
                }
              }
            }

            const qty = Math.max(1, Math.round(Number(raw.CurrentQuantity) || 1));
            const category = classifyLiveItemCategory(displayName, mappedCat);
            const cand = ensureCandidate(displayName, category);
            cand.scoutPriceEx = rawPrice;
            cand.scoutSamples = qty;
            cand.scoutLogs = logs;
            count++;

            if (cand.normalized === 'divine orb' && rawPrice > 0) {
              divToEx = rawPrice;
            } else if (cand.normalized === 'chaos orb' && rawPrice > 0) {
              chaosToEx = rawPrice;
            }
          }
          if (count > 0) {
            sourcesUsed.add('poe2scout');
            categoryStats.push({
              type: `Scout:${res.value.catApiId}`,
              category: mappedCat,
              count,
              source: 'poe2scout',
            });
          }
        }
      }

      // Fetch real traded Currency Exchange SnapshotPairs
      try {
        const rawPairs = await fetchAllowlistedJson<ScoutSnapshotPairRaw[]>(
          POE2_SCOUT_ORIGIN,
          `/poe2/Leagues/${encodeURIComponent(scoutLeagueName)}/SnapshotPairs`
        );
        if (Array.isArray(rawPairs)) {
          for (const p of rawPairs) {
            const nameOne = p.CurrencyOne?.Text?.trim();
            const nameTwo = p.CurrencyTwo?.Text?.trim();
            const pOne = Number(p.CurrencyOneData?.RelativePrice);
            const pTwo = Number(p.CurrencyTwoData?.RelativePrice);
            const volEx = Number(p.Volume) || 0;
            if (!nameOne || !nameTwo || !Number.isFinite(pOne) || !Number.isFinite(pTwo) || pOne <= 0 || pTwo <= 0) {
              continue;
            }
            // rate: how many CurrencyTwo per 1 CurrencyOne? pOne / pTwo
            // reverse_rate: how many CurrencyOne per 1 CurrencyTwo? pTwo / pOne
            collectedPairs.push({
              base_name: nameOne,
              quote_name: nameTwo,
              rate: Number((pOne / pTwo).toFixed(6)),
              reverse_rate: Number((pTwo / pOne).toFixed(6)),
              volume_ex: Number(volEx.toFixed(2)),
              source: 'poe2scout',
              updated_at: nowIso,
            });
          }
        }
      } catch {
        // Non-fatal pairs failure
      }
    }
  } catch {
    // Graceful degradation to poe.ninja if PoE2 Scout is temporarily unreachable
  }

  // =========================================================================
  // SOURCE 2: poe.ninja PoE2 Economy Exchange API (AUTHORITATIVE PRIMARY)
  // =========================================================================
  try {
    let ninjaLeagueId: string | null = null;
    try {
      const ninjaIndex = await fetchAllowlistedJson<PoeNinjaIndexState>(
        POE_NINJA_ORIGIN,
        '/poe2/api/data/index-state'
      );
      const ninjaLeagues = [
        ...(ninjaIndex.economyLeagues ?? []),
        ...(ninjaIndex.oldEconomyLeagues ?? []),
      ];
      const ninjaMatch = ninjaLeagues.find(
        (l) =>
          !l.isPrivate &&
          (l.name?.toLowerCase() === targetLeague.toLowerCase() ||
            l.displayName?.toLowerCase() === targetLeague.toLowerCase())
      );
      if (ninjaMatch?.name) {
        ninjaLeagueId = ninjaMatch.name;
      }
    } catch {
      // Fallback to direct league name probe below
    }

    // Resilient fallback: directly try targetLeague even if index-state omits it
    const probeLeague = ninjaLeagueId ?? targetLeague;
    const currencyOverview = await fetchAllowlistedJson<PoeNinjaOverviewResponse>(
      POE_NINJA_ORIGIN,
      `/poe2/api/economy/exchange/current/overview?league=${encodeURIComponent(probeLeague)}&type=Currency`
    );

    if (currencyOverview && Array.isArray(currencyOverview.lines) && currencyOverview.lines.length > 0) {
      const resolvedNinjaLeague = probeLeague;

      // Prioritize poe.ninja's real GGG Currency Exchange rates directly
      const ninjaDivToEx =
        currencyOverview.core?.rates?.exalted && currencyOverview.core.rates.exalted > 0
          ? currencyOverview.core.rates.exalted
          : divToEx || 280;
      const ninjaDivToChaos =
        currencyOverview.core?.rates?.chaos && currencyOverview.core.rates.chaos > 0
          ? currencyOverview.core.rates.chaos
          : 25;
      const ninjaChaosToEx = ninjaDivToEx / ninjaDivToChaos;

      if (currencyOverview.core?.rates?.exalted && currencyOverview.core.rates.exalted > 0) {
        divToEx = ninjaDivToEx;
      } else if (divToEx <= 0) {
        divToEx = ninjaDivToEx;
      }

      if (currencyOverview.core?.rates?.chaos && currencyOverview.core.rates.chaos > 0) {
        chaosToEx = ninjaChaosToEx;
      } else if (chaosToEx <= 0) {
        chaosToEx = ninjaChaosToEx;
      }

      const fetchedOverviews: Array<{
        type: string;
        category: ItemCategory;
        data: PoeNinjaOverviewResponse;
      }> = [{ type: 'Currency', category: 'currency', data: currencyOverview }];

      const rest = NINJA_SYNC_CATEGORIES.slice(1);
      for (let i = 0; i < rest.length; i += 4) {
        const batch = rest.slice(i, i + 4);
        const settled = await Promise.allSettled(
          batch.map(async (cat) => {
            const data = await fetchAllowlistedJson<PoeNinjaOverviewResponse>(
              POE_NINJA_ORIGIN,
              `/poe2/api/economy/exchange/current/overview?league=${encodeURIComponent(resolvedNinjaLeague)}&type=${encodeURIComponent(cat.type)}`
            );
            return { type: cat.type, category: cat.category, data };
          })
        );
        for (const r of settled) {
          if (r.status === 'fulfilled') fetchedOverviews.push(r.value);
        }
      }

      for (const entry of fetchedOverviews) {
        const lines = Array.isArray(entry.data.lines) ? entry.data.lines : [];
        const itemsList = Array.isArray(entry.data.items) ? entry.data.items : [];
        const itemById = new Map(itemsList.filter((i) => i?.id).map((i) => [i.id!, i]));
        let count = 0;

        for (const line of lines) {
          if (
            !line?.id ||
            typeof line.primaryValue !== 'number' ||
            !Number.isFinite(line.primaryValue) ||
            line.primaryValue <= 0
          ) {
            continue;
          }
          const meta = itemById.get(line.id);
          const displayName = (meta?.name || line.id).trim();
          const norm = normalizeItemName(displayName);
          if (!displayName) continue;

          let priceEx: number;
          if (norm === 'divine orb') priceEx = ninjaDivToEx;
          else if (norm === 'chaos orb') priceEx = ninjaChaosToEx;
          else if (norm === 'exalted orb') priceEx = 1;
          else priceEx = line.primaryValue * ninjaDivToEx;

          if (!Number.isFinite(priceEx) || priceEx <= 0) continue;

          const category = classifyLiveItemCategory(displayName, entry.category);
          const cand = ensureCandidate(displayName, category);
          cand.ninjaPriceEx = priceEx;
          cand.ninjaVolumeEx = Math.max(0, (line.volumePrimaryValue ?? 0) * ninjaDivToEx);
          cand.ninjaSamples = Math.max(1, Math.round(line.volumePrimaryValue ?? 1));
          cand.ninjaLogs = buildSnapshotsFromNinja7dSparkline(
            priceEx,
            line.sparkline?.data,
            line.sparkline?.totalChange,
            nowMs
          );
          count++;
        }

        if (count > 0) {
          sourcesUsed.add('poe.ninja');
          categoryStats.push({
            type: `Ninja:${entry.type}`,
            category: entry.category,
            count,
            source: 'poe.ninja',
          });
        }
      }

      // Fetch real cross-currency pairs from poe.ninja details for top 4 currencies
      const detailIds = ['divine-orb', 'chaos-orb', 'orb-of-annulment', 'vaal-orb'];
      const currencyItemsById = new Map(
        (currencyOverview.items ?? []).filter((i) => i.id).map((i) => [i.id!, i.name || i.id!])
      );
      const detailResults = await Promise.allSettled(
        detailIds.map((dId) =>
          fetchAllowlistedJson<PoeNinjaDetailsResponse>(
            POE_NINJA_ORIGIN,
            `/poe2/api/economy/exchange/current/details?league=${encodeURIComponent(resolvedNinjaLeague)}&type=Currency&id=${encodeURIComponent(dId)}`
          )
        )
      );
      for (const dr of detailResults) {
        if (dr.status !== 'fulfilled' || !dr.value.item?.name || !Array.isArray(dr.value.pairs)) {
          continue;
        }
        const baseName = dr.value.item.name.trim();
        for (const pair of dr.value.pairs) {
          if (!pair.id || !pair.rate || pair.rate <= 0) continue;
          const quoteName = (currencyItemsById.get(pair.id) || pair.id).trim();
          if (!quoteName || quoteName.toLowerCase() === baseName.toLowerCase()) continue;
          collectedPairs.push({
            base_name: baseName,
            quote_name: quoteName,
            rate: Number(pair.rate.toFixed(6)),
            reverse_rate: Number((1 / pair.rate).toFixed(6)),
            volume_ex: Number(((pair.volumePrimaryValue ?? 0) * ninjaDivToEx).toFixed(2)),
            source: 'poe.ninja',
            updated_at: nowIso,
          });
        }
      }
    }
  } catch {
    // Non-fatal if poe.ninja doesn't index this league yet
  }

  if (fusedMap.size === 0) {
    throw new Error(`未从 PoE2 Scout 或 poe.ninja 获取到 ${targetLeague} 的有效行情数据`);
  }

  if (divToEx <= 0) divToEx = 280;
  if (chaosToEx <= 0) chaosToEx = Number((divToEx / 25).toFixed(2));

  // Ensure baseline Exalted / Divine / Chaos nodes exist
  if (!fusedMap.has('exalted orb')) {
    const ex = ensureCandidate('Exalted Orb', 'currency');
    ex.scoutPriceEx = 1;
    ex.scoutSamples = 999;
  }
  if (!fusedMap.has('divine orb')) {
    const div = ensureCandidate('Divine Orb', 'currency');
    div.scoutPriceEx = divToEx;
    div.scoutSamples = 999;
  }
  if (!fusedMap.has('chaos orb')) {
    const ch = ensureCandidate('Chaos Orb', 'currency');
    ch.scoutPriceEx = chaosToEx;
    ch.scoutSamples = 500;
  }

  // =========================================================================
  // Cross-Source Fusion & SQLite Persistence
  // =========================================================================
  let itemsUpdated = 0;
  let uniqueItemsSynced = 0;
  let currencyItemsSynced = 0;
  let dualVerifiedCount = 0;
  let snapshotsRecorded = 0;

  for (const cand of fusedMap.values()) {
    const hasScout = typeof cand.scoutPriceEx === 'number' && cand.scoutPriceEx > 0;
    const hasNinja = typeof cand.ninjaPriceEx === 'number' && cand.ninjaPriceEx > 0;
    if (!hasScout && !hasNinja) continue;

    let finalPriceEx: number;
    let priceSource: 'dual_api' | 'poe2scout' | 'poe.ninja';
    let divergencePct: number | null = null;
    let secondaryPriceEx: number | null = null;
    let sampleCount: number;

    if (hasNinja && hasScout) {
      const pS = cand.scoutPriceEx!;
      const pN = cand.ninjaPriceEx!;
      const minP = Math.min(pS, pN);
      divergencePct = minP > 0 ? Number(((Math.abs(pS - pN) / minP) * 100).toFixed(1)) : 0;
      // Prioritize poe.ninja (real GGG Currency Exchange volume) as authoritative primary price;
      // keep PoE2 Scout as secondary cross-verification reference.
      finalPriceEx = pN;
      secondaryPriceEx = pS;
      priceSource = 'dual_api';
      sampleCount = Math.max(cand.ninjaSamples ?? 1, cand.scoutSamples ?? 1);
      dualVerifiedCount++;
    } else if (hasNinja) {
      finalPriceEx = cand.ninjaPriceEx!;
      priceSource = 'poe.ninja';
      sampleCount = Math.max(1, cand.ninjaSamples ?? 1);
    } else {
      finalPriceEx = cand.scoutPriceEx!;
      priceSource = 'poe2scout';
      sampleCount = Math.max(1, cand.scoutSamples ?? 1);
    }

    // Confidence classification based on source consensus + liquidity
    let confidence: PriceConfidence = 'medium';
    if (priceSource === 'dual_api') {
      if ((divergencePct ?? 0) <= 20 && sampleCount >= 5) confidence = 'high';
      else if ((divergencePct ?? 0) > 45 && sampleCount <= 2) confidence = 'low';
      else confidence = 'medium';
    } else if (priceSource === 'poe.ninja') {
      if (sampleCount >= 8) confidence = 'high';
      else if (sampleCount <= 1) confidence = 'low';
      else confidence = 'medium';
    } else {
      if (sampleCount >= 18) confidence = 'high';
      else if (sampleCount <= 3) confidence = 'low';
      else confidence = 'medium';
    }

    // Store unit cleanly (exalted for anchor currencies & sub-0.85 div items, divine for high-value items)
    let unit: CurrencyUnit;
    let avgPrice: number;
    if (cand.normalized === 'divine orb') {
      unit = 'exalted';
      avgPrice = Number(divToEx.toFixed(2));
    } else if (cand.normalized === 'chaos orb') {
      unit = 'exalted';
      avgPrice = Number(chaosToEx.toFixed(2));
    } else if (cand.normalized === 'exalted orb') {
      unit = 'exalted';
      avgPrice = 1;
    } else if (finalPriceEx >= divToEx * 0.85) {
      unit = 'divine';
      avgPrice = Number((finalPriceEx / divToEx).toFixed(3));
    } else {
      unit = 'exalted';
      avgPrice = Number(finalPriceEx.toFixed(2));
    }

    if (!Number.isFinite(avgPrice) || avgPrice <= 0) continue;

    // Populate real historical snapshots cleanly (prefer poe.ninja 7d sparkline when available)
    db.clearSnapshotsForItem(cand.normalized, targetLeague);

    const historyPoints =
      cand.ninjaLogs && cand.ninjaLogs.length > 0
        ? cand.ninjaLogs.map((l) => ({
            priceEx: l.priceEx,
            capturedAt: l.capturedAt,
            qty: sampleCount,
          }))
        : (cand.scoutLogs ?? []).map((l) => ({
            priceEx: l.priceEx,
            capturedAt: l.capturedAt,
            qty: l.qty,
          }));

    for (const pt of historyPoints) {
      const snapPrice =
        unit === 'divine' ? Number((pt.priceEx / divToEx).toFixed(4)) : Number(pt.priceEx.toFixed(4));
      if (!Number.isFinite(snapPrice) || snapPrice <= 0) continue;
      db.insertSnapshot({
        item_name: cand.name,
        normalized_name: cand.normalized,
        league: targetLeague,
        price: snapPrice,
        unit,
        sample_count: pt.qty,
        captured_at: pt.capturedAt,
      });
      snapshotsRecorded++;
    }

    const secondaryStored =
      secondaryPriceEx !== null
        ? unit === 'divine'
          ? Number((secondaryPriceEx / divToEx).toFixed(3))
          : Number(secondaryPriceEx.toFixed(2))
        : null;

    db.upsertMarketItem({
      name: cand.name,
      category: cand.category,
      league: targetLeague,
      avg_price: avgPrice,
      unit,
      sample_count: sampleCount,
      updated_at: nowIso,
      price_source: priceSource,
      confidence,
      source_divergence_pct: divergencePct,
      trade_volume: cand.ninjaVolumeEx ?? null,
      secondary_price: secondaryStored,
      record_snapshot: true,
    });

    itemsUpdated++;
    snapshotsRecorded++;
    if (cand.category === 'unique') uniqueItemsSynced++;
    else currencyItemsSynced++;
  }

  // Persist real exchange pairs for Arbitrage Radar
  if (collectedPairs.length > 0) {
    db.replaceMarketPairs(targetLeague, collectedPairs);
  }

  const finalSource: 'dual_api' | 'poe2scout' | 'poe.ninja' =
    sourcesUsed.has('poe2scout') && sourcesUsed.has('poe.ninja')
      ? 'dual_api'
      : sourcesUsed.has('poe2scout')
        ? 'poe2scout'
        : 'poe.ninja';

  db.recordSyncMetadata(targetLeague, finalSource, itemsUpdated, nowIso);

  return {
    source: finalSource,
    sourcesUsed: Array.from(sourcesUsed),
    league: targetLeague,
    syncedAt: nowIso,
    itemsUpdated,
    uniqueItemsSynced,
    currencyItemsSynced,
    dualVerifiedCount,
    pairsSynced: collectedPairs.length,
    snapshotsRecorded,
    divineToExalted: Number(divToEx.toFixed(2)),
    chaosToExalted: Number(chaosToEx.toFixed(2)),
    categories: categoryStats,
  };
}

// Keep backwards-compatible alias
export const syncLiveMarketFromPoeNinja = syncLiveMarketDualSource;
