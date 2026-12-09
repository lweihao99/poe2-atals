import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { AtlasDatabase } from './src/server/db.ts';
import { fetchLivePoe2Leagues, syncLiveMarketDualSource } from './src/server/externalSync.ts';
import { seedPoE2MockData } from './src/server/mockSeed.ts';
import { buildUserscript } from './src/server/userscript.ts';
import {
  dispatchWebhookNotification,
  notifyTriggeredAlerts,
  validateWebhookUrl,
} from './src/server/webhooks.ts';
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
  BossDifficultyTier,
  BossRunDropEntry,
  CurrencyUnit,
  HelperIngestItemSummary,
  IngestListingInput,
  ItemCategory,
  MappingStrategyKey,
  SavedConfigRecord,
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
    lower.includes('fate') ||
    lower.includes('barya')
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

// =========================================================================
// Background Auto-Sync Scheduler + Webhook Alert Dispatch (with cooldown)
// =========================================================================
let autoSyncTimer: ReturnType<typeof setInterval> | null = null;
let autoSyncRunning = false;
let lastAutoSyncAt: string | null = null;
let lastAutoSyncError: string | null = null;
const alertWebhookCooldown = new Map<number, number>();

async function maybeDispatchAlertWebhooks(league: string): Promise<void> {
  const settings = db.getAutomationSettings();
  if (!settings.webhookEnabled || !settings.webhookUrl) return;

  const triggered = db.getAlerts(league).filter((a) => a.triggered);
  if (triggered.length === 0) return;

  const now = Date.now();
  const COOLDOWN_MS = 30 * 60 * 1000; // 30 min cooldown per alert ID
  const fresh = triggered.filter((a) => {
    const last = alertWebhookCooldown.get(a.id) ?? 0;
    return now - last >= COOLDOWN_MS;
  });

  if (fresh.length === 0) return;
  const res = await notifyTriggeredAlerts(settings.webhookUrl, league, fresh);
  if (res.ok) {
    for (const a of fresh) {
      alertWebhookCooldown.set(a.id, now);
    }
  }
}

async function runScheduledSync(): Promise<void> {
  if (autoSyncRunning) return;
  const settings = db.getAutomationSettings();
  if (!settings.autoSyncEnabled) return;

  autoSyncRunning = true;
  try {
    const result = await syncLiveMarketDualSource(db, settings.autoSyncLeague);
    lastAutoSyncAt = result.syncedAt;
    lastAutoSyncError = null;
    await maybeDispatchAlertWebhooks(result.league);
  } catch (err) {
    lastAutoSyncError = err instanceof Error ? err.message : '定时同步失败';
  } finally {
    autoSyncRunning = false;
  }
}

function reconfigureAutoSyncScheduler(): void {
  if (autoSyncTimer) {
    clearInterval(autoSyncTimer);
    autoSyncTimer = null;
  }
  const settings = db.getAutomationSettings();
  if (!settings.autoSyncEnabled) return;

  const intervalMs = Math.max(10, settings.autoSyncIntervalMinutes) * 60 * 1000;
  autoSyncTimer = setInterval(() => {
    void runScheduledSync();
  }, intervalMs);
}

async function createServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));

  reconfigureAutoSyncScheduler();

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

  // Runtime config (never exposes secrets) — prefers newest active challenge league
  app.get('/api/config', async (_req: Request, res: Response) => {
    const settings = db.getAutomationSettings();
    let activeChallengeLeagues: string[] = [];
    try {
      const liveLeagues = await fetchLivePoe2Leagues();
      activeChallengeLeagues = liveLeagues
        .filter((l) => l.isCurrent && !l.hardcore)
        .map((l) => l.name);
    } catch {
      // Non-fatal
    }
    const mergedLeagues = Array.from(new Set([...activeChallengeLeagues, ...db.getLeagues()]));
    res.json({
      tokenRequired: Boolean(getConfiguredToken()),
      leagues: mergedLeagues,
      preferredLeague: db.getPreferredLeague(activeChallengeLeagues),
      autoSync: {
        enabled: settings.autoSyncEnabled,
        intervalMinutes: settings.autoSyncIntervalMinutes,
        league: settings.autoSyncLeague,
        running: autoSyncRunning,
        lastRunAt: lastAutoSyncAt,
        lastError: lastAutoSyncError,
      },
    });
  });

  // External live leagues discovery (PoE2 Scout + poe.ninja merged)
  app.get('/api/external/leagues', async (_req: Request, res: Response) => {
    try {
      const externalLeagues = await fetchLivePoe2Leagues();
      res.json({ ok: true, source: 'dual_api', leagues: externalLeagues });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '获取外部联赛列表失败',
      });
    }
  });

  // Main Market Query API (items + real exchange pairs + provenance)
  app.get('/api/market', (req: Request, res: Response) => {
    const league = sanitizeLeague(req.query.league);
    const items = db.getMarketItems(league);
    const pairs = db.getMarketPairs(league);
    const rates = db.getCurrencyRates(league);
    const stats = db.getStats(league);
    const syncMeta = db.getSyncMetadata(league);
    res.json({
      league,
      leagues: db.getLeagues(),
      rates,
      stats,
      syncMeta,
      items,
      pairs,
    });
  });

  // Manual Price Override (for Boss Uniques / Bases / High-roll calibrations)
  app.put('/api/market/override', requireWriteToken, (req: Request, res: Response) => {
    const league = sanitizeLeague(req.body?.league);
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
    const price = Number(req.body?.price);
    const unit = normalizeUnit(req.body?.unit);
    const category = req.body?.category
      ? normalizeCategory(req.body.category)
      : inferCategoryFromName(name);

    if (!name) {
      res.status(400).json({ error: '请输入有效的物品名称' });
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      res.status(400).json({ error: '价格必须是大于 0 的数字' });
      return;
    }

    const updated = db.upsertMarketItem({
      name,
      category,
      league,
      avg_price: Number(price.toFixed(4)),
      unit,
      sample_count: Math.max(1, Number(req.body?.sample_count) || 1),
      price_source: 'manual_override',
      confidence: 'high',
      record_snapshot: true,
    });

    res.json({ ok: true, item: updated });
  });

  // Live External Market Sync (Dual-Source PoE2 Scout + poe.ninja -> SQLite)
  app.post('/api/market/sync-live', requireWriteToken, async (req: Request, res: Response) => {
    const requestedLeague = sanitizeLeague(req.body?.league ?? DEFAULT_LEAGUES[0]);
    try {
      const result = await syncLiveMarketDualSource(db, requestedLeague);
      lastAutoSyncAt = result.syncedAt;
      lastAutoSyncError = null;
      await maybeDispatchAlertWebhooks(result.league);
      res.json({
        ok: true,
        ...result,
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? `外部行情同步失败：${err.message}`
            : '外部行情同步失败，请稍后重试',
      });
    }
  });

  // Item Snapshot History API
  app.get('/api/market/history', (req: Request, res: Response) => {
    const league = sanitizeLeague(req.query.league);
    const item = typeof req.query.item === 'string' ? req.query.item.trim() : '';
    if (!item) {
      res.status(400).json({ error: '缺少 item 参数' });
      return;
    }
    const limit = Number(req.query.limit) || 64;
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

  // =========================================================================
  // Boss Runs Tracker API (Actual Boss Loot vs Theoretical EV)
  // =========================================================================
  app.get('/api/boss-runs', (req: Request, res: Response) => {
    const league = sanitizeLeague(req.query.league);
    const bossId =
      typeof req.query.boss_id === 'string' && req.query.boss_id.trim()
        ? req.query.boss_id.trim().slice(0, 64)
        : undefined;
    const runs = db.getBossRuns(league, bossId);
    res.json({ league, runs });
  });

  app.post('/api/boss-runs', requireWriteToken, (req: Request, res: Response) => {
    const league = sanitizeLeague(req.body?.league);
    const bossId = typeof req.body?.boss_id === 'string' ? req.body.boss_id.trim() : '';
    const diffRaw = Number(req.body?.difficulty);
    const difficulty = (Number.isInteger(diffRaw) && diffRaw >= 0 && diffRaw <= 4
      ? diffRaw
      : 4) as BossDifficultyTier;
    const ticketCostEx = Number(req.body?.ticket_cost_ex);
    const grossReturnEx = Number(req.body?.gross_return_ex);
    const durationMinutes = Number(req.body?.duration_minutes);
    const drops = Array.isArray(req.body?.drops) ? (req.body.drops as BossRunDropEntry[]) : [];
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

    if (!bossId || bossId.length > 64) {
      res.status(400).json({ error: '无效的 Boss 标识' });
      return;
    }
    if (!Number.isFinite(ticketCostEx) || ticketCostEx < 0 || !Number.isFinite(grossReturnEx) || grossReturnEx < 0) {
      res.status(400).json({ error: '门票成本与产出金额必须为非负数' });
      return;
    }
    if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) {
      res.status(400).json({ error: '单把耗时必须大于 0' });
      return;
    }

    const run = db.createBossRun({
      league,
      boss_id: bossId,
      difficulty,
      ticket_cost_ex: ticketCostEx,
      gross_return_ex: grossReturnEx,
      duration_minutes: durationMinutes,
      drops,
      notes,
    });
    res.status(201).json({ ok: true, run });
  });

  app.delete('/api/boss-runs/:id', requireWriteToken, (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: '无效的 Boss 记录 ID' });
      return;
    }
    const ok = db.deleteBossRun(id);
    if (!ok) {
      res.status(404).json({ error: 'Boss 记录不存在' });
      return;
    }
    res.json({ ok: true });
  });

  // =========================================================================
  // Automation & Webhook Settings API
  // =========================================================================
  app.get('/api/settings', (_req: Request, res: Response) => {
    const settings = db.getAutomationSettings();
    // Mask webhook query/token suffix if tokenRequired is active? Return cleanly for authorized UI.
    res.json({
      settings,
      autoSyncStatus: {
        running: autoSyncRunning,
        lastRunAt: lastAutoSyncAt,
        lastError: lastAutoSyncError,
      },
    });
  });

  app.put('/api/settings', requireWriteToken, (req: Request, res: Response) => {
    const body = req.body ?? {};
    if (body.webhookEnabled && typeof body.webhookUrl === 'string' && body.webhookUrl.trim()) {
      const check = validateWebhookUrl(body.webhookUrl);
      if (!check.valid) {
        res.status(400).json({ error: check.reason });
        return;
      }
    }
    const saved = db.saveAutomationSettings({
      autoSyncEnabled: body.autoSyncEnabled,
      autoSyncIntervalMinutes: body.autoSyncIntervalMinutes,
      autoSyncLeague: body.autoSyncLeague,
      browserNotifyEnabled: body.browserNotifyEnabled,
      soundAlertEnabled: body.soundAlertEnabled,
      webhookEnabled: body.webhookEnabled,
      webhookUrl: body.webhookUrl,
    });
    reconfigureAutoSyncScheduler();
    res.json({ ok: true, settings: saved });
  });

  app.post('/api/settings/test-webhook', requireWriteToken, async (req: Request, res: Response) => {
    const url =
      typeof req.body?.webhookUrl === 'string' && req.body.webhookUrl.trim()
        ? req.body.webhookUrl.trim()
        : db.getAutomationSettings().webhookUrl;

    const check = validateWebhookUrl(url);
    if (!check.valid) {
      res.status(400).json({ error: check.reason });
      return;
    }

    const result = await dispatchWebhookNotification(
      url,
      'PoE2 Market Atlas 测试推送',
      ['Webhook 连接验证成功，价格预警触发后将自动向此频道推送提醒。']
    );
    if (!result.ok) {
      res.status(502).json({ error: result.error ?? 'Webhook 推送失败' });
      return;
    }
    res.json({ ok: true });
  });

  // =========================================================================
  // Saved Configs API (Crafting Recipes, Bossing Configs, Stash Bulk Lists)
  // =========================================================================
  app.get('/api/configs', (req: Request, res: Response) => {
    const kindRaw = String(req.query.kind ?? '');
    if (
      kindRaw !== 'crafting_preset' &&
      kindRaw !== 'bossing_config' &&
      kindRaw !== 'stash_list'
    ) {
      res.status(400).json({ error: '无效的配置类型 kind' });
      return;
    }
    const league =
      typeof req.query.league === 'string' ? req.query.league.trim() : undefined;
    const configs = db.getSavedConfigs(kindRaw as SavedConfigRecord['kind'], league);
    res.json({ configs });
  });

  app.post('/api/configs', requireWriteToken, (req: Request, res: Response) => {
    const kindRaw = String(req.body?.kind ?? '');
    if (
      kindRaw !== 'crafting_preset' &&
      kindRaw !== 'bossing_config' &&
      kindRaw !== 'stash_list'
    ) {
      res.status(400).json({ error: '无效的配置类型 kind' });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 100) {
      res.status(400).json({ error: '请输入有效的方案名称 (1-100 字符)' });
      return;
    }
    const league = typeof req.body?.league === 'string' ? req.body.league.trim() : '';
    const saved = db.upsertSavedConfig({
      kind: kindRaw as SavedConfigRecord['kind'],
      name,
      league,
      payload: req.body?.payload ?? {},
    });
    res.status(201).json({ ok: true, config: saved });
  });

  app.delete('/api/configs/:id', requireWriteToken, (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: '无效的配置 ID' });
      return;
    }
    const ok = db.deleteSavedConfig(id);
    if (!ok) {
      res.status(404).json({ error: '方案不存在' });
      return;
    }
    res.json({ ok: true });
  });

  // =========================================================================
  // Mapping Sessions Tracker API
  // =========================================================================
  app.get('/api/mapping-sessions', (req: Request, res: Response) => {
    const league = sanitizeLeague(req.query.league);
    const sessions = db.getMappingSessions(league);
    res.json({ league, sessions });
  });

  app.post('/api/mapping-sessions', requireWriteToken, (req: Request, res: Response) => {
    const league = sanitizeLeague(req.body?.league);
    const validStrategies: MappingStrategyKey[] = [
      'breach',
      'ritual',
      'delirium',
      'expedition',
      'boss_rush',
      'hybrid',
    ];
    const stratRaw = String(req.body?.strategy ?? 'breach') as MappingStrategyKey;
    const strategy = validStrategies.includes(stratRaw) ? stratRaw : 'breach';
    const mapsRun = Number(req.body?.maps_run);
    const durationMinutes = Number(req.body?.duration_minutes);
    const investmentEx = Number(req.body?.investment_ex);
    const grossReturnEx = Number(req.body?.gross_return_ex);
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

    if (!Number.isFinite(mapsRun) || mapsRun <= 0) {
      res.status(400).json({ error: '地图数量必须大于 0' });
      return;
    }
    if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) {
      res.status(400).json({ error: '刷图耗时必须大于 0' });
      return;
    }
    if (!Number.isFinite(investmentEx) || investmentEx < 0 || !Number.isFinite(grossReturnEx) || grossReturnEx < 0) {
      res.status(400).json({ error: '投入与产出金额不能为负数' });
      return;
    }

    const session = db.createMappingSession({
      league,
      strategy,
      maps_run: mapsRun,
      duration_minutes: durationMinutes,
      investment_ex: Number(investmentEx.toFixed(2)),
      gross_return_ex: Number(grossReturnEx.toFixed(2)),
      notes,
    });
    res.status(201).json({ ok: true, session });
  });

  app.delete('/api/mapping-sessions/:id', requireWriteToken, (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: '无效的记录 ID' });
      return;
    }
    const ok = db.deleteMappingSession(id);
    if (!ok) {
      res.status(404).json({ error: '记录不存在' });
      return;
    }
    res.json({ ok: true });
  });

  // =========================================================================
  // Alerts CRUD (Main site)
  // =========================================================================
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

  // Trimmed median ingestion (drops lowest 20% + highest 10%) + optional Bid/Ask capture
  app.post('/api/helper/ingest', requireWriteToken, async (req: Request, res: Response) => {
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

    const groups = new Map<
      string,
      {
        displayName: string;
        category: ItemCategory;
        unitCounts: Record<CurrencyUnit, number>;
        entries: Array<{ price: number; unit: CurrencyUnit; side?: 'bid' | 'ask' }>;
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
      const side = item.side === 'bid' || item.side === 'ask' ? item.side : undefined;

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
      group.entries.push({ price, unit, side });
    }

    const summaries: HelperIngestItemSummary[] = [];
    let totalDroppedLow = 0;
    let totalDroppedHigh = 0;
    let totalListingsProcessed = 0;

    for (const [normalized, group] of groups.entries()) {
      const dominantUnit = (['exalted', 'divine', 'chaos'] as CurrencyUnit[]).reduce((best, u) =>
        group.unitCounts[u] > group.unitCounts[best] ? u : best
      );

      const converted = group.entries.map((entry) => ({
        price: convertPrice(entry.price, entry.unit, dominantUnit, rates),
        side: entry.side,
      }));

      const trimmed = computeTrimmedMedian(converted.map((c) => c.price));
      if (!trimmed) continue;

      const bidList = converted.filter((c) => c.side === 'bid').map((c) => c.price);
      const askList = converted.filter((c) => c.side === 'ask').map((c) => c.price);
      const bidMedian = bidList.length > 0 ? computeTrimmedMedian(bidList)?.median ?? null : null;
      const askMedian = askList.length > 0 ? computeTrimmedMedian(askList)?.median ?? null : null;

      db.upsertMarketItem({
        name: group.displayName,
        category: group.category,
        league,
        avg_price: trimmed.median,
        unit: dominantUnit,
        sample_count: trimmed.rawCount,
        bid_price: bidMedian,
        ask_price: askMedian,
        price_source: 'trade2_live',
        confidence: trimmed.rawCount >= 10 ? 'high' : trimmed.rawCount >= 4 ? 'medium' : 'low',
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
        bid_price: bidMedian,
        ask_price: askMedian,
      });
    }

    if (summaries.length > 0) {
      db.recordSyncMetadata(league, 'helper_ingest', summaries.length);
      await maybeDispatchAlertWebhooks(league);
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
