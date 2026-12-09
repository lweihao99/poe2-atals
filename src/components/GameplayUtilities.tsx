import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Plus,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  createMappingSession,
  deleteMappingSession,
  fetchMappingSessions,
  fetchSavedConfigs,
  saveConfig,
} from '../lib/api';
import {
  buildTrade2SearchUrl,
  DISTILLED_EMOTIONS,
  matchClipboardMarketItem,
  normalizeTrade2LeagueName,
  parsePoe2ClipboardText,
  POE2_ANOINT_NOTABLES,
  POE2_TRADE2_QUICK_PRESETS,
  resolveEmotionPrice,
} from '../lib/poe2Tools';
import type {
  EmotionTier,
  Trade2QuickPreset,
  Trade2SearchOptions,
  Trade2StatusOption,
} from '../lib/poe2Tools';
import { UnidGamblePanel } from './UnidGamblePanel';
import {
  convertPrice,
  formatCurrency,
  formatPriceSource,
  formatSignedPercent,
  MAPPING_STRATEGY_LABELS,
  normalizeConfidence,
  normalizeItemName,
  PRICE_CONFIDENCE_LABELS,
  UNIT_LABELS,
} from '../shared/types';
import type {
  CurrencyRates,
  CurrencyUnit,
  MappingSession,
  MappingStrategyKey,
  MarketItem,
} from '../shared/types';

type ToolSubTab = 'mapping' | 'anoint' | 'gamble' | 'trade2' | 'clipboard' | 'stash';

interface StashEntry {
  id: string;
  itemName: string;
  qty: number;
}

interface GameplayUtilitiesProps {
  league: string;
  items: MarketItem[];
  rates: CurrencyRates;
  baseCurrency: CurrencyUnit;
  token: string;
  onJumpToAlert: (itemName: string) => void;
}

const SAMPLE_CLIPBOARD_ITEM = `Item Class: Currency
Rarity: Currency
Omen of Whittling
--------
Stack Size: 1/10
--------
While this item is active in your Inventory your next Chaos Orb will remove the lowest level modifier
--------
Right click this item then left click a Chaos Orb to apply it.`;

const DEFAULT_STASH_ENTRIES: StashEntry[] = [
  { id: 's1', itemName: 'Divine Orb', qty: 6 },
  { id: 's2', itemName: 'Exalted Orb', qty: 420 },
  { id: 's3', itemName: 'Chaos Orb', qty: 45 },
  { id: 's4', itemName: 'Orb of Annulment', qty: 12 },
  { id: 's5', itemName: 'Omen of Whittling', qty: 2 },
];

export function GameplayUtilities({
  league,
  items,
  rates,
  baseCurrency,
  token,
  onJumpToAlert,
}: GameplayUtilitiesProps) {
  const [subTab, setSubTab] = useState<ToolSubTab>('mapping');

  // --- 1. Mapping Session Tracker State ---
  const [sessions, setSessions] = useState<MappingSession[]>([]);
  const [mapStrategy, setMapStrategy] = useState<MappingStrategyKey>('breach');
  const [mapsRun, setMapsRun] = useState<number>(10);
  const [durationMins, setDurationMins] = useState<number>(45);
  const [investBase, setInvestBase] = useState<number>(120);
  const [returnBase, setReturnBase] = useState<number>(640);
  const [mapNotes, setMapNotes] = useState<string>('');
  const [savingMap, setSavingMap] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  useEffect(() => {
    fetchMappingSessions(league)
      .then(setSessions)
      .catch(() => setSessions([]));
  }, [league]);

  const handleAddSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingMap(true);
    setMapError(null);
    try {
      const investEx = convertPrice(investBase, baseCurrency, 'exalted', rates);
      const returnEx = convertPrice(returnBase, baseCurrency, 'exalted', rates);
      await createMappingSession(
        {
          league,
          strategy: mapStrategy,
          maps_run: mapsRun,
          duration_minutes: durationMins,
          investment_ex: investEx,
          gross_return_ex: returnEx,
          notes: mapNotes,
        },
        token
      );
      setMapNotes('');
      const refreshed = await fetchMappingSessions(league);
      setSessions(refreshed);
    } catch (err) {
      setMapError(err instanceof Error ? err.message : '保存刷图记录失败');
    } finally {
      setSavingMap(false);
    }
  };

  const handleDeleteSession = async (id: number) => {
    try {
      await deleteMappingSession(id, token);
      setSessions((prev) => prev.filter((s) => s.id !== id));
    } catch (err) {
      setMapError(err instanceof Error ? err.message : '删除失败');
    }
  };

  const strategySummary = useMemo(() => {
    const map = new Map<
      MappingStrategyKey,
      { maps: number; mins: number; investEx: number; grossEx: number }
    >();
    for (const s of sessions) {
      const cur = map.get(s.strategy) ?? { maps: 0, mins: 0, investEx: 0, grossEx: 0 };
      cur.maps += s.maps_run;
      cur.mins += s.duration_minutes;
      cur.investEx += s.investment_ex;
      cur.grossEx += s.gross_return_ex;
      map.set(s.strategy, cur);
    }
    return Array.from(map.entries()).map(([strategy, agg]) => {
      const netEx = agg.grossEx - agg.investEx;
      const netBase = convertPrice(netEx, 'exalted', baseCurrency, rates);
      const hourlyBase = agg.mins > 0 ? (netBase / agg.mins) * 60 : 0;
      const perMapBase = agg.maps > 0 ? netBase / agg.maps : 0;
      return {
        strategy,
        label: MAPPING_STRATEGY_LABELS[strategy].split(' ')[0],
        fullLabel: MAPPING_STRATEGY_LABELS[strategy],
        maps: agg.maps,
        hours: agg.mins / 60,
        netBase,
        perMapBase,
        hourlyBase: Number(hourlyBase.toFixed(2)),
      };
    });
  }, [sessions, baseCurrency, rates]);

  // --- 2. Distilled Emotions Anoint Calculator State ---
  const [anointQuery, setAnointQuery] = useState('');
  const [anointCat, setAnointCat] = useState<'all' | '输出' | '防御' | '暴击' | '速度/功能' | '召唤/法术'>('all');
  const [amuletPremiumBase, setAmuletPremiumBase] = useState<number>(0);

  const emotionPrices = useMemo(() => {
    const rec = {} as Record<EmotionTier, { unitPrice: number; matchedName: string; fromMarket: boolean }>;
    for (const em of DISTILLED_EMOTIONS) {
      rec[em.key] = resolveEmotionPrice(em.key, items, rates, baseCurrency);
    }
    return rec;
  }, [items, rates, baseCurrency]);

  const filteredNotables = useMemo(() => {
    const q = anointQuery.trim().toLowerCase();
    return POE2_ANOINT_NOTABLES.filter((n) => {
      if (anointCat !== 'all' && n.category !== anointCat) return false;
      if (!q) return true;
      return (
        n.name.toLowerCase().includes(q) ||
        n.zhName.toLowerCase().includes(q) ||
        n.effect.toLowerCase().includes(q) ||
        n.emotions.some((e) => e.toLowerCase().includes(q))
      );
    }).map((n) => {
      const cost = n.emotions.reduce((sum, tier) => sum + emotionPrices[tier].unitPrice, 0);
      const allLive = n.emotions.every((tier) => emotionPrices[tier].fromMarket);
      return { ...n, cost, allLive };
    });
  }, [anointQuery, anointCat, emotionPrices]);

  // --- 3. Clipboard Ctrl+C Pricer State ---
  const [clipText, setClipText] = useState('');
  const parsedClip = useMemo(() => parsePoe2ClipboardText(clipText), [clipText]);
  const matchedClipItem = useMemo(
    () => (parsedClip ? matchClipboardMarketItem(parsedClip, items) : null),
    [parsedClip, items]
  );

  // --- 3B. Structured Trade2 Search Link Builder State ---
  const [t2Term, setT2Term] = useState('Ingenuity');
  const [t2Rarity, setT2Rarity] = useState<'any' | 'unique' | 'nonunique' | 'rare' | 'normal'>('unique');
  const [t2MinIlvl, setT2MinIlvl] = useState<string>('');
  const [t2Unid, setT2Unid] = useState<boolean>(true);
  const [t2Corrupted, setT2Corrupted] = useState<'any' | 'yes' | 'no'>('any');
  const [t2Status, setT2Status] = useState<Trade2StatusOption>('securable');
  const [t2PresetCat, setT2PresetCat] = useState<'all' | Trade2QuickPreset['category']>('all');
  const [copiedT2Url, setCopiedT2Url] = useState(false);

  const customTrade2Url = useMemo(() => {
    const opts: Trade2SearchOptions = {
      term: t2Term.trim() || undefined,
      rarity: t2Rarity === 'any' ? undefined : t2Rarity,
      minIlvl: Number(t2MinIlvl) > 0 ? Number(t2MinIlvl) : undefined,
      unidentified: t2Unid || undefined,
      corrupted: t2Corrupted === 'any' ? null : t2Corrupted === 'yes',
      tradeStatus: t2Status,
    };
    return buildTrade2SearchUrl(league, opts);
  }, [league, t2Term, t2Rarity, t2MinIlvl, t2Unid, t2Corrupted, t2Status]);

  const filteredTrade2Presets = useMemo(() => {
    if (t2PresetCat === 'all') return POE2_TRADE2_QUICK_PRESETS;
    return POE2_TRADE2_QUICK_PRESETS.filter((p) => p.category === t2PresetCat);
  }, [t2PresetCat]);

  // --- 4. Bulk Stash Pricer State ---
  const [stashEntries, setStashEntries] = useState<StashEntry[]>(DEFAULT_STASH_ENTRIES);
  const [bulkPremiumPct, setBulkPremiumPct] = useState<number>(12);
  const [savingStash, setSavingStash] = useState(false);
  const [stashMsg, setStashMsg] = useState<string | null>(null);
  const [copiedStash, setCopiedStash] = useState(false);

  useEffect(() => {
    fetchSavedConfigs<{ bulkPremiumPct: number; entries: StashEntry[] }>('stash_list', league)
      .then((list) => {
        const stored = list.find((c) => c.name === 'default')?.payload;
        if (stored && Array.isArray(stored.entries) && stored.entries.length > 0) {
          setStashEntries(stored.entries);
          if (typeof stored.bulkPremiumPct === 'number') {
            setBulkPremiumPct(stored.bulkPremiumPct);
          }
        }
      })
      .catch(() => {
        // non-fatal
      });
  }, [league]);

  const itemDropdownOptions = useMemo(() => {
    const names = new Set<string>(items.map((i) => i.name));
    DEFAULT_STASH_ENTRIES.forEach((e) => names.add(e.itemName));
    return Array.from(names).sort();
  }, [items]);

  const evaluatedStash = useMemo(() => {
    let totalBase = 0;
    const rows = stashEntries.map((entry) => {
      const found = items.find((i) => i.normalized_name === normalizeItemName(entry.itemName));
      const unitBase = found
        ? convertPrice(found.avg_price, found.unit, baseCurrency, rates)
        : 0;
      const lineBase = unitBase * Math.max(0, entry.qty);
      const bulkLineBase = lineBase * (1 + bulkPremiumPct / 100);
      totalBase += lineBase;
      return {
        ...entry,
        found: Boolean(found),
        unitBase,
        lineBase,
        bulkLineBase,
      };
    });
    const totalBulkBase = totalBase * (1 + bulkPremiumPct / 100);
    const totalDiv = convertPrice(totalBase, baseCurrency, 'divine', rates);
    const totalEx = convertPrice(totalBase, baseCurrency, 'exalted', rates);
    return { rows, totalBase, totalBulkBase, totalDiv, totalEx };
  }, [stashEntries, items, baseCurrency, rates, bulkPremiumPct]);

  const handleSaveStash = async () => {
    setSavingStash(true);
    setStashMsg(null);
    try {
      await saveConfig(
        {
          kind: 'stash_list',
          name: 'default',
          league,
          payload: { bulkPremiumPct, entries: stashEntries },
        },
        token
      );
      setStashMsg('仓库清单已保存至 SQLite');
      setTimeout(() => setStashMsg(null), 2200);
    } catch (err) {
      setStashMsg(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingStash(false);
    }
  };

  const handleCopyBulkSummary = async () => {
    const lines = [
      `[PoE2 Bulk Sale - ${league}] (+${bulkPremiumPct}% 整组溢价)`,
      ...evaluatedStash.rows
        .filter((r) => r.qty > 0)
        .map(
          (r) =>
            `${r.itemName} x${r.qty} = ${formatCurrency(r.bulkLineBase, baseCurrency)}`
        ),
      `总计: ${formatCurrency(evaluatedStash.totalBulkBase, baseCurrency)}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedStash(true);
      setTimeout(() => setCopiedStash(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-tool Segmented Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#252A36] pb-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#13161C] border border-[#252A36] rounded-md">
          {(
            [
              { id: 'mapping', label: '异界刷图时薪记账' },
              { id: 'anoint', label: '浓缩情感涂油算价' },
              { id: 'gamble', label: '未鉴定 vs 鉴定' },
              { id: 'trade2', label: 'Trade2 查价生成' },
              { id: 'clipboard', label: 'Ctrl+C 剪贴板速查' },
              { id: 'stash', label: '仓库屯货打包估值' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                subTab === t.id
                  ? 'bg-[#212633] text-[#E4C07A]'
                  : 'text-[#8F9AB0] hover:text-[#E6EAF2]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-[#8F9AB0]">
          自动联动 {league} 当前市价 · 计价单位 {UNIT_LABELS[baseCurrency].short}
        </span>
      </div>

      {/* ================================================================ */}
      {/* SUB-TAB 1: Mapping Strategy & Session Tracker                    */}
      {/* ================================================================ */}
      {subTab === 'mapping' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Log Form */}
            <form
              onSubmit={handleAddSession}
              className="lg:col-span-5 border border-[#252A36] bg-[#13161C] rounded-lg p-5 space-y-4"
            >
              <div>
                <h2 className="text-sm font-semibold text-[#E6EAF2]">记录一轮异界刷图收益</h2>
                <p className="text-xs text-[#8F9AB0] mt-0.5">
                  汇总引路石、先驱碑牌、涂油投入与总掉落，沉淀个人策略时薪库
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block col-span-2">
                  <span className="block text-xs text-[#8F9AB0] mb-1">刷图策略</span>
                  <select
                    value={mapStrategy}
                    onChange={(e) => setMapStrategy(e.target.value as MappingStrategyKey)}
                    className="w-full px-3 py-2 text-xs bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
                  >
                    {(Object.keys(MAPPING_STRATEGY_LABELS) as MappingStrategyKey[]).map((k) => (
                      <option key={k} value={k}>
                        {MAPPING_STRATEGY_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="block text-xs text-[#8F9AB0] mb-1">刷图张数</span>
                  <input
                    type="number"
                    min={1}
                    value={mapsRun}
                    onChange={(e) => setMapsRun(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
                  />
                </label>

                <label className="block">
                  <span className="block text-xs text-[#8F9AB0] mb-1">总耗时 (分钟)</span>
                  <input
                    type="number"
                    min={1}
                    value={durationMins}
                    onChange={(e) => setDurationMins(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
                  />
                </label>

                <label className="block">
                  <span className="block text-xs text-[#8F9AB0] mb-1">
                    总投入 ({UNIT_LABELS[baseCurrency].short})
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="0.1"
                    value={investBase}
                    onChange={(e) => setInvestBase(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
                  />
                </label>

                <label className="block">
                  <span className="block text-xs text-[#8F9AB0] mb-1">
                    总产出 ({UNIT_LABELS[baseCurrency].short})
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="0.1"
                    value={returnBase}
                    onChange={(e) => setReturnBase(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
                  />
                </label>
              </div>

              <label className="block">
                <span className="block text-xs text-[#8F9AB0] mb-1">策略备注（涂油/词缀/碑牌配置）</span>
                <input
                  type="text"
                  value={mapNotes}
                  onChange={(e) => setMapNotes(e.target.value)}
                  placeholder="例如：T15 三层偏执涂油 + 双裂隙碑牌"
                  className="w-full px-3 py-2 text-xs bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] placeholder:text-[#5B657A] focus:outline-none focus:border-[#C89B53]"
                />
              </label>

              <div className="pt-1 flex items-center justify-between text-xs font-mono tabular-nums text-[#9AA5B8]">
                <span>
                  本轮预估时薪:{' '}
                  <strong className="text-[#22C55E]">
                    {formatCurrency(
                      durationMins > 0 ? ((returnBase - investBase) / durationMins) * 60 : 0,
                      baseCurrency
                    )}
                    /h
                  </strong>
                </span>
                <button
                  type="submit"
                  disabled={savingMap}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-[#C89B53] text-[#0C0E12] hover:bg-[#D9AF6B] disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {savingMap ? '写入中...' : '记入账本'}
                </button>
              </div>
              {mapError && <div className="text-xs text-[#EF4444]">{mapError}</div>}
            </form>

            {/* Strategy Comparison Chart */}
            <div className="lg:col-span-7 border border-[#252A36] bg-[#13161C] rounded-lg p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-[#E6EAF2]">各刷图策略平均时薪对比</h3>
                  <p className="text-xs text-[#8F9AB0] mt-0.5">
                    单位: {UNIT_LABELS[baseCurrency].short} / 小时（累计 {sessions.length} 轮记录）
                  </p>
                </div>
              </div>

              {strategySummary.length > 0 ? (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={strategySummary} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1E232E" />
                      <XAxis dataKey="label" stroke="#6F7B91" tick={{ fill: '#9AA5B8', fontSize: 12 }} />
                      <YAxis stroke="#6F7B91" tick={{ fill: '#8F9AB0', fontSize: 11 }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#101318',
                          borderColor: '#2E3545',
                          borderRadius: '6px',
                          fontSize: '12px',
                        }}
                        formatter={(v: unknown) => [
                          `${v} ${UNIT_LABELS[baseCurrency].short}/h`,
                          '平均净时薪',
                        ]}
                      />
                      <Bar dataKey="hourlyBase" fill="#C89B53" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-64 flex items-center justify-center text-xs text-[#7A859C]">
                  左侧记录第一轮刷图收益后，这里会自动生成各策略时薪横向对比图。
                </div>
              )}
            </div>
          </div>

          {/* Sessions History Table */}
          <div className="border border-[#252A36] bg-[#13161C] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#252A36] flex items-center justify-between">
              <span className="text-sm font-semibold text-[#E6EAF2]">刷图流水记录 ({sessions.length})</span>
              <span className="text-xs text-[#8F9AB0]">按时间倒序</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#252A36] text-xs text-[#8F9AB0] bg-[#101318]">
                    <th className="py-3 px-4 font-medium">策略 / 备注</th>
                    <th className="py-3 px-3 font-medium text-right">图数 / 耗时</th>
                    <th className="py-3 px-3 font-medium text-right">总投入</th>
                    <th className="py-3 px-3 font-medium text-right">总产出</th>
                    <th className="py-3 px-3 font-medium text-right">单图净利</th>
                    <th className="py-3 px-3 font-medium text-right">折合时薪</th>
                    <th className="py-3 px-4 font-medium text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E232E] text-xs">
                  {sessions.map((s) => {
                    const invBase = convertPrice(s.investment_ex, 'exalted', baseCurrency, rates);
                    const retBase = convertPrice(s.gross_return_ex, 'exalted', baseCurrency, rates);
                    const netBase = retBase - invBase;
                    const perMap = netBase / Math.max(1, s.maps_run);
                    const hourly = (netBase / Math.max(1, s.duration_minutes)) * 60;
                    return (
                      <tr key={s.id} className="hover:bg-[#171B24]">
                        <td className="py-3 px-4">
                          <div className="font-medium text-[#E6EAF2]">
                            {MAPPING_STRATEGY_LABELS[s.strategy] ?? s.strategy}
                          </div>
                          {s.notes && <div className="text-[#7A859C] mt-0.5">{s.notes}</div>}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#CBD3E1]">
                          {s.maps_run} 张 · {s.duration_minutes} 分
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#9AA5B8]">
                          {formatCurrency(invBase, baseCurrency)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#E6EAF2]">
                          {formatCurrency(retBase, baseCurrency)}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono tabular-nums font-medium ${
                            perMap >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'
                          }`}
                        >
                          {perMap >= 0 ? '+' : ''}
                          {formatCurrency(perMap, baseCurrency)}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono tabular-nums font-semibold ${
                            hourly >= 0 ? 'text-[#E4C07A]' : 'text-[#EF4444]'
                          }`}
                        >
                          {hourly >= 0 ? '+' : ''}
                          {formatCurrency(hourly, baseCurrency)}/h
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteSession(s.id)}
                            className="p-1 text-[#7A859C] hover:text-[#EF4444]"
                            title="删除记录"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {sessions.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-[#7A859C]">
                        暂无刷图记录，在上方表单录入你的第一轮异界刷图数据。
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* SUB-TAB 2: Distilled Emotions Anoint Calculator                  */}
      {/* ================================================================ */}
      {subTab === 'anoint' && (
        <div className="space-y-6">
          {/* Live Emotion Unit Prices Strip */}
          <div className="border border-[#252A36] bg-[#13161C] rounded-lg p-4">
            <div className="text-xs text-[#8F9AB0] mb-3">
              PoE2 浓缩情感实时单价（自动匹配 Delirium 实时行情，未命中则回退参考价）
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2">
              {DISTILLED_EMOTIONS.map((em) => {
                const p = emotionPrices[em.key];
                return (
                  <div
                    key={em.key}
                    className="p-2.5 rounded bg-[#0C0E12] border border-[#222733] text-xs"
                  >
                    <div className="font-medium text-[#E6EAF2]">{em.zh}</div>
                    <div className="text-[11px] text-[#7A859C]">{em.key}</div>
                    <div className="mt-1 font-mono tabular-nums text-[#E4C07A] font-semibold">
                      {formatCurrency(p.unitPrice, baseCurrency)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Search & Category Filter */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              {(['all', '输出', '防御', '暴击', '速度/功能', '召唤/法术'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setAnointCat(cat)}
                  className={`px-3 py-1.5 text-xs rounded border transition-colors ${
                    anointCat === cat
                      ? 'bg-[#1D222E] border-[#C89B53] text-[#E4C07A]'
                      : 'bg-[#13161C] border-[#252A36] text-[#9AA5B8] hover:text-[#E6EAF2]'
                  }`}
                >
                  {cat === 'all' ? '全部天赋大点' : cat}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-[#8F9AB0]">
                <span>市集成品涂油溢价 ({UNIT_LABELS[baseCurrency].short})</span>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={amuletPremiumBase}
                  onChange={(e) => setAmuletPremiumBase(Math.max(0, Number(e.target.value) || 0))}
                  className="w-20 px-2 py-1 text-xs font-mono tabular-nums bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] text-right focus:outline-none focus:border-[#C89B53]"
                />
              </label>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6F7B91] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={anointQuery}
                  onChange={(e) => setAnointQuery(e.target.value)}
                  placeholder="搜索大点名称 / 词条 / 情感..."
                  className="w-56 pl-8 pr-3 py-1.5 text-xs bg-[#0C0E12] border border-[#252A36] rounded-md text-[#E6EAF2] placeholder:text-[#5B657A] focus:outline-none focus:border-[#C89B53]"
                />
              </div>
            </div>
          </div>

          {/* Notables Table */}
          <div className="border border-[#252A36] bg-[#13161C] rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#252A36] text-xs text-[#8F9AB0] bg-[#101318]">
                    <th className="py-3 px-4 font-medium">天赋大点</th>
                    <th className="py-3 px-3 font-medium">核心效果</th>
                    <th className="py-3 px-3 font-medium">所需浓缩情感配方 (3 颗)</th>
                    <th className="py-3 px-3 font-medium text-right">实时涂油总成本</th>
                    {amuletPremiumBase > 0 && (
                      <th className="py-3 px-4 font-medium text-right">自涂 vs 直购成品</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E232E] text-xs">
                  {filteredNotables.map((n) => {
                    const diff = amuletPremiumBase - n.cost;
                    return (
                      <tr key={n.id} className="hover:bg-[#171B24]">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-semibold text-[#E6EAF2]">{n.zhName}</div>
                          <div className="text-[#7A859C]">
                            {n.name} · {n.category}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-[#CBD3E1] max-w-md">{n.effect}</td>
                        <td className="py-3 px-3 font-mono text-[#E4C07A] whitespace-nowrap">
                          {n.emotions
                            .map((tier) => {
                              const zh = DISTILLED_EMOTIONS.find((e) => e.key === tier)?.zh ?? tier;
                              return `${zh}(${tier})`;
                            })
                            .join(' + ')}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#E6EAF2] whitespace-nowrap">
                          {formatCurrency(n.cost, baseCurrency)}
                        </td>
                        {amuletPremiumBase > 0 && (
                          <td
                            className={`py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                              diff >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'
                            }`}
                          >
                            {diff >= 0
                              ? `自涂省 ${formatCurrency(diff, baseCurrency)}`
                              : `直购省 ${formatCurrency(Math.abs(diff), baseCurrency)}`}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* SUB-TAB 2B: Unidentified vs Identified Gamble EV Calculator      */}
      {/* ================================================================ */}
      {subTab === 'gamble' && (
        <UnidGamblePanel
          league={league}
          items={items}
          rates={rates}
          baseCurrency={baseCurrency}
        />
      )}

      {/* ================================================================ */}
      {/* SUB-TAB 2C: Structured Trade2 Search Link Builder                */}
      {/* ================================================================ */}
      {subTab === 'trade2' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Custom Trade2 Filter Form */}
            <div className="lg:col-span-5 border border-[#252A36] bg-[#13161C] rounded-lg p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-[#E6EAF2]">
                  自定义 Trade2 精准查价链接生成器
                </h2>
                <p className="text-xs text-[#8F9AB0] mt-0.5">
                  自动生成带即时买断 / 未鉴定 / 物等 / 腐化筛选的官方 Trade2 JSON 查询链接（锁定当前联赛{' '}
                  {normalizeTrade2LeagueName(league)}）
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block col-span-2">
                  <span className="block text-xs text-[#8F9AB0] mb-1">物品或基底英文名</span>
                  <input
                    type="text"
                    value={t2Term}
                    onChange={(e) => setT2Term(e.target.value)}
                    placeholder="如 Ingenuity / Dualstring Bow / Stellar Amulet"
                    className="w-full px-3 py-2 text-xs bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] placeholder:text-[#5B657A] focus:outline-none focus:border-[#C89B53]"
                  />
                </label>

                <label className="block">
                  <span className="block text-xs text-[#8F9AB0] mb-1">交易方式 (默认即时买断)</span>
                  <select
                    value={t2Status}
                    onChange={(e) => setT2Status(e.target.value as Trade2StatusOption)}
                    className="w-full px-2.5 py-2 text-xs bg-[#0C0E12] border border-[#252A36] rounded text-[#E4C07A] focus:outline-none focus:border-[#C89B53]"
                  >
                    <option value="securable">即时买断 (Instant Buyout)</option>
                    <option value="available">即时买断 + 当面交易</option>
                    <option value="online">仅当面在线 (In-Person)</option>
                  </select>
                </label>

                <label className="block">
                  <span className="block text-xs text-[#8F9AB0] mb-1">稀有度筛选</span>
                  <select
                    value={t2Rarity}
                    onChange={(e) =>
                      setT2Rarity(
                        e.target.value as 'any' | 'unique' | 'nonunique' | 'rare' | 'normal'
                      )
                    }
                    className="w-full px-2.5 py-2 text-xs bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
                  >
                    <option value="any">不限稀有度</option>
                    <option value="unique">暗金 (Unique)</option>
                    <option value="nonunique">非暗金底材 (Non-Unique)</option>
                    <option value="rare">稀有黄装 (Rare)</option>
                    <option value="normal">白色底材 (Normal)</option>
                  </select>
                </label>

                <label className="block">
                  <span className="block text-xs text-[#8F9AB0] mb-1">最低物品等级 (ilvl)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={t2MinIlvl}
                    onChange={(e) => setT2MinIlvl(e.target.value)}
                    placeholder="例如 82"
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] placeholder:text-[#5B657A] focus:outline-none focus:border-[#C89B53]"
                  />
                </label>

                <label className="block">
                  <span className="block text-xs text-[#8F9AB0] mb-1">腐化状态</span>
                  <select
                    value={t2Corrupted}
                    onChange={(e) => setT2Corrupted(e.target.value as 'any' | 'yes' | 'no')}
                    className="w-full px-2.5 py-2 text-xs bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
                  >
                    <option value="any">不限</option>
                    <option value="no">仅未腐化</option>
                    <option value="yes">仅已腐化</option>
                  </select>
                </label>

                <label className="col-span-2 flex items-center gap-2 text-xs text-[#CBD3E1] pt-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={t2Unid}
                    onChange={(e) => setT2Unid(e.target.checked)}
                  />
                  仅筛选未鉴定 (UnID)
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <a
                  href={customTrade2Url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-[#C89B53] text-[#0C0E12] hover:bg-[#D9AF6B]"
                >
                  打开 Trade2 精准查价
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(customTrade2Url);
                      setCopiedT2Url(true);
                      setTimeout(() => setCopiedT2Url(false), 1800);
                    } catch {
                      // ignore
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[#2E3545] text-[#CBD3E1] hover:border-[#C89B53] hover:text-[#E4C07A]"
                >
                  {copiedT2Url ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                      已复制链接
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      复制查价链接
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Curated Quick Presets Grid */}
            <div className="lg:col-span-7 border border-[#252A36] bg-[#13161C] rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#252A36]">
                <div>
                  <h3 className="text-sm font-semibold text-[#E6EAF2]">
                    高频做装底材 / 未鉴定盲盒 / 暗金大货一键直达
                  </h3>
                  <p className="text-xs text-[#8F9AB0] mt-0.5">
                    点击卡片直接跳转 Trade2 对应条件页面，可配合油猴脚本一键把真实底价回传主站
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {(['all', '未鉴定盲盒', '暗金大货', '做装底材', '终局门票'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setT2PresetCat(cat)}
                      className={`px-2.5 py-1 text-xs rounded border transition-colors ${
                        t2PresetCat === cat
                          ? 'bg-[#1D222E] border-[#C89B53] text-[#E4C07A]'
                          : 'bg-[#0C0E12] border-[#252A36] text-[#9AA5B8] hover:text-[#E6EAF2]'
                      }`}
                    >
                      {cat === 'all' ? '全部' : cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredTrade2Presets.map((preset) => (
                  <a
                    key={preset.id}
                    href={buildTrade2SearchUrl(league, { ...preset.options, tradeStatus: t2Status })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group p-3.5 rounded-md border border-[#222733] bg-[#0C0E12] hover:border-[#C89B53] transition-colors flex flex-col justify-between gap-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-semibold text-[#E6EAF2] group-hover:text-[#E4C07A]">
                        {preset.label}
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-[#6F7B91] group-hover:text-[#E4C07A] shrink-0 mt-0.5" />
                    </div>
                    <div className="text-[11px] text-[#8F9AB0] leading-relaxed">{preset.desc}</div>
                    <div className="text-[11px] text-[#6F7B91] font-mono flex flex-wrap items-center gap-1.5">
                      <span>{preset.category}</span>
                      {preset.options.unidentified && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#E4C07A]">未鉴定</span>
                        </>
                      )}
                      {preset.options.minIlvl && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>ilvl ≥ {preset.options.minIlvl}</span>
                        </>
                      )}
                      {preset.options.corrupted === false && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>未腐化</span>
                        </>
                      )}
                    </div>
                  </a>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* SUB-TAB 3: In-Game Ctrl+C Clipboard Pricer                       */}
      {/* ================================================================ */}
      {subTab === 'clipboard' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 border border-[#252A36] bg-[#13161C] rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#E6EAF2]">粘贴 PoE2 游戏内 Ctrl+C 文本</h2>
                <p className="text-xs text-[#8F9AB0] mt-0.5">
                  自动解析名称、基底、物等、品质与词缀，匹配主站实时均价并生成 Trade2 查价链接
                </p>
              </div>
              <button
                type="button"
                onClick={() => setClipText(SAMPLE_CLIPBOARD_ITEM)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded border border-[#2E3545] text-[#E4C07A] hover:border-[#C89B53] whitespace-nowrap"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                填入示例文本
              </button>
            </div>

            <textarea
              rows={12}
              value={clipText}
              onChange={(e) => setClipText(e.target.value)}
              placeholder="在 PoE2 游戏内将鼠标悬停在任意通货、暗金或装备上按 Ctrl+C，然后直接 Ctrl+V 粘贴到此处..."
              className="w-full p-3 text-xs font-mono bg-[#0C0E12] border border-[#252A36] rounded-md text-[#E6EAF2] placeholder:text-[#5B657A] focus:outline-none focus:border-[#C89B53]"
            />

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setClipText('')}
                className="text-xs text-[#8F9AB0] hover:text-[#E6EAF2]"
              >
                清空文本
              </button>
            </div>
          </div>

          <div className="lg:col-span-6 border border-[#252A36] bg-[#13161C] rounded-lg p-5">
            <h3 className="text-sm font-semibold text-[#E6EAF2] pb-3 border-b border-[#252A36]">
              解析结果与实时估价
            </h3>

            {parsedClip ? (
              <div className="mt-4 space-y-4">
                <div>
                  <div className="text-lg font-semibold text-[#E4C07A]">{parsedClip.name}</div>
                  <div className="text-xs text-[#8F9AB0] mt-1 flex flex-wrap items-center gap-2">
                    <span>{parsedClip.baseType}</span>
                    <span aria-hidden="true">·</span>
                    <span>{parsedClip.rarity}</span>
                    <span aria-hidden="true">·</span>
                    <span>{parsedClip.itemClass}</span>
                    {parsedClip.itemLevel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">ilvl {parsedClip.itemLevel}</span>
                      </>
                    )}
                    {parsedClip.quality !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">品质 +{parsedClip.quality}%</span>
                      </>
                    )}
                    {parsedClip.corrupted && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#EF4444] font-semibold">已腐化</span>
                      </>
                    )}
                  </div>
                </div>

                {/* Live Market Match Box */}
                <div className="p-4 rounded-md bg-[#0C0E12] border border-[#252A36]">
                  {matchedClipItem ? (
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <div className="text-xs text-[#8F9AB0]">匹配到主站实时行情 ({league})</div>
                        <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#22C55E]">
                          {formatCurrency(
                            convertPrice(
                              matchedClipItem.avg_price,
                              matchedClipItem.unit,
                              baseCurrency,
                              rates
                            ),
                            baseCurrency
                          )}
                        </div>
                        <div className="mt-1 text-xs text-[#9AA5B8] font-mono tabular-nums">
                          24h 涨跌 {formatSignedPercent(matchedClipItem.change_24h)} · 样本/量 {matchedClipItem.sample_count} · {formatPriceSource(matchedClipItem.price_source)} · {PRICE_CONFIDENCE_LABELS[normalizeConfidence(matchedClipItem.confidence)]}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onJumpToAlert(matchedClipItem.name)}
                        className="px-3.5 py-2 text-xs font-semibold rounded-md bg-[#C89B53] text-[#0C0E12] hover:bg-[#D9AF6B]"
                      >
                        查看走势 / 设预警
                      </button>
                    </div>
                  ) : (
                    <div className="text-xs text-[#9AA5B8]">
                      当前主站库未收录「{parsedClip.name}」的精准均价（稀有黄装或非交易所暗金建议直接点击下方前往 Trade2 筛选比价，并用油猴一键同步）。
                    </div>
                  )}
                </div>

                {parsedClip.mods.length > 0 && (
                  <div>
                    <div className="text-xs text-[#8F9AB0] mb-1.5">解析到的词缀与说明</div>
                    <ul className="space-y-1 text-xs text-[#CBD3E1] bg-[#0C0E12] p-3 rounded border border-[#1E232E]">
                      {parsedClip.mods.map((m, idx) => (
                        <li key={idx}>{m}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <a
                    href={buildTrade2SearchUrl(league, parsedClip.name)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-[#1D222E] border border-[#C89B53] text-[#E4C07A] hover:bg-[#272D3C]"
                  >
                    前往 Trade2 搜索「{parsedClip.name}」
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            ) : (
              <div className="py-12 text-center text-xs text-[#7A859C]">
                在左侧粘贴游戏内 Ctrl+C 复制的物品信息后，立即显示结构化词缀与实时市价。
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* SUB-TAB 4: Bulk Stash Pricer                                     */}
      {/* ================================================================ */}
      {subTab === 'stash' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="border border-[#252A36] bg-[#13161C] rounded-lg p-4">
              <div className="text-xs text-[#8F9AB0]">实时散卖总估值</div>
              <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#E6EAF2]">
                {formatCurrency(evaluatedStash.totalBase, baseCurrency)}
              </div>
              <div className="mt-1 text-xs font-mono tabular-nums text-[#7A859C]">
                ≈ {evaluatedStash.totalDiv.toFixed(2)} div · {evaluatedStash.totalEx.toFixed(0)} ex
              </div>
            </div>

            <div className="border border-[#C89B53]/40 bg-[#13161C] rounded-lg p-4">
              <div className="text-xs text-[#8F9AB0]">
                整组打包报价 (+{bulkPremiumPct}% Bulk 溢价)
              </div>
              <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#E4C07A]">
                {formatCurrency(evaluatedStash.totalBulkBase, baseCurrency)}
              </div>
              <div className="mt-1 text-xs font-mono tabular-nums text-[#22C55E]">
                额外溢价收益 +{formatCurrency(evaluatedStash.totalBulkBase - evaluatedStash.totalBase, baseCurrency)}
              </div>
            </div>

            <div className="border border-[#252A36] bg-[#13161C] rounded-lg p-4 flex flex-col justify-between gap-3">
              <label className="flex items-center justify-between text-xs text-[#8F9AB0]">
                <span>整组打包溢价比例 (%)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={bulkPremiumPct}
                  onChange={(e) => setBulkPremiumPct(Math.max(0, Number(e.target.value) || 0))}
                  className="w-20 px-2 py-1 text-right font-mono tabular-nums bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
                />
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveStash}
                  disabled={savingStash}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded border border-[#2E3545] bg-[#161A22] text-[#E4C07A] hover:border-[#C89B53] whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  保存清单
                </button>
                <button
                  type="button"
                  onClick={handleCopyBulkSummary}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-[#C89B53] text-[#0C0E12] hover:bg-[#D9AF6B] whitespace-nowrap"
                >
                  {copiedStash ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedStash ? '已复制打包报价' : '复制整组报价'}
                </button>
              </div>
              {stashMsg && <div className="text-[11px] text-[#4ADE80]">{stashMsg}</div>}
            </div>
          </div>

          {/* Stash Items Editor Table */}
          <div className="border border-[#252A36] bg-[#13161C] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#252A36] flex items-center justify-between">
              <span className="text-sm font-semibold text-[#E6EAF2]">仓库囤货明细</span>
              <button
                type="button"
                onClick={() =>
                  setStashEntries((prev) => [
                    ...prev,
                    { id: `st-${Date.now()}`, itemName: itemDropdownOptions[0] ?? 'Chaos Orb', qty: 10 },
                  ])
                }
                className="inline-flex items-center gap-1 text-xs text-[#E4C07A] hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                添加物品
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#252A36] text-xs text-[#8F9AB0] bg-[#101318]">
                    <th className="py-3 px-4 font-medium">物品名称</th>
                    <th className="py-3 px-3 font-medium text-right">囤货数量</th>
                    <th className="py-3 px-3 font-medium text-right">实时单价</th>
                    <th className="py-3 px-3 font-medium text-right">散卖小计</th>
                    <th className="py-3 px-3 font-medium text-right">打包溢价小计</th>
                    <th className="py-3 px-4 font-medium text-right">删除</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E232E] text-xs">
                  {evaluatedStash.rows.map((row) => (
                    <tr key={row.id} className="hover:bg-[#171B24]">
                      <td className="py-2.5 px-4">
                        <select
                          value={row.itemName}
                          onChange={(e) =>
                            setStashEntries((prev) =>
                              prev.map((x) =>
                                x.id === row.id ? { ...x, itemName: e.target.value } : x
                              )
                            )
                          }
                          className="w-full max-w-xs px-2.5 py-1.5 text-xs bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
                        >
                          {itemDropdownOptions.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <input
                          type="number"
                          min={0}
                          value={row.qty}
                          onChange={(e) =>
                            setStashEntries((prev) =>
                              prev.map((x) =>
                                x.id === row.id
                                  ? { ...x, qty: Math.max(0, Number(e.target.value) || 0) }
                                  : x
                              )
                            )
                          }
                          className="w-24 px-2 py-1 text-right font-mono tabular-nums bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#9AA5B8]">
                        {row.found ? formatCurrency(row.unitBase, baseCurrency) : '暂无报价'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#E6EAF2]">
                        {formatCurrency(row.lineBase, baseCurrency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#E4C07A]">
                        {formatCurrency(row.bulkLineBase, baseCurrency)}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setStashEntries((prev) => prev.filter((x) => x.id !== row.id))
                          }
                          className="p-1 text-[#7A859C] hover:text-[#EF4444]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
