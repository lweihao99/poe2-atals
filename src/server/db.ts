import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_LEAGUES,
  convertPrice,
  normalizeCategory,
  normalizeConfidence,
  normalizeItemName,
  normalizeUnit,
} from '../shared/types.ts';
import type {
  AlertCondition,
  AutomationSettings,
  BossDifficultyTier,
  BossRunDropEntry,
  BossRunRecord,
  CurrencyRates,
  CurrencyUnit,
  HelperLookupResultItem,
  ItemCategory,
  MappingSession,
  MappingStrategyKey,
  MarketItem,
  MarketPair,
  PriceAlert,
  PriceConfidence,
  PriceSnapshot,
  SavedConfigRecord,
} from '../shared/types.ts';

interface RawMarketRow {
  id: number;
  name: string;
  normalized_name: string;
  category: string;
  league: string;
  avg_price: number;
  unit: string;
  sample_count: number;
  updated_at: string;
  bid_price?: number | null;
  ask_price?: number | null;
  price_source?: string | null;
  confidence?: string | null;
  source_divergence_pct?: number | null;
  trade_volume?: number | null;
  secondary_price?: number | null;
}

interface RawPairRow {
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

interface RawSnapshotRow {
  id: number;
  item_name: string;
  normalized_name: string;
  league: string;
  price: number;
  unit: string;
  sample_count: number;
  captured_at: string;
}

interface RawAlertRow {
  id: number;
  item_name: string;
  normalized_name: string;
  league: string;
  condition: string;
  target_price: number;
  unit: string;
  enabled: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

interface RawMappingRow {
  id: number;
  league: string;
  strategy: string;
  maps_run: number;
  duration_minutes: number;
  investment_ex: number;
  gross_return_ex: number;
  notes: string;
  recorded_at: string;
}

interface RawBossRunRow {
  id: number;
  league: string;
  boss_id: string;
  difficulty: number;
  ticket_cost_ex: number;
  gross_return_ex: number;
  duration_minutes: number;
  drops_json: string;
  notes: string;
  recorded_at: string;
}

interface RawSavedConfigRow {
  id: number;
  kind: string;
  name: string;
  league: string;
  payload_json: string;
  updated_at: string;
}

const DEFAULT_AUTOMATION_SETTINGS: AutomationSettings = {
  autoSyncEnabled: false,
  autoSyncIntervalMinutes: 30,
  autoSyncLeague: DEFAULT_LEAGUES[0],
  browserNotifyEnabled: true,
  soundAlertEnabled: false,
  webhookEnabled: false,
  webhookUrl: '',
};

export class AtlasDatabase {
  private db: DatabaseSync;

  constructor(dbFilePath: string) {
    const resolved = path.resolve(dbFilePath);
    const dir = path.dirname(resolved);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(resolved);
    this.initSchema();
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS market_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        normalized_name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'currency',
        league TEXT NOT NULL DEFAULT 'Runes of Aldur',
        avg_price REAL NOT NULL,
        unit TEXT NOT NULL DEFAULT 'exalted',
        sample_count INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        bid_price REAL,
        ask_price REAL,
        price_source TEXT DEFAULT 'auto',
        confidence TEXT DEFAULT 'medium',
        source_divergence_pct REAL,
        trade_volume REAL,
        secondary_price REAL,
        UNIQUE(normalized_name, league)
      );

      CREATE INDEX IF NOT EXISTS idx_market_items_league
        ON market_items(league, category);

      CREATE TABLE IF NOT EXISTS market_pairs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        league TEXT NOT NULL,
        base_name TEXT NOT NULL,
        quote_name TEXT NOT NULL,
        rate REAL NOT NULL,
        reverse_rate REAL NOT NULL,
        volume_ex REAL NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'poe2scout',
        updated_at TEXT NOT NULL,
        UNIQUE(league, base_name, quote_name)
      );

      CREATE INDEX IF NOT EXISTS idx_market_pairs_league
        ON market_pairs(league, volume_ex DESC);

      CREATE TABLE IF NOT EXISTS price_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_name TEXT NOT NULL,
        normalized_name TEXT NOT NULL,
        league TEXT NOT NULL,
        price REAL NOT NULL,
        unit TEXT NOT NULL DEFAULT 'exalted',
        sample_count INTEGER NOT NULL DEFAULT 0,
        captured_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_price_snapshots_lookup
        ON price_snapshots(league, normalized_name, captured_at DESC);

      CREATE TABLE IF NOT EXISTS price_alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_name TEXT NOT NULL,
        normalized_name TEXT NOT NULL,
        league TEXT NOT NULL DEFAULT 'Runes of Aldur',
        condition TEXT NOT NULL CHECK(condition IN ('below', 'above')),
        target_price REAL NOT NULL,
        unit TEXT NOT NULL DEFAULT 'exalted',
        enabled INTEGER NOT NULL DEFAULT 1,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_price_alerts_league
        ON price_alerts(league, enabled);

      CREATE TABLE IF NOT EXISTS sync_metadata (
        league TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        item_count INTEGER NOT NULL DEFAULT 0,
        synced_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS saved_configs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        league TEXT NOT NULL DEFAULT '',
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(kind, name, league)
      );

      CREATE INDEX IF NOT EXISTS idx_saved_configs_kind
        ON saved_configs(kind, league);

      CREATE TABLE IF NOT EXISTS mapping_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        league TEXT NOT NULL DEFAULT 'Runes of Aldur',
        strategy TEXT NOT NULL DEFAULT 'breach',
        maps_run INTEGER NOT NULL DEFAULT 1,
        duration_minutes REAL NOT NULL DEFAULT 10,
        investment_ex REAL NOT NULL DEFAULT 0,
        gross_return_ex REAL NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        recorded_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_mapping_sessions_league
        ON mapping_sessions(league, recorded_at DESC);

      CREATE TABLE IF NOT EXISTS boss_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        league TEXT NOT NULL DEFAULT 'Runes of Aldur',
        boss_id TEXT NOT NULL,
        difficulty INTEGER NOT NULL DEFAULT 4,
        ticket_cost_ex REAL NOT NULL DEFAULT 0,
        gross_return_ex REAL NOT NULL DEFAULT 0,
        duration_minutes REAL NOT NULL DEFAULT 4.5,
        drops_json TEXT NOT NULL DEFAULT '[]',
        notes TEXT NOT NULL DEFAULT '',
        recorded_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_boss_runs_league
        ON boss_runs(league, boss_id, recorded_at DESC);
    `);

    // Safe forward migrations for existing SQLite databases
    this.ensureColumn('market_items', 'bid_price', 'REAL');
    this.ensureColumn('market_items', 'ask_price', 'REAL');
    this.ensureColumn('market_items', 'price_source', "TEXT DEFAULT 'auto'");
    this.ensureColumn('market_items', 'confidence', "TEXT DEFAULT 'medium'");
    this.ensureColumn('market_items', 'source_divergence_pct', 'REAL');
    this.ensureColumn('market_items', 'trade_volume', 'REAL');
    this.ensureColumn('market_items', 'secondary_price', 'REAL');
  }

  public recordSyncMetadata(
    league: string,
    source: 'dual_api' | 'poe2scout' | 'poe.ninja' | 'mock' | 'helper_ingest',
    itemCount: number,
    syncedAt?: string
  ): void {
    const stmt = this.db.prepare(`
      INSERT INTO sync_metadata (league, source, item_count, synced_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(league) DO UPDATE SET
        source = excluded.source,
        item_count = excluded.item_count,
        synced_at = excluded.synced_at
    `);
    stmt.run(league, source, itemCount, syncedAt ?? new Date().toISOString());
  }

  public getSyncMetadata(league: string): {
    source: string;
    itemCount: number;
    syncedAt: string;
  } | null {
    const stmt = this.db.prepare(`
      SELECT source, item_count, synced_at
      FROM sync_metadata
      WHERE league = ?
    `);
    const row = stmt.get(league) as
      | { source: string; item_count: number; synced_at: string }
      | undefined;
    if (!row) return null;
    return {
      source: row.source,
      itemCount: Number(row.item_count ?? 0),
      syncedAt: row.synced_at,
    };
  }

  public getPreferredLeague(liveChallengeLeagues: string[] = []): string {
    // 1. Prefer a recently synced active challenge league (non-Standard/Hardcore)
    const liveRow = this.db
      .prepare(
        `SELECT league FROM sync_metadata
         WHERE source IN ('dual_api', 'poe2scout', 'poe.ninja')
           AND LOWER(league) NOT IN ('standard', 'hardcore')
         ORDER BY synced_at DESC LIMIT 1`
      )
      .get() as { league: string } | undefined;
    if (liveRow?.league) return liveRow.league;

    // 2. Otherwise prefer newest discovered live challenge league
    if (liveChallengeLeagues.length > 0) {
      return liveChallengeLeagues[0];
    }

    // 3. Otherwise any recently synced league
    const anyLive = this.db
      .prepare(
        `SELECT league FROM sync_metadata
         WHERE source IN ('dual_api', 'poe2scout', 'poe.ninja')
         ORDER BY synced_at DESC LIMIT 1`
      )
      .get() as { league: string } | undefined;
    if (anyLive?.league) return anyLive.league;

    const anyRow = this.db
      .prepare(`SELECT league FROM sync_metadata ORDER BY synced_at DESC LIMIT 1`)
      .get() as { league: string } | undefined;
    if (anyRow?.league) return anyRow.league;

    return DEFAULT_LEAGUES[0];
  }

  public getLeagues(): string[] {
    const stmt = this.db.prepare(`
      SELECT DISTINCT league FROM market_items
      UNION
      SELECT DISTINCT league FROM price_alerts
      UNION
      SELECT DISTINCT league FROM sync_metadata
      UNION
      SELECT DISTINCT league FROM boss_runs
    `);
    const rows = stmt.all() as Array<{ league: string }>;
    const set = new Set<string>(DEFAULT_LEAGUES);
    for (const row of rows) {
      if (row.league && row.league.trim()) {
        set.add(row.league.trim());
      }
    }
    return Array.from(set);
  }

  public getCurrencyRates(league: string): CurrencyRates {
    const stmt = this.db.prepare(`
      SELECT normalized_name, avg_price, unit
      FROM market_items
      WHERE league = ? AND normalized_name IN ('divine orb', 'chaos orb')
    `);
    const rows = stmt.all(league) as Array<{
      normalized_name: string;
      avg_price: number;
      unit: string;
    }>;

    let divineToExalted = 290;
    let chaosToExalted = 12;

    for (const row of rows) {
      const unit = normalizeUnit(row.unit);
      if (row.normalized_name === 'divine orb' && unit === 'exalted' && row.avg_price > 0) {
        divineToExalted = row.avg_price;
      }
      if (row.normalized_name === 'chaos orb' && unit === 'exalted' && row.avg_price > 0) {
        chaosToExalted = row.avg_price;
      }
    }

    return { divineToExalted, chaosToExalted };
  }

  private computeSnapshotChange(
    normalizedName: string,
    league: string,
    currentPrice: number,
    currentUnit: CurrencyUnit,
    hoursAgo: number,
    rates: CurrencyRates
  ): number | null {
    const cutoffIso = new Date(Date.now() - hoursAgo * 3600 * 1000).toISOString();
    const beforeStmt = this.db.prepare(`
      SELECT price, unit, captured_at
      FROM price_snapshots
      WHERE league = ? AND normalized_name = ? AND captured_at <= ?
      ORDER BY captured_at DESC
      LIMIT 1
    `);
    let ref = beforeStmt.get(league, normalizedName, cutoffIso) as
      | { price: number; unit: string; captured_at: string }
      | undefined;

    if (!ref) {
      const windowStartIso = new Date(Date.now() - (hoursAgo + 3) * 3600 * 1000).toISOString();
      const nearStmt = this.db.prepare(`
        SELECT price, unit, captured_at
        FROM price_snapshots
        WHERE league = ? AND normalized_name = ? AND captured_at >= ? AND captured_at < ?
        ORDER BY captured_at ASC
        LIMIT 1
      `);
      const minGapIso = new Date(Date.now() - Math.max(0.5, hoursAgo * 0.45) * 3600 * 1000).toISOString();
      ref = nearStmt.get(league, normalizedName, windowStartIso, minGapIso) as
        | { price: number; unit: string; captured_at: string }
        | undefined;
    }

    if (!ref || ref.price <= 0) return null;
    const refConverted = convertPrice(ref.price, normalizeUnit(ref.unit), currentUnit, rates);
    if (refConverted <= 0) return null;
    const pct = ((currentPrice - refConverted) / refConverted) * 100;
    return Number(pct.toFixed(2));
  }

  private mapMarketRow(row: RawMarketRow, league: string, rates: CurrencyRates): MarketItem {
    const unit = normalizeUnit(row.unit);
    return {
      id: row.id,
      name: row.name,
      normalized_name: row.normalized_name,
      category: normalizeCategory(row.category),
      league: row.league,
      avg_price: row.avg_price,
      unit,
      sample_count: row.sample_count,
      updated_at: row.updated_at,
      bid_price: row.bid_price ?? null,
      ask_price: row.ask_price ?? null,
      price_source: row.price_source ?? 'auto',
      confidence: normalizeConfidence(row.confidence),
      source_divergence_pct:
        typeof row.source_divergence_pct === 'number' && Number.isFinite(row.source_divergence_pct)
          ? row.source_divergence_pct
          : null,
      trade_volume:
        typeof row.trade_volume === 'number' && Number.isFinite(row.trade_volume)
          ? row.trade_volume
          : null,
      secondary_price:
        typeof row.secondary_price === 'number' && Number.isFinite(row.secondary_price)
          ? row.secondary_price
          : null,
      change_1h: this.computeSnapshotChange(row.normalized_name, league, row.avg_price, unit, 1, rates),
      change_4h: this.computeSnapshotChange(row.normalized_name, league, row.avg_price, unit, 4, rates),
      change_24h: this.computeSnapshotChange(row.normalized_name, league, row.avg_price, unit, 24, rates),
    };
  }

  public getMarketItems(league: string): MarketItem[] {
    const rates = this.getCurrencyRates(league);
    const stmt = this.db.prepare(`
      SELECT id, name, normalized_name, category, league, avg_price, unit, sample_count, updated_at,
             bid_price, ask_price, price_source, confidence, source_divergence_pct, trade_volume, secondary_price
      FROM market_items
      WHERE league = ?
      ORDER BY sample_count DESC, name ASC
    `);
    const rows = stmt.all(league) as unknown as RawMarketRow[];
    return rows.map((row) => this.mapMarketRow(row, league, rates));
  }

  public getItemSnapshots(
    normalizedName: string,
    league: string,
    limit = 64
  ): PriceSnapshot[] {
    const safeLimit = Math.max(2, Math.min(300, Math.floor(limit)));
    const stmt = this.db.prepare(`
      SELECT id, item_name, normalized_name, league, price, unit, sample_count, captured_at
      FROM price_snapshots
      WHERE league = ? AND normalized_name = ?
      ORDER BY captured_at DESC
      LIMIT ?
    `);
    const rows = stmt.all(league, normalizedName, safeLimit) as unknown as RawSnapshotRow[];
    return rows.reverse().map((r) => ({
      id: r.id,
      item_name: r.item_name,
      normalized_name: r.normalized_name,
      league: r.league,
      price: r.price,
      unit: normalizeUnit(r.unit),
      sample_count: r.sample_count,
      captured_at: r.captured_at,
    }));
  }

  public upsertMarketItem(input: {
    name: string;
    category: ItemCategory;
    league: string;
    avg_price: number;
    unit: CurrencyUnit;
    sample_count: number;
    updated_at?: string;
    record_snapshot?: boolean;
    bid_price?: number | null;
    ask_price?: number | null;
    price_source?: string;
    confidence?: PriceConfidence;
    source_divergence_pct?: number | null;
    trade_volume?: number | null;
    secondary_price?: number | null;
  }): MarketItem {
    const cleanName = input.name.trim().slice(0, 120);
    const normalized = normalizeItemName(cleanName);
    const nowIso = input.updated_at ?? new Date().toISOString();

    const upsertStmt = this.db.prepare(`
      INSERT INTO market_items (
        name, normalized_name, category, league, avg_price, unit, sample_count, updated_at,
        bid_price, ask_price, price_source, confidence, source_divergence_pct, trade_volume, secondary_price
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(normalized_name, league) DO UPDATE SET
        name = excluded.name,
        category = CASE WHEN excluded.category != '' THEN excluded.category ELSE market_items.category END,
        avg_price = excluded.avg_price,
        unit = excluded.unit,
        sample_count = excluded.sample_count,
        updated_at = excluded.updated_at,
        bid_price = COALESCE(excluded.bid_price, market_items.bid_price),
        ask_price = COALESCE(excluded.ask_price, market_items.ask_price),
        price_source = COALESCE(excluded.price_source, market_items.price_source),
        confidence = COALESCE(excluded.confidence, market_items.confidence),
        source_divergence_pct = excluded.source_divergence_pct,
        trade_volume = COALESCE(excluded.trade_volume, market_items.trade_volume),
        secondary_price = excluded.secondary_price
    `);
    upsertStmt.run(
      cleanName,
      normalized,
      input.category,
      input.league,
      input.avg_price,
      input.unit,
      input.sample_count,
      nowIso,
      input.bid_price ?? null,
      input.ask_price ?? null,
      input.price_source ?? 'auto',
      input.confidence ?? 'medium',
      input.source_divergence_pct ?? null,
      input.trade_volume ?? null,
      input.secondary_price ?? null
    );

    if (input.record_snapshot !== false) {
      this.insertSnapshot({
        item_name: cleanName,
        normalized_name: normalized,
        league: input.league,
        price: input.avg_price,
        unit: input.unit,
        sample_count: input.sample_count,
        captured_at: nowIso,
      });
    }

    const rates = this.getCurrencyRates(input.league);
    const selectStmt = this.db.prepare(`
      SELECT id, name, normalized_name, category, league, avg_price, unit, sample_count, updated_at,
             bid_price, ask_price, price_source, confidence, source_divergence_pct, trade_volume, secondary_price
      FROM market_items
      WHERE normalized_name = ? AND league = ?
    `);
    const row = selectStmt.get(normalized, input.league) as unknown as RawMarketRow;
    return this.mapMarketRow(row, input.league, rates);
  }

  public insertSnapshot(input: {
    item_name: string;
    normalized_name: string;
    league: string;
    price: number;
    unit: CurrencyUnit;
    sample_count: number;
    captured_at: string;
  }): void {
    const stmt = this.db.prepare(`
      INSERT INTO price_snapshots (item_name, normalized_name, league, price, unit, sample_count, captured_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      input.item_name,
      input.normalized_name,
      input.league,
      input.price,
      input.unit,
      input.sample_count,
      input.captured_at
    );
  }

  public clearSnapshotsForItem(normalizedName: string, league: string): void {
    const stmt = this.db.prepare(`
      DELETE FROM price_snapshots WHERE normalized_name = ? AND league = ?
    `);
    stmt.run(normalizedName, league);
  }

  // =========================================================================
  // Real Exchange Market Pairs (for Arbitrage Radar)
  // =========================================================================

  public replaceMarketPairs(
    league: string,
    pairs: Array<{
      base_name: string;
      quote_name: string;
      rate: number;
      reverse_rate: number;
      volume_ex: number;
      source: string;
      updated_at: string;
    }>
  ): void {
    this.db.prepare(`DELETE FROM market_pairs WHERE league = ?`).run(league);
    const insertStmt = this.db.prepare(`
      INSERT INTO market_pairs (league, base_name, quote_name, rate, reverse_rate, volume_ex, source, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(league, base_name, quote_name) DO UPDATE SET
        rate = excluded.rate,
        reverse_rate = excluded.reverse_rate,
        volume_ex = MAX(market_pairs.volume_ex, excluded.volume_ex),
        source = excluded.source,
        updated_at = excluded.updated_at
    `);
    for (const p of pairs) {
      if (
        !p.base_name ||
        !p.quote_name ||
        !Number.isFinite(p.rate) ||
        p.rate <= 0 ||
        !Number.isFinite(p.reverse_rate) ||
        p.reverse_rate <= 0
      ) {
        continue;
      }
      insertStmt.run(
        league,
        p.base_name.trim(),
        p.quote_name.trim(),
        p.rate,
        p.reverse_rate,
        Math.max(0, p.volume_ex || 0),
        p.source,
        p.updated_at
      );
    }
  }

  public getMarketPairs(league: string): MarketPair[] {
    const stmt = this.db.prepare(`
      SELECT id, league, base_name, quote_name, rate, reverse_rate, volume_ex, source, updated_at
      FROM market_pairs
      WHERE league = ?
      ORDER BY volume_ex DESC
    `);
    const rows = stmt.all(league) as unknown as RawPairRow[];
    return rows.map((r) => ({
      id: r.id,
      league: r.league,
      base_name: r.base_name,
      quote_name: r.quote_name,
      rate: r.rate,
      reverse_rate: r.reverse_rate,
      volume_ex: r.volume_ex,
      source: r.source,
      updated_at: r.updated_at,
    }));
  }

  // =========================================================================
  // Price Alerts
  // =========================================================================

  public getAlerts(league?: string): PriceAlert[] {
    const stmt = league
      ? this.db.prepare(`
          SELECT id, item_name, normalized_name, league, condition, target_price, unit, enabled, notes, created_at, updated_at
          FROM price_alerts
          WHERE league = ?
          ORDER BY enabled DESC, updated_at DESC
        `)
      : this.db.prepare(`
          SELECT id, item_name, normalized_name, league, condition, target_price, unit, enabled, notes, created_at, updated_at
          FROM price_alerts
          ORDER BY enabled DESC, updated_at DESC
        `);

    const rows = (league ? stmt.all(league) : stmt.all()) as unknown as RawAlertRow[];
    const ratesCache = new Map<string, CurrencyRates>();

    const itemStmt = this.db.prepare(`
      SELECT avg_price, unit
      FROM market_items
      WHERE normalized_name = ? AND league = ?
    `);

    return rows.map((row) => {
      let rates = ratesCache.get(row.league);
      if (!rates) {
        rates = this.getCurrencyRates(row.league);
        ratesCache.set(row.league, rates);
      }

      const market = itemStmt.get(row.normalized_name, row.league) as
        | { avg_price: number; unit: string }
        | undefined;

      const alertUnit = normalizeUnit(row.unit);
      const condition: AlertCondition = row.condition === 'above' ? 'above' : 'below';
      const enabled = row.enabled === 1;

      let currentPrice: number | null = null;
      let currentUnit: CurrencyUnit | null = null;
      let triggered = false;

      if (market && market.avg_price > 0) {
        currentUnit = normalizeUnit(market.unit);
        currentPrice = market.avg_price;
        const comparableCurrent = convertPrice(market.avg_price, currentUnit, alertUnit, rates);
        if (enabled) {
          triggered =
            condition === 'below'
              ? comparableCurrent <= row.target_price
              : comparableCurrent >= row.target_price;
        }
      }

      return {
        id: row.id,
        item_name: row.item_name,
        normalized_name: row.normalized_name,
        league: row.league,
        condition,
        target_price: row.target_price,
        unit: alertUnit,
        enabled,
        notes: row.notes ?? '',
        created_at: row.created_at,
        updated_at: row.updated_at,
        current_price: currentPrice,
        current_unit: currentUnit,
        triggered,
      };
    });
  }

  public createAlert(input: {
    item_name: string;
    league: string;
    condition: AlertCondition;
    target_price: number;
    unit: CurrencyUnit;
    enabled?: boolean;
    notes?: string;
  }): PriceAlert {
    const cleanName = input.item_name.trim().slice(0, 120);
    const normalized = normalizeItemName(cleanName);
    const nowIso = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO price_alerts (item_name, normalized_name, league, condition, target_price, unit, enabled, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const result = stmt.run(
      cleanName,
      normalized,
      input.league,
      input.condition,
      input.target_price,
      input.unit,
      input.enabled === false ? 0 : 1,
      (input.notes ?? '').trim().slice(0, 200),
      nowIso,
      nowIso
    );
    const insertedId = Number(result.lastInsertRowid);
    const all = this.getAlerts(input.league);
    const created = all.find((a) => a.id === insertedId);
    if (!created) {
      throw new Error('Failed to load created price alert');
    }
    return created;
  }

  public updateAlert(
    id: number,
    patch: {
      item_name?: string;
      league?: string;
      condition?: AlertCondition;
      target_price?: number;
      unit?: CurrencyUnit;
      enabled?: boolean;
      notes?: string;
    }
  ): PriceAlert | null {
    const existingStmt = this.db.prepare(`
      SELECT id, item_name, normalized_name, league, condition, target_price, unit, enabled, notes, created_at, updated_at
      FROM price_alerts
      WHERE id = ?
    `);
    const existing = existingStmt.get(id) as unknown as RawAlertRow | undefined;
    if (!existing) return null;

    const nextName =
      patch.item_name !== undefined ? patch.item_name.trim().slice(0, 120) : existing.item_name;
    const nextNorm = normalizeItemName(nextName);
    const nextLeague = patch.league !== undefined ? patch.league.trim() : existing.league;
    const nextCondition: AlertCondition =
      patch.condition !== undefined
        ? patch.condition
        : existing.condition === 'above'
          ? 'above'
          : 'below';
    const nextTarget =
      patch.target_price !== undefined ? patch.target_price : existing.target_price;
    const nextUnit = patch.unit !== undefined ? patch.unit : normalizeUnit(existing.unit);
    const nextEnabled =
      patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled;
    const nextNotes =
      patch.notes !== undefined ? patch.notes.trim().slice(0, 200) : existing.notes;
    const nowIso = new Date().toISOString();

    const updateStmt = this.db.prepare(`
      UPDATE price_alerts
      SET item_name = ?, normalized_name = ?, league = ?, condition = ?, target_price = ?, unit = ?, enabled = ?, notes = ?, updated_at = ?
      WHERE id = ?
    `);
    updateStmt.run(
      nextName,
      nextNorm,
      nextLeague,
      nextCondition,
      nextTarget,
      nextUnit,
      nextEnabled,
      nextNotes,
      nowIso,
      id
    );

    const refreshed = this.getAlerts(nextLeague).find((a) => a.id === id);
    return refreshed ?? null;
  }

  public deleteAlert(id: number): boolean {
    const stmt = this.db.prepare(`DELETE FROM price_alerts WHERE id = ?`);
    const res = stmt.run(id);
    return Number(res.changes) > 0;
  }

  public lookupItems(league: string, queries: string[]): HelperLookupResultItem[] {
    const rates = this.getCurrencyRates(league);
    const itemStmt = this.db.prepare(`
      SELECT id, name, normalized_name, category, league, avg_price, unit, sample_count, updated_at, price_source, confidence
      FROM market_items
      WHERE league = ? AND normalized_name = ?
    `);
    const alerts = this.getAlerts(league);

    return queries.slice(0, 100).map((query) => {
      const normalized = normalizeItemName(query);
      const row = itemStmt.get(league, normalized) as unknown as RawMarketRow | undefined;
      if (!row) {
        return { query, found: false };
      }

      const unit = normalizeUnit(row.unit);
      const itemAlerts = alerts
        .filter((a) => a.normalized_name === normalized && a.enabled)
        .map((a) => ({
          id: a.id,
          condition: a.condition,
          target_price: a.target_price,
          unit: a.unit,
          triggered: a.triggered,
        }));

      return {
        query,
        found: true,
        name: row.name,
        category: normalizeCategory(row.category),
        avg_price: row.avg_price,
        unit,
        sample_count: row.sample_count,
        price_source: row.price_source ?? 'auto',
        confidence: normalizeConfidence(row.confidence),
        change_1h: this.computeSnapshotChange(normalized, league, row.avg_price, unit, 1, rates),
        change_4h: this.computeSnapshotChange(normalized, league, row.avg_price, unit, 4, rates),
        change_24h: this.computeSnapshotChange(normalized, league, row.avg_price, unit, 24, rates),
        updated_at: row.updated_at,
        alerts: itemAlerts,
      };
    });
  }

  // =========================================================================
  // Saved Configs (Crafting Presets, Bossing Tweaks, Stash Lists, Settings)
  // =========================================================================

  public getSavedConfigs<T = unknown>(
    kind: SavedConfigRecord['kind'],
    league?: string
  ): Array<SavedConfigRecord<T>> {
    const stmt =
      league !== undefined
        ? this.db.prepare(`
            SELECT id, kind, name, league, payload_json, updated_at
            FROM saved_configs
            WHERE kind = ? AND league = ?
            ORDER BY updated_at DESC
          `)
        : this.db.prepare(`
            SELECT id, kind, name, league, payload_json, updated_at
            FROM saved_configs
            WHERE kind = ?
            ORDER BY updated_at DESC
          `);

    const rows = (league !== undefined ? stmt.all(kind, league) : stmt.all(kind)) as unknown as RawSavedConfigRow[];
    return rows.map((r) => {
      let parsed: unknown = {};
      try {
        parsed = JSON.parse(r.payload_json);
      } catch {
        parsed = {};
      }
      return {
        id: r.id,
        kind: r.kind as SavedConfigRecord['kind'],
        name: r.name,
        league: r.league,
        payload: parsed as T,
        updated_at: r.updated_at,
      };
    });
  }

  public upsertSavedConfig<T>(input: {
    kind: SavedConfigRecord['kind'];
    name: string;
    league?: string;
    payload: T;
  }): SavedConfigRecord<T> {
    const cleanName = input.name.trim().slice(0, 100);
    const cleanLeague = (input.league ?? '').trim().slice(0, 64);
    const nowIso = new Date().toISOString();
    const json = JSON.stringify(input.payload);

    const stmt = this.db.prepare(`
      INSERT INTO saved_configs (kind, name, league, payload_json, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(kind, name, league) DO UPDATE SET
        payload_json = excluded.payload_json,
        updated_at = excluded.updated_at
    `);
    stmt.run(input.kind, cleanName, cleanLeague, json, nowIso);

    const row = this.db
      .prepare(
        `SELECT id, kind, name, league, payload_json, updated_at FROM saved_configs WHERE kind = ? AND name = ? AND league = ?`
      )
      .get(input.kind, cleanName, cleanLeague) as unknown as RawSavedConfigRow;

    return {
      id: row.id,
      kind: row.kind as SavedConfigRecord['kind'],
      name: row.name,
      league: row.league,
      payload: JSON.parse(row.payload_json) as T,
      updated_at: row.updated_at,
    };
  }

  public deleteSavedConfig(id: number): boolean {
    const res = this.db.prepare(`DELETE FROM saved_configs WHERE id = ?`).run(id);
    return Number(res.changes) > 0;
  }

  public getAutomationSettings(): AutomationSettings {
    const records = this.getSavedConfigs<Partial<AutomationSettings>>('app_settings', '');
    const stored = records.find((r) => r.name === 'automation')?.payload;
    if (!stored) return { ...DEFAULT_AUTOMATION_SETTINGS };
    return {
      autoSyncEnabled: Boolean(stored.autoSyncEnabled),
      autoSyncIntervalMinutes: Math.max(
        10,
        Math.min(360, Number(stored.autoSyncIntervalMinutes) || 30)
      ),
      autoSyncLeague:
        typeof stored.autoSyncLeague === 'string' && stored.autoSyncLeague.trim()
          ? stored.autoSyncLeague.trim()
          : DEFAULT_LEAGUES[0],
      browserNotifyEnabled: stored.browserNotifyEnabled !== false,
      soundAlertEnabled: Boolean(stored.soundAlertEnabled),
      webhookEnabled: Boolean(stored.webhookEnabled),
      webhookUrl: typeof stored.webhookUrl === 'string' ? stored.webhookUrl.trim() : '',
    };
  }

  public saveAutomationSettings(patch: Partial<AutomationSettings>): AutomationSettings {
    const current = this.getAutomationSettings();
    const merged: AutomationSettings = {
      autoSyncEnabled:
        patch.autoSyncEnabled !== undefined ? Boolean(patch.autoSyncEnabled) : current.autoSyncEnabled,
      autoSyncIntervalMinutes:
        patch.autoSyncIntervalMinutes !== undefined
          ? Math.max(10, Math.min(360, Number(patch.autoSyncIntervalMinutes) || 30))
          : current.autoSyncIntervalMinutes,
      autoSyncLeague:
        patch.autoSyncLeague !== undefined && patch.autoSyncLeague.trim()
          ? patch.autoSyncLeague.trim().slice(0, 64)
          : current.autoSyncLeague,
      browserNotifyEnabled:
        patch.browserNotifyEnabled !== undefined
          ? Boolean(patch.browserNotifyEnabled)
          : current.browserNotifyEnabled,
      soundAlertEnabled:
        patch.soundAlertEnabled !== undefined
          ? Boolean(patch.soundAlertEnabled)
          : current.soundAlertEnabled,
      webhookEnabled:
        patch.webhookEnabled !== undefined ? Boolean(patch.webhookEnabled) : current.webhookEnabled,
      webhookUrl:
        patch.webhookUrl !== undefined ? patch.webhookUrl.trim().slice(0, 300) : current.webhookUrl,
    };
    this.upsertSavedConfig({
      kind: 'app_settings',
      name: 'automation',
      league: '',
      payload: merged,
    });
    return merged;
  }

  // =========================================================================
  // Mapping Sessions Tracker
  // =========================================================================

  public getMappingSessions(league: string, limit = 100): MappingSession[] {
    const stmt = this.db.prepare(`
      SELECT id, league, strategy, maps_run, duration_minutes, investment_ex, gross_return_ex, notes, recorded_at
      FROM mapping_sessions
      WHERE league = ?
      ORDER BY recorded_at DESC
      LIMIT ?
    `);
    const rows = stmt.all(league, Math.max(1, Math.min(300, limit))) as unknown as RawMappingRow[];
    return rows.map((r) => ({
      id: r.id,
      league: r.league,
      strategy: r.strategy as MappingStrategyKey,
      maps_run: r.maps_run,
      duration_minutes: r.duration_minutes,
      investment_ex: r.investment_ex,
      gross_return_ex: r.gross_return_ex,
      notes: r.notes ?? '',
      recorded_at: r.recorded_at,
    }));
  }

  public createMappingSession(input: {
    league: string;
    strategy: MappingStrategyKey;
    maps_run: number;
    duration_minutes: number;
    investment_ex: number;
    gross_return_ex: number;
    notes?: string;
  }): MappingSession {
    const nowIso = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO mapping_sessions (league, strategy, maps_run, duration_minutes, investment_ex, gross_return_ex, notes, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const res = stmt.run(
      input.league,
      input.strategy,
      Math.max(1, Math.round(input.maps_run)),
      Math.max(0.5, input.duration_minutes),
      Math.max(0, input.investment_ex),
      Math.max(0, input.gross_return_ex),
      (input.notes ?? '').trim().slice(0, 200),
      nowIso
    );
    const id = Number(res.lastInsertRowid);
    const created = this.getMappingSessions(input.league, 50).find((s) => s.id === id);
    if (!created) throw new Error('Failed to load mapping session');
    return created;
  }

  public deleteMappingSession(id: number): boolean {
    const res = this.db.prepare(`DELETE FROM mapping_sessions WHERE id = ?`).run(id);
    return Number(res.changes) > 0;
  }

  // =========================================================================
  // Boss Runs Tracker (Actual Kills vs Theoretical EV)
  // =========================================================================

  public getBossRuns(league: string, bossId?: string, limit = 120): BossRunRecord[] {
    const safeLimit = Math.max(1, Math.min(300, limit));
    const stmt = bossId
      ? this.db.prepare(`
          SELECT id, league, boss_id, difficulty, ticket_cost_ex, gross_return_ex, duration_minutes, drops_json, notes, recorded_at
          FROM boss_runs
          WHERE league = ? AND boss_id = ?
          ORDER BY recorded_at DESC
          LIMIT ?
        `)
      : this.db.prepare(`
          SELECT id, league, boss_id, difficulty, ticket_cost_ex, gross_return_ex, duration_minutes, drops_json, notes, recorded_at
          FROM boss_runs
          WHERE league = ?
          ORDER BY recorded_at DESC
          LIMIT ?
        `);
    const rows = (bossId ? stmt.all(league, bossId, safeLimit) : stmt.all(league, safeLimit)) as unknown as RawBossRunRow[];
    return rows.map((r) => {
      let drops: BossRunDropEntry[] = [];
      try {
        const parsed = JSON.parse(r.drops_json);
        if (Array.isArray(parsed)) drops = parsed as BossRunDropEntry[];
      } catch {
        drops = [];
      }
      const diff = Math.max(0, Math.min(4, Math.round(r.difficulty))) as BossDifficultyTier;
      return {
        id: r.id,
        league: r.league,
        boss_id: r.boss_id,
        difficulty: diff,
        ticket_cost_ex: r.ticket_cost_ex,
        gross_return_ex: r.gross_return_ex,
        duration_minutes: r.duration_minutes,
        drops,
        notes: r.notes ?? '',
        recorded_at: r.recorded_at,
      };
    });
  }

  public createBossRun(input: {
    league: string;
    boss_id: string;
    difficulty: BossDifficultyTier;
    ticket_cost_ex: number;
    gross_return_ex: number;
    duration_minutes: number;
    drops: BossRunDropEntry[];
    notes?: string;
  }): BossRunRecord {
    const nowIso = new Date().toISOString();
    const cleanDrops = (Array.isArray(input.drops) ? input.drops : [])
      .slice(0, 20)
      .filter((d) => typeof d?.itemName === 'string' && d.itemName.trim().length > 0)
      .map((d) => ({
        itemName: d.itemName.trim().slice(0, 120),
        qty: Math.max(1, Math.min(999, Math.round(Number(d.qty) || 1))),
        valueEx: Math.max(0, Number(d.valueEx) || 0),
      }));

    const stmt = this.db.prepare(`
      INSERT INTO boss_runs (league, boss_id, difficulty, ticket_cost_ex, gross_return_ex, duration_minutes, drops_json, notes, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const res = stmt.run(
      input.league,
      input.boss_id.trim().slice(0, 64),
      Math.max(0, Math.min(4, Math.round(input.difficulty))),
      Math.max(0, Number(input.ticket_cost_ex.toFixed(2))),
      Math.max(0, Number(input.gross_return_ex.toFixed(2))),
      Math.max(0.5, Number(input.duration_minutes.toFixed(2))),
      JSON.stringify(cleanDrops),
      (input.notes ?? '').trim().slice(0, 200),
      nowIso
    );
    const id = Number(res.lastInsertRowid);
    const created = this.getBossRuns(input.league, input.boss_id, 50).find((r) => r.id === id);
    if (!created) throw new Error('Failed to load boss run');
    return created;
  }

  public deleteBossRun(id: number): boolean {
    const res = this.db.prepare(`DELETE FROM boss_runs WHERE id = ?`).run(id);
    return Number(res.changes) > 0;
  }

  public getStats(league: string): {
    itemCount: number;
    snapshotCount: number;
    alertCount: number;
    triggeredAlerts: number;
  } {
    const items = this.db
      .prepare(`SELECT COUNT(*) as c FROM market_items WHERE league = ?`)
      .get(league) as { c: number };
    const snaps = this.db
      .prepare(`SELECT COUNT(*) as c FROM price_snapshots WHERE league = ?`)
      .get(league) as { c: number };
    const alerts = this.getAlerts(league);
    return {
      itemCount: Number(items.c ?? 0),
      snapshotCount: Number(snaps.c ?? 0),
      alertCount: alerts.length,
      triggeredAlerts: alerts.filter((a) => a.triggered).length,
    };
  }
}
