import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ExternalLink,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  createBossRun,
  deleteBossRun,
  fetchBossRuns,
  fetchSavedConfigs,
  overrideItemPrice,
  saveConfig,
} from '../lib/api';
import { evaluateBossingRoster, PINNACLE_BOSSES } from '../lib/engines';
import type { BossEncounterConfig, BossValuationMode } from '../lib/engines';
import { buildTrade2SearchUrl } from '../lib/poe2Tools';
import {
  convertPrice,
  formatCurrency,
  formatPriceSource,
  PRICE_CONFIDENCE_LABELS,
  UNIT_LABELS,
} from '../shared/types';
import type {
  BossDifficultyTier,
  BossRunDropEntry,
  BossRunRecord,
  CurrencyRates,
  CurrencyUnit,
  MarketItem,
} from '../shared/types';
import { UnidGamblePanel } from './UnidGamblePanel';

interface SavedBossPayload {
  extraCostMultiplier: number;
  difficulty: BossDifficultyTier;
  simRuns: number;
  bosses: BossEncounterConfig[];
}

type BossDetailView = 'drops' | 'simulation' | 'gamble' | 'runs';

interface BossingROITrackerProps {
  league: string;
  items: MarketItem[];
  rates: CurrencyRates;
  baseCurrency: CurrencyUnit;
  token: string;
  onLoadMock: () => void;
  onMarketUpdated: () => Promise<void>;
  loading: boolean;
}

const DEFAULT_TIER_LABELS: Record<BossDifficultyTier, string> = {
  0: 'T0 基础',
  1: 'T1 进阶',
  2: 'T2 高阶',
  3: 'T3 巅峰',
  4: 'T4 终极',
};

function mergeSavedBosses(saved: BossEncounterConfig[] | undefined): BossEncounterConfig[] {
  if (!Array.isArray(saved) || saved.length === 0) return PINNACLE_BOSSES;
  // Preserve new default bosses (e.g. Zarokh) and new fields (poolType, minDifficulty) cleanly
  return PINNACLE_BOSSES.map((def) => {
    const match = saved.find((s) => s.id === def.id);
    if (!match) return def;
    return {
      ...def,
      avgMinutesPerRun: Number.isFinite(match.avgMinutesPerRun) && match.avgMinutesPerRun > 0
        ? match.avgMinutesPerRun
        : def.avgMinutesPerRun,
      baseCurrencyDropEx: Number.isFinite(match.baseCurrencyDropEx)
        ? match.baseCurrencyDropEx
        : def.baseCurrencyDropEx,
      drops: def.drops.map((d) => {
        const sd = match.drops?.find((x) => x.itemName === d.itemName);
        if (!sd) return d;
        return {
          ...d,
          dropRatePct: Number.isFinite(sd.dropRatePct) ? sd.dropRatePct : d.dropRatePct,
          rollMultiplier: Number.isFinite(sd.rollMultiplier) ? sd.rollMultiplier : d.rollMultiplier,
        };
      }),
    };
  });
}

export function BossingROITracker({
  league,
  items,
  rates,
  baseCurrency,
  token,
  onLoadMock,
  onMarketUpdated,
  loading,
}: BossingROITrackerProps) {
  const [bosses, setBosses] = useState<BossEncounterConfig[]>(() => PINNACLE_BOSSES);
  const [selectedBossId, setSelectedBossId] = useState<string>(PINNACLE_BOSSES[0].id);
  const [difficulty, setDifficulty] = useState<BossDifficultyTier>(4);
  const [simRuns, setSimRuns] = useState<number>(50);
  const [extraCostMultiplier, setExtraCostMultiplier] = useState<number>(1.0);
  const [valuationMode, setValuationMode] = useState<BossValuationMode>('expected_unid');
  const [detailView, setDetailView] = useState<BossDetailView>('drops');
  const [gamblePresetId, setGamblePresetId] = useState<string | undefined>(undefined);

  const [savingConfig, setSavingConfig] = useState(false);
  const [configMsg, setConfigMsg] = useState<string | null>(null);

  // Inline price override state
  const [editingPriceItem, setEditingPriceItem] = useState<string | null>(null);
  const [editingPriceVal, setEditingPriceVal] = useState<string>('');
  const [savingPrice, setSavingPrice] = useState(false);

  // Boss run logger state (persisted in SQLite boss_runs)
  const [bossRuns, setBossRuns] = useState<BossRunRecord[]>([]);
  const [runDropsSelected, setRunDropsSelected] = useState<Record<string, number>>({});
  const [runExtraReturn, setRunExtraReturn] = useState<string>('');
  const [runTicketInput, setRunTicketInput] = useState<string>('');
  const [runDurationInput, setRunDurationInput] = useState<string>('');
  const [runNotes, setRunNotes] = useState<string>('');
  const [submittingRun, setSubmittingRun] = useState(false);

  // Load persisted Bossing config for this league
  useEffect(() => {
    fetchSavedConfigs<SavedBossPayload>('bossing_config', league)
      .then((list) => {
        const stored = list[0]?.payload;
        if (stored && Array.isArray(stored.bosses)) {
          setBosses(mergeSavedBosses(stored.bosses));
          setExtraCostMultiplier(stored.extraCostMultiplier || 1.0);
          if (stored.difficulty !== undefined) setDifficulty(stored.difficulty);
          if (stored.simRuns) setSimRuns(stored.simRuns);
        } else {
          setBosses(PINNACLE_BOSSES);
          setExtraCostMultiplier(1.0);
        }
      })
      .catch(() => {
        setBosses(PINNACLE_BOSSES);
      });
  }, [league]);

  // Load Boss actual run history for this league
  const loadBossRuns = async () => {
    try {
      const list = await fetchBossRuns(league);
      setBossRuns(list);
    } catch {
      // Non-fatal
    }
  };

  useEffect(() => {
    void loadBossRuns();
  }, [league]);

  const evaluated = useMemo(
    () =>
      evaluateBossingRoster({
        bosses,
        items,
        rates,
        baseCurrency,
        extraCostMultiplier,
        difficulty,
        simRuns,
        valuationMode,
      }),
    [bosses, items, rates, baseCurrency, extraCostMultiplier, difficulty, simRuns, valuationMode]
  );

  const selected = evaluated.find((e) => e.config.id === selectedBossId) ?? evaluated[0];
  const negativeCount = evaluated.filter((e) => e.isNegativeEv).length;
  const bestHourly = [...evaluated].sort((a, b) => b.hourlyProfit - a.hourlyProfit)[0];

  // Reset run logger quick inputs when switching boss or tier
  useEffect(() => {
    if (!selected) return;
    setRunDropsSelected({});
    setRunExtraReturn('');
    setRunTicketInput(selected.ticketCost.toFixed(baseCurrency === 'divine' ? 2 : 1));
    setRunDurationInput(selected.effectiveMinutesPerRun.toFixed(1));
  }, [selected?.config.id, difficulty, baseCurrency]);

  const comparisonChartData = evaluated.map((ev) => ({
    name: ev.config.name.replace(/ \d+ 层/, ''),
    门票成本: Number(ev.ticketCost.toFixed(1)),
    期望毛产: Number(ev.expectedGross.toFixed(1)),
    时薪净利: Number(ev.hourlyProfit.toFixed(1)),
  }));

  const handleUpdateDrop = (
    bossId: string,
    dropName: string,
    patch: { dropRatePct?: number; rollMultiplier?: number }
  ) => {
    setBosses((prev) =>
      prev.map((b) =>
        b.id !== bossId
          ? b
          : {
              ...b,
              drops: b.drops.map((d) => (d.itemName === dropName ? { ...d, ...patch } : d)),
            }
      )
    );
  };

  const handleUpdateRunTime = (bossId: string, minutes: number) => {
    setBosses((prev) =>
      prev.map((b) =>
        b.id !== bossId ? b : { ...b, avgMinutesPerRun: Math.max(0.5, minutes) }
      )
    );
  };

  const handleSaveBossConfig = async () => {
    setSavingConfig(true);
    setConfigMsg(null);
    try {
      await saveConfig<SavedBossPayload>(
        {
          kind: 'bossing_config',
          name: 'default',
          league,
          payload: { extraCostMultiplier, difficulty, simRuns, bosses },
        },
        token
      );
      setConfigMsg('当前 Boss 难度、耗时与权重配置已持久化至 SQLite');
    } catch (err) {
      setConfigMsg(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveInlinePrice = async (itemName: string, category: 'unique' | 'fragment' = 'unique') => {
    const val = Number(editingPriceVal);
    if (!Number.isFinite(val) || val <= 0) return;
    setSavingPrice(true);
    try {
      await overrideItemPrice(
        {
          league,
          name: itemName,
          price: val,
          unit: baseCurrency,
          category,
        },
        token
      );
      setEditingPriceItem(null);
      setEditingPriceVal('');
      await onMarketUpdated();
      setConfigMsg(`已校准 ${itemName} 价格为 ${val} ${UNIT_LABELS[baseCurrency].short}`);
    } catch (err) {
      setConfigMsg(err instanceof Error ? err.message : '价格更新失败');
    } finally {
      setSavingPrice(false);
    }
  };

  // Actual Boss runs statistics for selected Boss
  const selectedBossRuns = useMemo(
    () => bossRuns.filter((r) => r.boss_id === selected?.config.id),
    [bossRuns, selected?.config.id]
  );

  const actualStats = useMemo(() => {
    if (!selected || selectedBossRuns.length === 0) return null;
    const totalRuns = selectedBossRuns.length;
    const totalTicketBase = selectedBossRuns.reduce(
      (s, r) => s + convertPrice(r.ticket_cost_ex, 'exalted', baseCurrency, rates),
      0
    );
    const totalGrossBase = selectedBossRuns.reduce(
      (s, r) => s + convertPrice(r.gross_return_ex, 'exalted', baseCurrency, rates),
      0
    );
    const totalMinutes = selectedBossRuns.reduce((s, r) => s + r.duration_minutes, 0);
    const totalNetBase = totalGrossBase - totalTicketBase;
    const avgNetPerRun = totalNetBase / totalRuns;
    const actualHourly = totalMinutes > 0 ? (totalNetBase / totalMinutes) * 60 : 0;
    const theoreticalCumulativeNet = selected.expectedNet * totalRuns;
    const luckDelta = totalNetBase - theoreticalCumulativeNet;
    return {
      totalRuns,
      totalNetBase,
      avgNetPerRun,
      actualHourly,
      theoreticalCumulativeNet,
      luckDelta,
    };
  }, [selected, selectedBossRuns, baseCurrency, rates]);

  const handleLogBossRun = async () => {
    if (!selected) return;
    setSubmittingRun(true);
    setConfigMsg(null);
    try {
      const drops: BossRunDropEntry[] = [];
      let dropsTotalBase = 0;
      for (const [itemName, qty] of Object.entries(runDropsSelected)) {
        if (qty <= 0) continue;
        const dropMeta = selected.dropBreakdown.find((d) => d.itemName === itemName);
        const unitBase = dropMeta ? dropMeta.effectivePrice : 0;
        const totalEx = convertPrice(unitBase * qty, baseCurrency, 'exalted', rates);
        dropsTotalBase += unitBase * qty;
        drops.push({ itemName, qty, valueEx: Number(totalEx.toFixed(2)) });
      }
      const extraBase = Math.max(0, Number(runExtraReturn) || 0);
      const grossBase = dropsTotalBase + (extraBase > 0 ? extraBase : selected.baseDropValue);
      const ticketBase = Math.max(0, Number(runTicketInput) || selected.ticketCost);
      const duration = Math.max(0.5, Number(runDurationInput) || selected.effectiveMinutesPerRun);

      await createBossRun(
        {
          league,
          boss_id: selected.config.id,
          difficulty,
          ticket_cost_ex: convertPrice(ticketBase, baseCurrency, 'exalted', rates),
          gross_return_ex: convertPrice(grossBase, baseCurrency, 'exalted', rates),
          duration_minutes: duration,
          drops,
          notes: runNotes,
        },
        token
      );
      setRunDropsSelected({});
      setRunExtraReturn('');
      setRunNotes('');
      await loadBossRuns();
      setConfigMsg(`已记录 1 次 ${selected.config.name} (T${difficulty}) 实战出货`);
    } catch (err) {
      setConfigMsg(err instanceof Error ? err.message : '记录实战出货失败');
    } finally {
      setSubmittingRun(false);
    }
  };

  const handleDeleteBossRun = async (id: number) => {
    try {
      await deleteBossRun(id, token);
      await loadBossRuns();
    } catch (err) {
      setConfigMsg(err instanceof Error ? err.message : '删除记录失败');
    }
  };

  if (items.length === 0) {
    return (
      <div className="rounded-lg border border-[#252A36] bg-[#13161C] p-12 text-center">
        <h2 className="text-lg font-semibold text-[#E6EAF2]">暂无 Boss 门票与暗金市价数据</h2>
        <p className="text-sm text-[#8F9AB0] mt-2 max-w-lg mx-auto">
          点击顶部「同步实时行情」可一次性从 PoE2 Scout 与 poe.ninja 拉取最新赛季的 7 大暗金分类与门票市价，或先载入仿真数据体验。
        </p>
        <button
          type="button"
          onClick={onLoadMock}
          disabled={loading}
          className="mt-6 px-5 py-2.5 text-xs font-semibold rounded-md bg-[#C89B53] text-[#0C0E12] hover:bg-[#D9AF6B] transition-colors"
        >
          载入仿真行情测试
        </button>
      </div>
    );
  }

  const tierLabels = selected.config.tierLabels ?? DEFAULT_TIER_LABELS;

  return (
    <div className="space-y-6">
      {/* Header + Global Controls */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#E6EAF2]">
            巅峰 Boss 收益与干涸期风险工作台
          </h1>
          <p className="text-xs text-[#8F9AB0] mt-1">
            7 大终局首领 · T0–T4 难度分层互斥掉落池 · 百把蒙特卡洛分位与实战复盘
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Valuation Mode Toggle: UnID/Expected Roll vs Pure API Floor */}
          <div className="flex items-center gap-1 p-0.5 bg-[#13161C] border border-[#252A36] rounded-md">
            {(
              [
                { id: 'expected_unid', label: '未鉴定/期望估价' },
                { id: 'api_floor', label: '纯 API 底价' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setValuationMode(m.id)}
                className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                  valuationMode === m.id
                    ? 'bg-[#252B3B] text-[#E4C07A] font-semibold'
                    : 'text-[#8F9AB0] hover:text-[#E6EAF2]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Difficulty Tier Selector */}
          <div className="flex items-center gap-1 p-0.5 bg-[#13161C] border border-[#252A36] rounded-md">
            {([0, 1, 2, 3, 4] as BossDifficultyTier[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setDifficulty(t)}
                className={`px-2.5 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                  difficulty === t
                    ? 'bg-[#252B3B] text-[#E4C07A] font-semibold'
                    : 'text-[#8F9AB0] hover:text-[#E6EAF2]'
                }`}
              >
                T{t}
              </button>
            ))}
          </div>

          {/* Ticket Surge Multiplier */}
          <div className="flex items-center gap-2 text-xs text-[#8F9AB0]">
            <span>门票溢价</span>
            <input
              type="range"
              min="1"
              max="1.6"
              step="0.05"
              value={extraCostMultiplier}
              onChange={(e) => setExtraCostMultiplier(Number(e.target.value))}
              className="w-20 accent-[#C89B53]"
            />
            <span className="font-mono tabular-nums text-[#E4C07A] w-9">
              {extraCostMultiplier.toFixed(2)}x
            </span>
          </div>

          <button
            type="button"
            onClick={handleSaveBossConfig}
            disabled={savingConfig}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-[#C89B53] text-[#0C0E12] hover:bg-[#D9AF6B] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            {savingConfig ? '保存中...' : '保存配置'}
          </button>

          <button
            type="button"
            onClick={() => {
              setBosses(PINNACLE_BOSSES);
              setExtraCostMultiplier(1.0);
              setDifficulty(4);
              setSimRuns(50);
              setConfigMsg('已恢复默认 Boss 掉落模型');
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-[#252A36] bg-[#13161C] text-[#9AA5B8] hover:text-[#E6EAF2] whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            重置
          </button>
        </div>
      </div>

      {configMsg && (
        <div className="px-4 py-2 rounded-md border border-[#252A36] bg-[#161A22] text-xs text-[#E4C07A]">
          {configMsg}
        </div>
      )}

      {/* Negative EV Warning Banner */}
      {negativeCount > 0 && (
        <div className="px-4 py-3 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 flex flex-wrap items-center justify-between gap-2 text-xs text-[#FCA5A5]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#F87171] shrink-0" />
            <span>
              当前 T{difficulty} 难度下共有 <strong className="font-mono">{negativeCount}</strong> 个巅峰 Boss 期望收益转负（门票成本高于掉落期望）。建议改刷{' '}
              <strong className="text-[#E6EAF2]">{bestHourly?.config.name}</strong> 或调整难度档位。
            </span>
          </div>
          <span className="font-mono tabular-nums text-[#E4C07A]">
            当前最高时薪: {bestHourly ? formatCurrency(bestHourly.hourlyProfit, baseCurrency) : '—'}/h
          </span>
        </div>
      )}

      {/* 7-Boss Horizontal Selector Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        {evaluated.map((ev) => {
          const active = ev.config.id === selected.config.id;
          return (
            <button
              key={ev.config.id}
              type="button"
              onClick={() => setSelectedBossId(ev.config.id)}
              className={`text-left rounded-lg border p-3 transition-colors ${
                active
                  ? 'border-[#C89B53] bg-[#181C26]'
                  : ev.isNegativeEv
                    ? 'border-[#EF4444]/30 bg-[#13161C] hover:border-[#EF4444]/60'
                    : 'border-[#252A36] bg-[#13161C] hover:border-[#3A4358]'
              }`}
            >
              <div className="text-xs font-semibold text-[#E6EAF2] truncate">{ev.config.name}</div>
              <div className="text-[11px] text-[#7D889E] mt-0.5 truncate">
                {ev.config.tierLabels ? ev.config.tierLabels[difficulty].split(' ')[0] : `T${difficulty}`} ·{' '}
                {ev.roiPct >= 0 ? `+${ev.roiPct.toFixed(0)}%` : `${ev.roiPct.toFixed(0)}%`}
              </div>
              <div
                className={`text-sm font-mono font-semibold tabular-nums mt-2 ${
                  ev.isNegativeEv ? 'text-[#F87171]' : 'text-[#4ADE80]'
                }`}
              >
                {ev.hourlyProfit >= 0 ? '+' : ''}
                {formatCurrency(ev.hourlyProfit, baseCurrency)}/h
              </div>
              <div className="text-[11px] text-[#6F7B91] font-mono tabular-nums mt-0.5 truncate">
                门票 {formatCurrency(ev.ticketCost, baseCurrency)}
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Boss Primary 4-Column KPI Strip */}
      <div className="rounded-lg border border-[#252A36] bg-[#13161C] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#1E232E]">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg font-semibold text-[#E6EAF2]">
                {selected.config.name}
              </h2>
              <span className="text-xs text-[#8F9AB0]">
                {selected.config.enName} · {selected.config.mechanicTag} ·{' '}
                <span className="text-[#E4C07A]">{tierLabels[difficulty]}</span>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs text-[#8F9AB0]">
              <span>
                门票：
                {selected.ticketBreakdown.map((t, i) => (
                  <span key={t.itemName} className="font-mono tabular-nums text-[#CBD3E1]">
                    {i > 0 ? ' + ' : ''}
                    {t.qty > 1 ? `${t.qty}× ` : ''}
                    {t.itemName} ({formatCurrency(t.total, baseCurrency)} · {formatPriceSource(t.priceSource)})
                  </span>
                ))}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <label className="text-[#8F9AB0]">基础耗时(分/把)</label>
            <input
              type="number"
              min="0.5"
              step="0.5"
              value={selected.config.avgMinutesPerRun}
              onChange={(e) =>
                handleUpdateRunTime(selected.config.id, Number(e.target.value) || 1)
              }
              className="w-16 px-2 py-1 text-right font-mono tabular-nums bg-[#0C0E12] border border-[#2A3040] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
            />
            <span className="text-[#6F7B91] font-mono tabular-nums">
              T{difficulty} 实际约 {selected.effectiveMinutesPerRun.toFixed(1)}m ({selected.runsPerHour.toFixed(1)} 把/h)
            </span>
          </div>
        </div>

        {/* 4 Key Quantitative Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="border-r-0 lg:border-r border-[#1E232E] pr-2">
            <div className="text-xs text-[#8F9AB0]">单把均值净利（含稀有大货）</div>
            <div
              className={`text-2xl font-mono font-semibold tabular-nums mt-1 ${
                selected.isNegativeEv ? 'text-[#F87171]' : 'text-[#4ADE80]'
              }`}
            >
              {selected.expectedNet >= 0 ? '+' : ''}
              {formatCurrency(selected.expectedNet, baseCurrency)}
            </div>
            <div className="text-xs text-[#7D889E] font-mono tabular-nums mt-1">
              毛产出 {formatCurrency(selected.expectedGross, baseCurrency)} · ROI{' '}
              {selected.roiPct >= 0 ? `+${selected.roiPct.toFixed(1)}%` : `${selected.roiPct.toFixed(1)}%`}
            </div>
          </div>

          <div className="border-r-0 lg:border-r border-[#1E232E] pr-2">
            <div className="text-xs text-[#8F9AB0]">无大货保底净利（抗干涸底线）</div>
            <div
              className={`text-2xl font-mono font-semibold tabular-nums mt-1 ${
                selected.floorNet >= 0 ? 'text-[#4ADE80]' : 'text-[#F59E0B]'
              }`}
            >
              {selected.floorNet >= 0 ? '+' : ''}
              {formatCurrency(selected.floorNet, baseCurrency)}
            </div>
            <div className="text-xs text-[#7D889E] font-mono tabular-nums mt-1">
              大货贡献占比 {selected.jackpotSharePct.toFixed(0)}% · 常规产出 {formatCurrency(selected.baseDropValue, baseCurrency)}
            </div>
          </div>

          <div className="border-r-0 lg:border-r border-[#1E232E] pr-2">
            <div className="text-xs text-[#8F9AB0]">干涸期风险（单把大货率 {selected.jackpotHitProbPct.toFixed(1)}%）</div>
            <div className="text-2xl font-mono font-semibold tabular-nums text-[#E4C07A] mt-1">
              {selected.runsFor90PctJackpot} 把出货
            </div>
            <div className="text-xs text-[#7D889E] font-mono tabular-nums mt-1">
              90% 置信出 1 件大货 · 刷 {simRuns} 把零大货率 {selected.dryStreakProbPct.toFixed(1)}%
            </div>
          </div>

          <div>
            <div className="text-xs text-[#8F9AB0]">理论时薪 & {simRuns} 把亏损率</div>
            <div
              className={`text-2xl font-mono font-semibold tabular-nums mt-1 ${
                selected.hourlyProfit >= 0 ? 'text-[#4ADE80]' : 'text-[#F87171]'
              }`}
            >
              {selected.hourlyProfit >= 0 ? '+' : ''}
              {formatCurrency(selected.hourlyProfit, baseCurrency)}/h
            </div>
            <div className="text-xs text-[#7D889E] font-mono tabular-nums mt-1">
              连刷 {simRuns} 把中位 {selected.simP50Net >= 0 ? '+' : ''}
              {formatCurrency(selected.simP50Net, baseCurrency)} · 亏损率 {selected.simLossProbPct}%
            </div>
          </div>
        </div>

        {/* Sub-View Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#1E232E]">
          <div className="flex items-center gap-1 p-0.5 bg-[#0C0E12] border border-[#252A36] rounded-md">
            {(
              [
                { id: 'drops', label: '掉落池与价格校准' },
                { id: 'simulation', label: `百把风险模拟 (${simRuns}把)` },
                { id: 'gamble', label: '未鉴定 vs 鉴定' },
                { id: 'runs', label: `实战记账复盘 (${selectedBossRuns.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDetailView(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  detailView === tab.id
                    ? 'bg-[#252B3B] text-[#E4C07A]'
                    : 'text-[#8F9AB0] hover:text-[#E6EAF2]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 text-xs text-[#8F9AB0]">
            <span>模拟把数</span>
            {[10, 25, 50, 100].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setSimRuns(n)}
                className={`px-2 py-1 font-mono rounded border transition-colors ${
                  simRuns === n
                    ? 'border-[#C89B53] text-[#E4C07A] bg-[#C89B53]/10'
                    : 'border-[#252A36] text-[#8F9AB0] hover:text-[#E6EAF2]'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        {/* =============================================================== */}
        {/* SUB-VIEW 1: Tiered Drop Pool + Provenance + Inline Calibration  */}
        {/* =============================================================== */}
        {detailView === 'drops' && (
          <div className="space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#1E232E] text-[11px] text-[#7D889E] font-medium">
                    <th className="py-2.5 pr-3">掉落物品</th>
                    <th className="py-2.5 px-3">池类型 / 来源可信度</th>
                    <th className="py-2.5 px-3 text-right">基础权重 / 概率</th>
                    <th className="py-2.5 px-3 text-right">T{difficulty} 有效掉率</th>
                    <th className="py-2.5 px-3 text-right">计入估价 (原始API)</th>
                    <th className="py-2.5 px-3 text-right">单把期望贡献</th>
                    <th className="py-2.5 pl-3 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A1F29] text-xs">
                  {selected.dropBreakdown.map((d) => {
                    const isEditing = editingPriceItem === d.itemName;
                    return (
                      <tr key={d.itemName} className="hover:bg-[#171B24] transition-colors">
                        <td className="py-3 pr-3">
                          <div className="font-medium text-[#E6EAF2] flex items-center gap-1.5">
                            <span>{d.itemName}</span>
                            {d.isJackpot && (
                              <span className="text-[11px] font-normal text-[#E4C07A]">· 大货</span>
                            )}
                          </div>
                          {d.zhLabel && (
                            <div className="text-[11px] text-[#7D889E] mt-0.5">{d.zhLabel}</div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-[11px] text-[#8F9AB0]">
                          <div>{d.poolType === 'exclusive' ? '互斥专属池' : '独立额外池'}</div>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <span
                              className={
                                d.fromMarket
                                  ? d.confidence === 'high'
                                    ? 'text-[#4ADE80]'
                                    : d.confidence === 'low'
                                      ? 'text-[#F59E0B]'
                                      : 'text-[#CBD3E1]'
                                  : 'text-[#F59E0B]'
                              }
                            >
                              {formatPriceSource(d.priceSource)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{PRICE_CONFIDENCE_LABELS[d.confidence]}</span>
                            {d.divergencePct !== null && d.divergencePct >= 18 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-[#F59E0B]">分歧 {d.divergencePct}%</span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.5"
                            value={d.rawWeightOrPct}
                            onChange={(e) =>
                              handleUpdateDrop(selected.config.id, d.itemName, {
                                dropRatePct: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            aria-label={`${d.itemName} 权重`}
                            className="w-16 px-2 py-1 text-right font-mono tabular-nums bg-[#0C0E12] border border-[#2A3040] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
                          />
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#CBD3E1]">
                          {d.effectiveProbPct.toFixed(2)}%
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          {isEditing ? (
                            <div className="inline-flex items-center gap-1">
                              <input
                                type="number"
                                min="0.01"
                                step="any"
                                value={editingPriceVal}
                                onChange={(e) => setEditingPriceVal(e.target.value)}
                                className="w-20 px-1.5 py-1 text-right bg-[#0C0E12] border border-[#C89B53] rounded text-[#E6EAF2]"
                              />
                              <button
                                type="button"
                                disabled={savingPrice}
                                onClick={() => handleSaveInlinePrice(d.itemName, 'unique')}
                                className="p-1 text-[#4ADE80] hover:text-[#86EFAC]"
                                title="保存价格"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div>
                              <div className="text-[#E6EAF2] font-semibold">
                                {formatCurrency(d.effectivePrice, baseCurrency)}
                              </div>
                              {d.valuationBasis !== 'live_market' && d.valuationNote ? (
                                <div
                                  className={`text-[10px] font-sans mt-0.5 ${
                                    d.valuationBasis === 'manual_calibrated'
                                      ? 'text-[#4ADE80]'
                                      : d.valuationBasis === 'unid_floor_corrected' ||
                                          d.valuationBasis === 'thin_liquidity_damped'
                                        ? 'text-[#F59E0B]'
                                        : 'text-[#8F9AB0]'
                                  }`}
                                >
                                  {d.fromMarket &&
                                  d.valuationBasis !== 'manual_calibrated' &&
                                  Math.abs(d.marketPrice - d.effectivePrice) > 0.01
                                    ? `API ${formatCurrency(d.marketPrice, baseCurrency)} · ${d.valuationNote}`
                                    : d.valuationNote}
                                </div>
                              ) : null}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-[#4ADE80]">
                          {formatCurrency(d.expectedValue, baseCurrency)}
                        </td>
                        <td className="py-3 pl-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPriceItem(d.itemName);
                                setEditingPriceVal(
                                  d.effectivePrice.toFixed(baseCurrency === 'divine' ? 2 : 1)
                                );
                              }}
                              className="text-[#8F9AB0] hover:text-[#E4C07A]"
                              title="手动校准实价（保存后以手动价为准）"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <a
                              href={buildTrade2SearchUrl(league, {
                                term: d.itemName,
                                rarity: 'unique',
                                unidentified: d.isVariableRoll ? true : undefined,
                              })}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#8F9AB0] hover:text-[#E4C07A]"
                              title={
                                d.isVariableRoll
                                  ? '在 Trade2 查未鉴定实价'
                                  : '在 Trade2 查实时底价'
                              }
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                            {d.gamblePresetId && (
                              <button
                                type="button"
                                onClick={() => {
                                  setGamblePresetId(d.gamblePresetId);
                                  setDetailView('gamble');
                                }}
                                className="text-[11px] text-[#E4C07A] hover:underline"
                              >
                                赌Roll对比
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {selected.lockedDrops.length > 0 && (
              <div className="px-4 py-3 rounded-md border border-[#252A36] bg-[#0F1218] text-xs text-[#8F9AB0]">
                更高难度解锁的稀有掉落：
                {selected.lockedDrops.map((ld, idx) => (
                  <span key={ld.itemName} className="text-[#CBD3E1]">
                    {idx > 0 ? '、' : ' '}
                    {ld.itemName} (需 T{ld.minDifficulty}+)
                  </span>
                ))}
                ，切换上方难度至 T4 可纳入完整大货期望。
              </div>
            )}
          </div>
        )}

        {/* =============================================================== */}
        {/* SUB-VIEW 2: Multi-Run Monte Carlo Distribution & Roster Compare */}
        {/* =============================================================== */}
        {detailView === 'simulation' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#E6EAF2]">
                  连刷 {simRuns} 把 {selected.config.name} (T{difficulty}) 净收益分布（1,500 次蒙特卡洛模拟）
                </h3>
                <span className="text-xs font-mono tabular-nums text-[#8F9AB0]">
                  总门票预算 {formatCurrency(selected.ticketCost * simRuns, baseCurrency)}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
                <div className="p-3 rounded-md border border-[#1E232E] bg-[#0F1218]">
                  <div className="text-[#7D889E] font-sans">P10 脸黑分位</div>
                  <div className={`text-base font-semibold mt-1 ${selected.simP10Net >= 0 ? 'text-[#4ADE80]' : 'text-[#F87171]'}`}>
                    {selected.simP10Net >= 0 ? '+' : ''}
                    {formatCurrency(selected.simP10Net, baseCurrency)}
                  </div>
                </div>
                <div className="p-3 rounded-md border border-[#1E232E] bg-[#0F1218]">
                  <div className="text-[#7D889E] font-sans">P50 中位净利</div>
                  <div className={`text-base font-semibold mt-1 ${selected.simP50Net >= 0 ? 'text-[#4ADE80]' : 'text-[#F87171]'}`}>
                    {selected.simP50Net >= 0 ? '+' : ''}
                    {formatCurrency(selected.simP50Net, baseCurrency)}
                  </div>
                </div>
                <div className="p-3 rounded-md border border-[#1E232E] bg-[#0F1218]">
                  <div className="text-[#7D889E] font-sans">P90 欧皇分位</div>
                  <div className="text-base font-semibold mt-1 text-[#4ADE80]">
                    {selected.simP90Net >= 0 ? '+' : ''}
                    {formatCurrency(selected.simP90Net, baseCurrency)}
                  </div>
                </div>
                <div className="p-3 rounded-md border border-[#1E232E] bg-[#0F1218]">
                  <div className="text-[#7D889E] font-sans">{simRuns} 把亏损概率</div>
                  <div className={`text-base font-semibold mt-1 ${selected.simLossProbPct > 45 ? 'text-[#F87171]' : 'text-[#E4C07A]'}`}>
                    {selected.simLossProbPct.toFixed(1)}%
                  </div>
                </div>
              </div>

              <div className="h-64 w-full pt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={selected.simHistogram} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke="#1E232E" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#7D889E', fontSize: 11 }}
                      axisLine={{ stroke: '#252A36' }}
                      tickLine={false}
                    />
                    <YAxis
                      unit="%"
                      tick={{ fill: '#7D889E', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0C0E12',
                        border: '1px solid #2A3040',
                        borderRadius: '6px',
                        fontSize: '12px',
                      }}
                      formatter={(val: unknown) => [`${val ?? 0}% 试验落入此区间`, '概率密度']}
                      labelFormatter={(lbl) => `净利区间中值: ${lbl} ${UNIT_LABELS[baseCurrency].short}`}
                    />
                    <ReferenceLine x="0" stroke="#C89B53" strokeDasharray="3 3" />
                    <Bar dataKey="countPct" radius={[3, 3, 0, 0]}>
                      {selected.simHistogram.map((bucket, idx) => (
                        <Cell
                          key={idx}
                          fill={bucket.isLoss ? '#EF4444' : '#22C55E'}
                          fillOpacity={0.82}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#E6EAF2]">
                全 Boss T{difficulty} 时薪与成本横向对比 ({UNIT_LABELS[baseCurrency].short})
              </h3>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={comparisonChartData}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 16, bottom: 4 }}
                  >
                    <CartesianGrid stroke="#1E232E" strokeDasharray="3 3" horizontal={false} />
                    <XAxis
                      type="number"
                      tick={{ fill: '#7D889E', fontSize: 11 }}
                      axisLine={{ stroke: '#252A36' }}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={86}
                      tick={{ fill: '#CBD3E1', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0C0E12',
                        border: '1px solid #2A3040',
                        borderRadius: '6px',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar dataKey="时薪净利" fill="#C89B53" radius={[0, 3, 3, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {/* =============================================================== */}
        {/* SUB-VIEW 3: Unidentified vs Identified Gamble EV Calculator     */}
        {/* =============================================================== */}
        {detailView === 'gamble' && (
          <UnidGamblePanel
            league={league}
            items={items}
            rates={rates}
            baseCurrency={baseCurrency}
            initialPresetId={gamblePresetId}
          />
        )}

        {/* =============================================================== */}
        {/* SUB-VIEW 4: Actual Boss Run Logger vs Theoretical EV Review     */}
        {/* =============================================================== */}
        {detailView === 'runs' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Quick Kill Entry Form */}
            <div className="lg:col-span-5 rounded-md border border-[#1E232E] bg-[#0F1218] p-4 space-y-3.5">
              <div className="text-sm font-semibold text-[#E6EAF2]">
                记录本次击杀 · {selected.config.name} (T{difficulty})
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[#8F9AB0] mb-1">
                    实际门票花费 ({UNIT_LABELS[baseCurrency].short})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={runTicketInput}
                    onChange={(e) => setRunTicketInput(e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono tabular-nums bg-[#0C0E12] border border-[#2A3040] rounded text-[#E6EAF2]"
                  />
                </div>
                <div>
                  <label className="block text-[#8F9AB0] mb-1">实际耗时 (分钟)</label>
                  <input
                    type="number"
                    min="0.5"
                    step="0.5"
                    value={runDurationInput}
                    onChange={(e) => setRunDurationInput(e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono tabular-nums bg-[#0C0E12] border border-[#2A3040] rounded text-[#E6EAF2]"
                  />
                </div>
              </div>

              <div>
                <div className="text-xs text-[#8F9AB0] mb-1.5">点选本次掉落物品（自动按市价计入毛产出）</div>
                <div className="flex flex-wrap gap-1.5">
                  {selected.dropBreakdown.map((d) => {
                    const count = runDropsSelected[d.itemName] ?? 0;
                    return (
                      <button
                        key={d.itemName}
                        type="button"
                        onClick={() =>
                          setRunDropsSelected((prev) => ({
                            ...prev,
                            [d.itemName]: (prev[d.itemName] ?? 0) > 0 ? 0 : 1,
                          }))
                        }
                        className={`px-2.5 py-1 text-xs rounded border transition-colors ${
                          count > 0
                            ? 'border-[#22C55E] bg-[#22C55E]/15 text-[#86EFAC]'
                            : 'border-[#252A36] bg-[#13161C] text-[#9AA5B8] hover:text-[#E6EAF2]'
                        }`}
                      >
                        {d.itemName} ({formatCurrency(d.marketPrice, baseCurrency)})
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[#8F9AB0] mb-1">
                    额外通货 / 实际成交微调 ({UNIT_LABELS[baseCurrency].short})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={runExtraReturn}
                    onChange={(e) => setRunExtraReturn(e.target.value)}
                    placeholder={`默认常规产出 ${selected.baseDropValue.toFixed(1)}`}
                    className="w-full px-2.5 py-1.5 font-mono tabular-nums bg-[#0C0E12] border border-[#2A3040] rounded text-[#E6EAF2] placeholder:text-[#5B657A]"
                  />
                </div>
                <div>
                  <label className="block text-[#8F9AB0] mb-1">备注（可选）</label>
                  <input
                    type="text"
                    value={runNotes}
                    onChange={(e) => setRunNotes(e.target.value)}
                    placeholder="如：78% Ingenuity"
                    className="w-full px-2.5 py-1.5 bg-[#0C0E12] border border-[#2A3040] rounded text-[#E6EAF2] placeholder:text-[#5B657A]"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={handleLogBossRun}
                disabled={submittingRun}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-md bg-[#C89B53] text-[#0C0E12] hover:bg-[#D9AF6B] disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                {submittingRun ? '写入 SQLite 中...' : '记录本次击杀并更新复盘'}
              </button>
            </div>

            {/* Right: Actual vs Theoretical Comparison + History */}
            <div className="lg:col-span-7 space-y-4">
              {actualStats ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
                  <div className="p-3 rounded-md border border-[#1E232E] bg-[#0F1218]">
                    <div className="text-[#7D889E] font-sans">已记把数</div>
                    <div className="text-lg font-semibold text-[#E6EAF2] mt-1">
                      {actualStats.totalRuns} 把
                    </div>
                  </div>
                  <div className="p-3 rounded-md border border-[#1E232E] bg-[#0F1218]">
                    <div className="text-[#7D889E] font-sans">实战累计净利</div>
                    <div
                      className={`text-lg font-semibold mt-1 ${
                        actualStats.totalNetBase >= 0 ? 'text-[#4ADE80]' : 'text-[#F87171]'
                      }`}
                    >
                      {actualStats.totalNetBase >= 0 ? '+' : ''}
                      {formatCurrency(actualStats.totalNetBase, baseCurrency)}
                    </div>
                  </div>
                  <div className="p-3 rounded-md border border-[#1E232E] bg-[#0F1218]">
                    <div className="text-[#7D889E] font-sans">理论累计期望</div>
                    <div className="text-lg font-semibold text-[#CBD3E1] mt-1">
                      {actualStats.theoreticalCumulativeNet >= 0 ? '+' : ''}
                      {formatCurrency(actualStats.theoreticalCumulativeNet, baseCurrency)}
                    </div>
                  </div>
                  <div className="p-3 rounded-md border border-[#1E232E] bg-[#0F1218]">
                    <div className="text-[#7D889E] font-sans">欧非偏差 (实−理)</div>
                    <div
                      className={`text-lg font-semibold mt-1 ${
                        actualStats.luckDelta >= 0 ? 'text-[#4ADE80]' : 'text-[#F59E0B]'
                      }`}
                    >
                      {actualStats.luckDelta >= 0 ? '+' : ''}
                      {formatCurrency(actualStats.luckDelta, baseCurrency)}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-md border border-[#1E232E] bg-[#0F1218] text-xs text-[#8F9AB0]">
                  尚无 {selected.config.name} 的实战击杀记录。在左侧录入首把掉落后，将自动对照当前 T{difficulty} 理论期望计算实战时薪与欧非偏差。
                </div>
              )}

              {selectedBossRuns.length > 0 && (
                <div className="overflow-x-auto max-h-64 overflow-y-auto border border-[#1E232E] rounded-md">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#1E232E] bg-[#0F1218] text-[11px] text-[#7D889E]">
                        <th className="py-2 px-3">时间 / 难度</th>
                        <th className="py-2 px-3">掉落记录</th>
                        <th className="py-2 px-3 text-right">净收益</th>
                        <th className="py-2 px-3 text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1A1F29]">
                      {selectedBossRuns.map((r) => {
                        const netBase = convertPrice(
                          r.gross_return_ex - r.ticket_cost_ex,
                          'exalted',
                          baseCurrency,
                          rates
                        );
                        return (
                          <tr key={r.id} className="hover:bg-[#171B24]">
                            <td className="py-2.5 px-3 font-mono tabular-nums text-[#8F9AB0] whitespace-nowrap">
                              T{r.difficulty} · {r.recorded_at.slice(5, 16).replace('T', ' ')}
                            </td>
                            <td className="py-2.5 px-3 text-[#CBD3E1]">
                              {r.drops.length > 0
                                ? r.drops.map((d) => `${d.itemName}×${d.qty}`).join(', ')
                                : '常规产出'}
                              {r.notes ? <span className="text-[#7D889E]"> · {r.notes}</span> : null}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                                netBase >= 0 ? 'text-[#4ADE80]' : 'text-[#F87171]'
                              }`}
                            >
                              {netBase >= 0 ? '+' : ''}
                              {formatCurrency(netBase, baseCurrency)}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteBossRun(r.id)}
                                className="text-[#6F7B91] hover:text-[#F87171]"
                                title="删除该记录"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
