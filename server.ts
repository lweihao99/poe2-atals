import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { AtlasDatabase } from './src/server/db.ts';
import { seedPoE2MockData } from './src/server/mockSeed.ts';
import { buildUserscript } from './src/server/userscript.ts';
import {
  DEFAULT_LEAGUES,
  computeTrimmedMedian,
  convertPrice,
  normalizeCategory,
  normalizeItemName,
  normalizeUnit,
} from './src/shared/types.ts';
import type {
  AlertCondition,
  CurrencyUnit,
  HelperIngestItemSummary,
  IngestListingInput,
  ItemCategory,
} from './src/shared/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const DB_PATH = process.env.ATLAS_DB_PATH?.trim() || './data/market-atlas.db';
const db = new AtlasDatabase(DB_PATH);

function getConfiguredToken(): string {
  return (process.env.ATLAS_INGEST_TOKEN ?? '').trim();
}

function timingSafeTokenMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function requireWriteToken(req: Request, res: Response, next: NextFunction): void {
  const expected = getConfiguredToken();
  if (!expected) {
    // Local debug mode when ATLAS_INGEST_TOKEN is not configured
    next();
    return;
  }
  const provided = String(req.header('X-Atlas-Token') ?? '').trim();
  if (!provided || !timingSafeTokenMatch(provided, expected)) {
    res.status(401).json({
      error: '缺少或无效的 X-Atlas-Token，请配置正确的写入令牌。',
      tokenRequired: true,
    });
    return;
  }
  next();
}

function isAllowedHelperOrigin(origin: string, req: Request): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();

    // Official PoE2 Trade2 domains for Tampermonkey userscript
    if (
      host === 'www.pathofexile.com' ||
      host === 'pathofexile.com' ||
      host === 'poe.game.qq.com' ||
      host === 'pathofexile.tw' ||
      host === 'localhost' ||
      host === '127.0.0.1'
    ) {
      return true;
    }

    // Same-origin / deployed APP_URL
    const reqHost = (req.header('x-forwarded-host') || req.header('host') || '').toLowerCase();
    if (reqHost && parsed.host.toLowerCase() === reqHost) {
      return true;
    }
    const appUrl = process.env.APP_URL?.trim();
    if (appUrl) {
      try {
        if (new URL(appUrl).origin === parsed.origin) return true;
      } catch {
        // ignore invalid APP_URL
      }
    }
  } catch {
    return false;
  }
  return false;
}

function helperCorsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.header('origin');
  res.setHeader('Vary', 'Origin');
  if (origin && isAllowedHelperOrigin(origin, req)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Atlas-Token');
  res.setHeader('Access-Control-Max-Age', '86400');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

function inferCategoryFromName(name: string): ItemCategory {
  const lower = name.toLowerCase();
  if (lower.includes('omen of')) return 'omen';
  if (lower.includes('essence of')) return 'essence';
  if (lower.includes('soul core')) return 'soul_core';
  if (
    lower.includes('fragment') ||
    lower.includes('breachstone') ||
    lower.includes('simulacrum') ||
    lower.includes('audience with') ||
    lower.includes('logbook') ||
    lower.includes('fate')
  ) {
    return 'fragment';
  }
  if (
    lower.includes('orb') ||
    lower.includes('shard') ||
    lower.includes('scroll') ||
    lower.includes('catalyst')
  ) {
    return 'currency';
  }
  return 'unique';
}

function getRequestOrigin(req: Request): string {
  const proto = (req.header('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const host = (req.header('x-forwarded-host') || req.header('host') || `localhost:${PORT}`)
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

function sanitizeLeague(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim().slice(0, 64);
  }
  return DEFAULT_LEAGUES[0];
}

async function createServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));

  // Hosted Tampermonkey Userscript
  app.get('/atlas-helper.user.js', (req: Request, res: Response) => {
    const origin = getRequestOrigin(req);
    const script = buildUserscript(origin);
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.status(200).send(script);
  });

  // Apply CORS + OPTIONS preflight to all /api/helper/* routes
  app.use('/api/helper', helperCorsMiddleware);

  // Runtime config (never exposes secrets)
  app.get('/api/config', (_req: Request, res: Response) => {
    res.json({
      tokenRequired: Boolean(getConfiguredToken()),
      leagues: db.getLeagues(),
    });
  });

  // Main Market Query API
  app.get('/api/market', (req: Request, res: Response) => {
    const league = sanitizeLeague(req.query.league);
    const items = db.getMarketItems(league);
    const rates = db.getCurrencyRates(league);
    const stats = db.getStats(league);
    res.json({
      league,
      leagues: db.getLeagues(),
      rates,
      stats,
      items,
    });
  });

  // Item Snapshot History API
  app.get('/api/market/history', (req: Request, res: Response) => {
    const league = sanitizeLeague(req.query.league);
    const item = typeof req.query.item === 'string' ? req.query.item.trim() : '';
    if (!item) {
      res.status(400).json({ error: '缺少 item 参数' });
      return;
    }
    const limit = Number(req.query.limit) || 48;
    const snapshots = db.getItemSnapshots(normalizeItemName(item), league, limit);
    res.json({ league, item, snapshots });
  });

  // One-click PoE2 Mock Market Seeder
  app.post('/api/market/seed-mock', requireWriteToken, (req: Request, res: Response) => {
    const league = sanitizeLeague(req.body?.league);
    const result = seedPoE2MockData(db, league);
    res.json({
      ok: true,
      league,
      ...result,
    });
  });

  // Alerts CRUD (Main site)
  app.get('/api/alerts', (req: Request, res: Response) => {
    const league = typeof req.query.league === 'string' ? req.query.league.trim() : undefined;
    const alerts = db.getAlerts(league || undefined);
    res.json({ alerts });
  });

  const handleCreateAlert = (req: Request, res: Response): void => {
    const itemName = typeof req.body?.item_name === 'string' ? req.body.item_name.trim() : '';
    const league = sanitizeLeague(req.body?.league);
    const conditionRaw = String(req.body?.condition ?? 'below').toLowerCase();
    const condition: AlertCondition = conditionRaw === 'above' ? 'above' : 'below';
    const targetPrice = Number(req.body?.target_price);
    const unit: CurrencyUnit = normalizeUnit(req.body?.unit);
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

    if (!itemName || itemName.length > 120) {
      res.status(400).json({ error: '请输入有效的物品名称（1-120字符）' });
      return;
    }
    if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
      res.status(400).json({ error: '目标价格必须是大于 0 的数字' });
      return;
    }

    const created = db.createAlert({
      item_name: itemName,
      league,
      condition,
      target_price: Number(targetPrice.toFixed(4)),
      unit,
      enabled: req.body?.enabled !== false,
      notes,
    });
    res.status(201).json({ ok: true, alert: created });
  };

  app.post('/api/alerts', requireWriteToken, handleCreateAlert);

  app.patch('/api/alerts/:id', requireWriteToken, (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: '无效的监控 ID' });
      return;
    }

    const patch: {
      item_name?: string;
      league?: string;
      condition?: AlertCondition;
      target_price?: number;
      unit?: CurrencyUnit;
      enabled?: boolean;
      notes?: string;
    } = {};

    if (req.body?.item_name !== undefined) {
      const n = String(req.body.item_name).trim();
      if (!n || n.length > 120) {
        res.status(400).json({ error: '无效的物品名称' });
        return;
      }
      patch.item_name = n;
    }
    if (req.body?.league !== undefined) patch.league = sanitizeLeague(req.body.league);
    if (req.body?.condition !== undefined) {
      patch.condition = req.body.condition === 'above' ? 'above' : 'below';
    }
    if (req.body?.target_price !== undefined) {
      const p = Number(req.body.target_price);
      if (!Number.isFinite(p) || p <= 0) {
        res.status(400).json({ error: '目标价格必须是大于 0 的数字' });
        return;
      }
      patch.target_price = Number(p.toFixed(4));
    }
    if (req.body?.unit !== undefined) patch.unit = normalizeUnit(req.body.unit);
    if (req.body?.enabled !== undefined) patch.enabled = Boolean(req.body.enabled);
    if (req.body?.notes !== undefined) patch.notes = String(req.body.notes).trim().slice(0, 200);

    const updated = db.updateAlert(id, patch);
    if (!updated) {
      res.status(404).json({ error: '监控规则不存在' });
      return;
    }
    res.json({ ok: true, alert: updated });
  });

  app.delete('/api/alerts/:id', requireWriteToken, (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: '无效的监控 ID' });
      return;
    }
    const deleted = db.deleteAlert(id);
    if (!deleted) {
      res.status(404).json({ error: '监控规则不存在' });
      return;
    }
    res.json({ ok: true });
  });

  // =========================================================================
  // Tampermonkey Helper API (/api/helper/*)
  // =========================================================================

  // 1. Read Main Site (batch lookup, read-only)
  app.post('/api/helper/lookup', (req: Request, res: Response) => {
    const league = sanitizeLeague(req.body?.league);
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const queries = rawItems
      .filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0)
      .map((s: string) => s.trim().slice(0, 120));

    const results = db.lookupItems(league, queries);
    const rates = db.getCurrencyRates(league);
    res.json({
      ok: true,
      league,
      rates,
      results,
    });
  });

  // 2. Feed Main Site (trimmed median ingestion: drop bottom 20% + top 10%)
  app.post('/api/helper/ingest', requireWriteToken, (req: Request, res: Response) => {
    const league = sanitizeLeague(req.body?.league);
    const rawListings = Array.isArray(req.body?.listings)
      ? (req.body.listings as IngestListingInput[])
      : [];

    if (rawListings.length === 0) {
      res.status(400).json({ error: 'listings 不能为空' });
      return;
    }
    if (rawListings.length > 500) {
      res.status(400).json({ error: '单次最多同步 500 条挂单' });
      return;
    }

    const rates = db.getCurrencyRates(league);

    // Group listings by normalized item name
    const groups = new Map<
      string,
      {
        displayName: string;
        category: ItemCategory;
        unitCounts: Record<CurrencyUnit, number>;
        entries: Array<{ price: number; unit: CurrencyUnit }>;
      }
    >();

    for (const item of rawListings) {
      if (!item || typeof item.name !== 'string') continue;
      const cleanName = item.name.trim().slice(0, 120);
      const price = Number(item.price);
      if (!cleanName || !Number.isFinite(price) || price <= 0) continue;

      const normalized = normalizeItemName(cleanName);
      const unit = normalizeUnit(item.unit);
      const category = item.category
        ? normalizeCategory(item.category)
        : inferCategoryFromName(cleanName);

      let group = groups.get(normalized);
      if (!group) {
        group = {
          displayName: cleanName,
          category,
          unitCounts: { exalted: 0, divine: 0, chaos: 0 },
          entries: [],
        };
        groups.set(normalized, group);
      }
      group.unitCounts[unit] += 1;
      group.entries.push({ price, unit });
    }

    const summaries: HelperIngestItemSummary[] = [];
    let totalDroppedLow = 0;
    let totalDroppedHigh = 0;
    let totalListingsProcessed = 0;

    for (const [normalized, group] of groups.entries()) {
      // Pick dominant quote unit for this item batch
      const dominantUnit = (['exalted', 'divine', 'chaos'] as CurrencyUnit[]).reduce((best, u) =>
        group.unitCounts[u] > group.unitCounts[best] ? u : best
      );

      // Convert all quotes in the group into the dominant unit before trimming
      const normalizedPrices = group.entries.map((entry) =>
        convertPrice(entry.price, entry.unit, dominantUnit, rates)
      );

      const trimmed = computeTrimmedMedian(normalizedPrices);
      if (!trimmed) continue;

      db.upsertMarketItem({
        name: group.displayName,
        category: group.category,
        league,
        avg_price: trimmed.median,
        unit: dominantUnit,
        sample_count: trimmed.rawCount,
        record_snapshot: true,
      });

      totalDroppedLow += trimmed.droppedLow;
      totalDroppedHigh += trimmed.droppedHigh;
      totalListingsProcessed += trimmed.rawCount;

      summaries.push({
        name: group.displayName,
        normalized_name: normalized,
        avg_price: trimmed.median,
        unit: dominantUnit,
        raw_count: trimmed.rawCount,
        trimmed_count: trimmed.trimmedCount,
        dropped_low: trimmed.droppedLow,
        dropped_high: trimmed.droppedHigh,
      });
    }

    res.json({
      ok: true,
      league,
      items_updated: summaries.length,
      total_listings: totalListingsProcessed,
      total_dropped_low: totalDroppedLow,
      total_dropped_high: totalDroppedHigh,
      results: summaries,
    });
  });

  // 3. Create / Read Alerts from Helper
  app.get('/api/helper/alerts', (req: Request, res: Response) => {
    const league = sanitizeLeague(req.query.league);
    res.json({ ok: true, league, alerts: db.getAlerts(league) });
  });

  app.post('/api/helper/alerts', requireWriteToken, handleCreateAlert);

  // =========================================================================
  // Frontend Serving (Vite Dev Middleware or Production Static dist/)
  // =========================================================================
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PoE2 Market Atlas server running on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start PoE2 Market Atlas server:', err);
  process.exit(1);
});
