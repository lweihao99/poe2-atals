import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_LEAGUES,
  convertPrice,
  normalizeCategory,
  normalizeItemName,
  normalizeUnit,
} from '../shared/types.ts';
import type {
  AlertCondition,
  CurrencyRates,
  CurrencyUnit,
  HelperLookupResultItem,
  ItemCategory,
  MarketItem,
  PriceAlert,
  PriceSnapshot,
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

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS market_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        normalized_name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'currency',
        league TEXT NOT NULL DEFAULT 'Dawn of the Hunt',
        avg_price REAL NOT NULL,
        unit TEXT NOT NULL DEFAULT 'exalted',
        sample_count INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        UNIQUE(normalized_name, league)
      );

      CREATE INDEX IF NOT EXISTS idx_market_items_league
        ON market_items(league, category);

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
        league TEXT NOT NULL DEFAULT 'Dawn of the Hunt',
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
    `);
  }

  public getLeagues(): string[] {
    const stmt = this.db.prepare(`
      SELECT DISTINCT league FROM market_items
      UNION
      SELECT DISTINCT league FROM price_alerts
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

    let divineToExalted = 148;
    let chaosToExalted = 4.2;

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
    // Find snapshot closest to or just before cutoff; if none before cutoff, fall back to earliest within window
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
      const windowStartIso = new Date(Date.now() - (hoursAgo + 2) * 3600 * 1000).toISOString();
      const nearStmt = this.db.prepare(`
        SELECT price, unit, captured_at
        FROM price_snapshots
        WHERE league = ? AND normalized_name = ? AND captured_at >= ?
        ORDER BY captured_at ASC
        LIMIT 1
      `);
      ref = nearStmt.get(league, normalizedName, windowStartIso) as
        | { price: number; unit: string; captured_at: string }
        | undefined;
    }

    if (!ref || ref.price <= 0) return null;
    const refConverted = convertPrice(ref.price, normalizeUnit(ref.unit), currentUnit, rates);
    if (refConverted <= 0) return null;
    const pct = ((currentPrice - refConverted) / refConverted) * 100;
    return Number(pct.toFixed(2));
  }

  public getMarketItems(league: string): MarketItem[] {
    const rates = this.getCurrencyRates(league);
    const stmt = this.db.prepare(`
      SELECT id, name, normalized_name, category, league, avg_price, unit, sample_count, updated_at
      FROM market_items
      WHERE league = ?
      ORDER BY sample_count DESC, name ASC
    `);
    const rows = stmt.all(league) as unknown as RawMarketRow[];

    return rows.map((row) => {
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
        change_1h: this.computeSnapshotChange(row.normalized_name, league, row.avg_price, unit, 1, rates),
        change_4h: this.computeSnapshotChange(row.normalized_name, league, row.avg_price, unit, 4, rates),
        change_24h: this.computeSnapshotChange(row.normalized_name, league, row.avg_price, unit, 24, rates),
      };
    });
  }

  public getItemSnapshots(
    normalizedName: string,
    league: string,
    limit = 48
  ): PriceSnapshot[] {
    const safeLimit = Math.max(2, Math.min(200, Math.floor(limit)));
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
  }): MarketItem {
    const cleanName = input.name.trim().slice(0, 120);
    const normalized = normalizeItemName(cleanName);
    const nowIso = input.updated_at ?? new Date().toISOString();

    const upsertStmt = this.db.prepare(`
      INSERT INTO market_items (name, normalized_name, category, league, avg_price, unit, sample_count, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(normalized_name, league) DO UPDATE SET
        name = excluded.name,
        category = CASE WHEN excluded.category != '' THEN excluded.category ELSE market_items.category END,
        avg_price = excluded.avg_price,
        unit = excluded.unit,
        sample_count = excluded.sample_count,
        updated_at = excluded.updated_at
    `);
    upsertStmt.run(
      cleanName,
      normalized,
      input.category,
      input.league,
      input.avg_price,
      input.unit,
      input.sample_count,
      nowIso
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
      SELECT id, name, normalized_name, category, league, avg_price, unit, sample_count, updated_at
      FROM market_items
      WHERE normalized_name = ? AND league = ?
    `);
    const row = selectStmt.get(normalized, input.league) as unknown as RawMarketRow;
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
      change_1h: this.computeSnapshotChange(normalized, input.league, row.avg_price, unit, 1, rates),
      change_4h: this.computeSnapshotChange(normalized, input.league, row.avg_price, unit, 4, rates),
      change_24h: this.computeSnapshotChange(normalized, input.league, row.avg_price, unit, 24, rates),
    };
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

    const nextName = patch.item_name !== undefined ? patch.item_name.trim().slice(0, 120) : existing.item_name;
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
      SELECT id, name, normalized_name, category, league, avg_price, unit, sample_count, updated_at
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
        change_1h: this.computeSnapshotChange(normalized, league, row.avg_price, unit, 1, rates),
        change_4h: this.computeSnapshotChange(normalized, league, row.avg_price, unit, 4, rates),
        change_24h: this.computeSnapshotChange(normalized, league, row.avg_price, unit, 24, rates),
        updated_at: row.updated_at,
        alerts: itemAlerts,
      };
    });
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
