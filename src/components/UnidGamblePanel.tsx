import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, RotateCcw } from 'lucide-react';
import {
  evaluateUnidGamble,
  resolveUnidPresetReference,
  UNID_GAMBLE_PRESETS,
} from '../lib/engines';
import type { GambleOutcomeTier } from '../lib/engines';
import { buildTrade2SearchUrl, normalizeTrade2LeagueName } from '../lib/poe2Tools';
import {
  convertPrice,
  formatCurrency,
  formatPriceSource,
  PRICE_CONFIDENCE_LABELS,
  UNIT_LABELS,
} from '../shared/types';
import type { CurrencyRates, CurrencyUnit, MarketItem } from '../shared/types';

interface UnidGamblePanelProps {
  league: string;
  items: MarketItem[];
  rates: CurrencyRates;
  baseCurrency: CurrencyUnit;
  initialPresetId?: string;
}

const FRICTION_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: '0% 纯数学期望' },
  { value: 5, label: '5% 快速脱手' },
  { value: 10, label: '10% 滞销折价' },
];

function formatSecondaryEquivalent(
  valueInBase: number,
  baseCurrency: CurrencyUnit,
  rates: CurrencyRates
): string {
  const secondaryUnit: CurrencyUnit = baseCurrency === 'divine' ? 'exalted' : 'divine';
  const converted = convertPrice(valueInBase, baseCurrency, secondaryUnit, rates);
  return `≈ ${formatCurrency(converted, secondaryUnit)}`;
}

export function UnidGamblePanel({
  league,
  items,
  rates,
  baseCurrency,
  initialPresetId,
}: UnidGamblePanelProps) {
  const [selectedId, setSelectedId] = useState<string>(
    initialPresetId && UNID_GAMBLE_PRESETS.some((p) => p.id === initialPresetId)
      ? initialPresetId
      : UNID_GAMBLE_PRESETS[0].id
  );
  // Store user's custom UnID override in Divines so switching baseCurrency never corrupts values
  const [customUnidDiv, setCustomUnidDiv] = useState<number | null>(null);
  const [unidDraft, setUnidDraft] = useState<string>('');
  const [sellingFrictionPct, setSellingFrictionPct] = useState<number>(0);
  const [outcomes, setOutcomes] = useState<GambleOutcomeTier[]>(() =>
    UNID_GAMBLE_PRESETS[0].outcomes.map((o) => ({ ...o }))
  );

  useEffect(() => {
    if (initialPresetId && UNID_GAMBLE_PRESETS.some((p) => p.id === initialPresetId)) {
      setSelectedId(initialPresetId);
    }
  }, [initialPresetId]);

  const preset = useMemo(
    () => UNID_GAMBLE_PRESETS.find((p) => p.id === selectedId) ?? UNID_GAMBLE_PRESETS[0],
    [selectedId]
  );

  const resolvedByPresetId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof resolveUnidPresetReference>>();
    for (const p of UNID_GAMBLE_PRESETS) {
      map.set(p.id, resolveUnidPresetReference(p, items, rates, baseCurrency));
    }
    return map;
  }, [items, rates, baseCurrency]);

  const resolvedUnid = resolvedByPresetId.get(preset.id) ??
    resolveUnidPresetReference(preset, items, rates, baseCurrency);

  useEffect(() => {
    setOutcomes(preset.outcomes.map((o) => ({ ...o })));
    setCustomUnidDiv(null);
    setUnidDraft('');
  }, [preset]);

  // Keep visible input formatted cleanly whenever currency switches
  useEffect(() => {
    if (customUnidDiv !== null) {
      const inBase = convertPrice(customUnidDiv, 'divine', baseCurrency, rates);
      setUnidDraft(inBase.toFixed(baseCurrency === 'divine' ? 2 : 1));
    } else {
      setUnidDraft('');
    }
  }, [baseCurrency, customUnidDiv, rates]);

  const effectiveUnidPrice = useMemo(() => {
    if (customUnidDiv !== null && Number.isFinite(customUnidDiv) && customUnidDiv > 0) {
      return convertPrice(customUnidDiv, 'divine', baseCurrency, rates);
    }
    return resolvedUnid.unitPrice;
  }, [customUnidDiv, resolvedUnid.unitPrice, baseCurrency, rates]);

  const evalRes = useMemo(
    () =>
      evaluateUnidGamble({
        unidPrice: effectiveUnidPrice,
        outcomes,
        rates,
        baseCurrency,
        apiFloorDiv: resolvedUnid.apiFloorDiv,
        fromMarket: resolvedUnid.fromMarket,
        sellingFrictionPct,
      }),
    [
      effectiveUnidPrice,
      outcomes,
      rates,
      baseCurrency,
      resolvedUnid.apiFloorDiv,
      resolvedUnid.fromMarket,
      sellingFrictionPct,
    ]
  );

  const handleUnidInputChange = (raw: string) => {
    setUnidDraft(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      setCustomUnidDiv(null);
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed > 0) {
      setCustomUnidDiv(convertPrice(parsed, baseCurrency, 'divine', rates));
    }
  };

  const handleUpdateOutcome = (id: string, patch: Partial<GambleOutcomeTier>) => {
    setOutcomes((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  };

  const handleUpdateTierPriceInBase = (id: string, rawVal: string) => {
    const parsed = Number(rawVal);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const priceDiv = convertPrice(parsed, baseCurrency, 'divine', rates);
    handleUpdateOutcome(id, { customPriceDiv: priceDiv });
  };

  const handleReset = () => {
    setOutcomes(preset.outcomes.map((o) => ({ ...o })));
    setCustomUnidDiv(null);
    setUnidDraft('');
    setSellingFrictionPct(0);
  };

  const displayLeague = normalizeTrade2LeagueName(league);
  const unidTradeUrl = buildTrade2SearchUrl(league, {
    term: preset.itemName,
    unidentified: true,
    rarity: 'unique',
    tradeStatus: 'securable',
  });
  const idTradeUrl = buildTrade2SearchUrl(league, {
    term: preset.itemName,
    rarity: 'unique',
    tradeStatus: 'securable',
  });

  // Visual bar scale across Floor, P50 Median, UnID Direct Sell, and ID EV
  const barScaleMax = Math.max(
    evalRes.unidPrice,
    evalRes.identifiedEv,
    evalRes.medianPrice,
    evalRes.floorPrice,
    0.01
  ) * 1.12;
  const pctWidth = (val: number) => `${Math.max(2, Math.min(100, (val / barScaleMax) * 100))}%`;

  const unidSourceLabel =
    customUnidDiv !== null
      ? '已手动填入实价'
      : resolvedUnid.unidPriceBasis === 'manual'
        ? '已采用手动/Trade2 校准'
        : resolvedUnid.unidPriceBasis === 'live_scaled'
          ? `${formatPriceSource(resolvedUnid.priceSource)} 底价换算`
          : '神圣参考锚点 (建议查 Trade2 校准)';

  return (
    <div className="space-y-5">
      {/* Top Item Selector with Inline Reference Prices */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {UNID_GAMBLE_PRESETS.map((p) => {
            const ref = resolvedByPresetId.get(p.id);
            const isSelected = selectedId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedId(p.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 ${
                  isSelected
                    ? 'border-[#C89B53] bg-[#C89B53]/12 text-[#E4C07A]'
                    : 'border-[#252A36] bg-[#13161C] text-[#9AA5B8] hover:text-[#E6EAF2]'
                }`}
              >
                <span>{p.zhName}</span>
                {ref && (
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      isSelected ? 'text-[#E4C07A]/90' : 'text-[#6F7B91]'
                    }`}
                  >
                    {formatCurrency(ref.unitPrice, baseCurrency)}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-[#252A36] bg-[#13161C] text-[#9AA5B8] hover:text-[#E6EAF2] whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          恢复默认档位
        </button>
      </div>

      {/* Hero 4-Column Side-by-Side Price Comparison Strip */}
      <div className="rounded-lg border border-[#252A36] bg-[#13161C] divide-y md:divide-y-0 md:divide-x divide-[#1E232E] grid grid-cols-1 md:grid-cols-4">
        {/* Col 1: Unidentified Direct Sell Price */}
        <div className="p-4 space-y-1">
          <div className="text-xs text-[#8F9AB0]">未鉴定直卖价 (UnID)</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-[#E4C07A]">
            {formatCurrency(evalRes.unidPrice, baseCurrency)}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#7D889E]">
            {formatSecondaryEquivalent(evalRes.unidPrice, baseCurrency, rates)}
          </div>
          <div className="text-[11px] text-[#8F9AB0] pt-0.5 truncate">{unidSourceLabel}</div>
        </div>

        {/* Col 2: Identified Weighted EV */}
        <div className="p-4 space-y-1">
          <div className="text-xs text-[#8F9AB0]">
            已鉴定加权期望 (ID EV{sellingFrictionPct > 0 ? ` · 含${sellingFrictionPct}%折价` : ''})
          </div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-[#E6EAF2]">
            {formatCurrency(evalRes.identifiedEv, baseCurrency)}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#7D889E]">
            {formatSecondaryEquivalent(evalRes.identifiedEv, baseCurrency, rates)}
          </div>
          <div
            className={`text-[11px] font-mono font-semibold tabular-nums pt-0.5 ${
              evalRes.evDelta >= 0 ? 'text-[#4ADE80]' : 'text-[#F87171]'
            }`}
          >
            对比直卖：{evalRes.evDelta >= 0 ? '+' : ''}
            {formatCurrency(evalRes.evDelta, baseCurrency)} ({evalRes.evDeltaPct >= 0 ? '+' : ''}
            {evalRes.evDeltaPct.toFixed(1)}%)
          </div>
        </div>

        {/* Col 3: Breakeven UnID Threshold */}
        <div className="p-4 space-y-1">
          <div className="text-xs text-[#8F9AB0]">盈亏平衡未鉴定价</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-[#E6EAF2]">
            {formatCurrency(evalRes.breakevenUnidPrice, baseCurrency)}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#7D889E]">
            {formatSecondaryEquivalent(evalRes.breakevenUnidPrice, baseCurrency, rates)}
          </div>
          <div className="text-[11px] text-[#9AA5B8] pt-0.5">
            直卖高于此价直接卖 · 低于此价期望为正
          </div>
        </div>

        {/* Col 4: Identified Floor · Median (P50) · Jackpot Range */}
        <div className="p-4 space-y-1.5">
          <div className="text-xs text-[#8F9AB0]">已鉴定实价区间与中位数</div>
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-[#7D889E]">废Roll 底价</span>
            <span className="font-mono font-medium tabular-nums text-[#FCA5A5]">
              {formatCurrency(evalRes.floorPrice, baseCurrency)}
            </span>
          </div>
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-[#7D889E]">中位数 (P50常见)</span>
            <span className="font-mono font-semibold tabular-nums text-[#F59E0B]">
              {formatCurrency(evalRes.medianPrice, baseCurrency)}
            </span>
          </div>
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-[#7D889E]">顶级毕业上限</span>
            <span className="font-mono font-medium tabular-nums text-[#4ADE80]">
              {formatCurrency(evalRes.jackpotPrice, baseCurrency)}
            </span>
          </div>
        </div>
      </div>

      {/* Main Split: Controls & Risk Analysis + Independent Roll Tier Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Input Calibration, Visual Comparison Bar, Verdict & Batch Risk */}
        <div className="lg:col-span-4 rounded-lg border border-[#252A36] bg-[#13161C] p-5 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-[#E6EAF2]">
              {preset.zhName} · {preset.itemName}
            </h3>
            <p className="text-xs text-[#8F9AB0] mt-1">
              来源：{preset.bossSource} ·{' '}
              {preset.dropsCorrupted ? '掉落即腐化 (不可神圣)' : '非腐化掉落'} ·{' '}
              <span className={resolvedUnid.fromMarket ? 'text-[#4ADE80]' : 'text-[#F59E0B]'}>
                {formatPriceSource(resolvedUnid.priceSource)}
              </span>{' '}
              · {PRICE_CONFIDENCE_LABELS[resolvedUnid.confidence]}
            </p>
            <p className="text-xs text-[#9AA5B8] mt-2 leading-relaxed">{preset.note}</p>
          </div>

          {/* Independent UnID Input */}
          <div className="pt-3 border-t border-[#1E232E] space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs text-[#8F9AB0]">
                未鉴定直卖实价 ({UNIT_LABELS[baseCurrency].short})
              </label>
              {customUnidDiv !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomUnidDiv(null);
                    setUnidDraft('');
                  }}
                  className="text-[11px] text-[#E4C07A] hover:underline"
                >
                  恢复参考价
                </button>
              )}
            </div>
            <input
              type="number"
              min="0.01"
              step="any"
              value={unidDraft}
              onChange={(e) => handleUnidInputChange(e.target.value)}
              placeholder={`当前参考 ${resolvedUnid.unitPrice.toFixed(baseCurrency === 'divine' ? 2 : 1)} ${UNIT_LABELS[baseCurrency].short}`}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0C0E12] border border-[#2A3040] rounded-md text-[#E6EAF2] placeholder:text-[#6F7B91] focus:outline-none focus:border-[#C89B53]"
            />
            <p className="text-[11px] text-[#7D889E] leading-relaxed">
              修改未鉴定价不会联动篡改右侧成品档位价，可直接验证当前市价下应该直卖还是自鉴。
            </p>
            {resolvedUnid.floorCollapsed && (
              <p className="text-[11px] text-[#F59E0B] leading-relaxed">
                API 收录价为已鉴定废Roll底价 ({formatCurrency(resolvedUnid.apiFloorPrice, baseCurrency)})，已自动用于最低档位计算；未鉴定价请按 Trade2 即时买断实价校准。
              </p>
            )}

            {/* Trade2 Instant Buyout Links targeting current league */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs pt-1">
              <a
                href={unidTradeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#E4C07A] hover:underline whitespace-nowrap"
              >
                查未鉴定即买价
                <ExternalLink className="w-3 h-3" />
              </a>
              <span className="text-[#3C4458]">·</span>
              <a
                href={idTradeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#9AA5B8] hover:text-[#E6EAF2] whitespace-nowrap"
              >
                查已鉴定即买价
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <div className="text-[11px] text-[#6F7B91]">
              跳转目标：{displayLeague} · Instant Buyout (securable)
            </div>
          </div>

          {/* Selling Friction Selector */}
          <div className="pt-3 border-t border-[#1E232E] space-y-2">
            <div className="text-xs text-[#8F9AB0]">已鉴定成品变现折价 (流动性摩擦)</div>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#0C0E12] border border-[#1E232E] rounded-md">
              {FRICTION_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setSellingFrictionPct(opt.value)}
                  className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    sellingFrictionPct === opt.value
                      ? 'bg-[#1D222E] text-[#E4C07A]'
                      : 'text-[#8F9AB0] hover:text-[#E6EAF2]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Visual Price Scale Comparison */}
          <div className="pt-3 border-t border-[#1E232E] space-y-2.5">
            <div className="text-xs text-[#8F9AB0]">直观价位标尺</div>
            <div className="space-y-2 text-[11px]">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-[#9AA5B8]">未鉴定直卖价</span>
                  <span className="font-mono tabular-nums text-[#E4C07A]">
                    {formatCurrency(evalRes.unidPrice, baseCurrency)}
                  </span>
                </div>
                <div className="h-2 bg-[#0C0E12] rounded overflow-hidden">
                  <div
                    className="h-full bg-[#C89B53]"
                    style={{ width: pctWidth(evalRes.unidPrice) }}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-[#9AA5B8]">已鉴定加权期望 (ID EV)</span>
                  <span
                    className={`font-mono tabular-nums ${
                      evalRes.evDelta >= 0 ? 'text-[#4ADE80]' : 'text-[#F87171]'
                    }`}
                  >
                    {formatCurrency(evalRes.identifiedEv, baseCurrency)}
                  </span>
                </div>
                <div className="h-2 bg-[#0C0E12] rounded overflow-hidden">
                  <div
                    className={`h-full ${evalRes.evDelta >= 0 ? 'bg-[#22C55E]' : 'bg-[#EF4444]'}`}
                    style={{ width: pctWidth(evalRes.identifiedEv) }}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-[#9AA5B8]">已鉴定中位数 (50% 常见到手)</span>
                  <span className="font-mono tabular-nums text-[#F59E0B]">
                    {formatCurrency(evalRes.medianPrice, baseCurrency)}
                  </span>
                </div>
                <div className="h-2 bg-[#0C0E12] rounded overflow-hidden">
                  <div
                    className="h-full bg-[#F59E0B]/80"
                    style={{ width: pctWidth(evalRes.medianPrice) }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Decision Verdict */}
          <div
            className={`px-3 py-2.5 rounded-md border text-xs leading-relaxed ${
              evalRes.verdict === 'identify'
                ? 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#86EFAC]'
                : evalRes.verdict === 'sell_unid'
                  ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
                  : 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#FCD34D]'
            }`}
          >
            {evalRes.verdict === 'identify'
              ? `正期望自鉴（+${evalRes.evDeltaPct.toFixed(1)}%）：未鉴定价低于盈亏平衡线 ${formatCurrency(evalRes.breakevenUnidPrice, baseCurrency)}。但单件有 ${evalRes.lossProbPct.toFixed(0)}% 概率亏本，且顶档贡献 ${evalRes.topTierEvSharePct.toFixed(0)}% 期望，建议批量操作。`
              : evalRes.verdict === 'sell_unid'
                ? `建议直接未鉴定出售！未鉴定实价高于保本线 ${formatCurrency(evalRes.breakevenUnidPrice, baseCurrency)}，自鉴长期期望亏损 ${Math.abs(evalRes.evDeltaPct).toFixed(1)}%，件数越多亏本概率越高。`
                : `期望基本持平（偏差 ${evalRes.evDeltaPct >= 0 ? '+' : ''}${evalRes.evDeltaPct.toFixed(1)}%）：单件中位数仅 ${formatCurrency(evalRes.medianPrice, baseCurrency)}，求稳直接卖未鉴定，博上限可自鉴。`}
          </div>
        </div>

        {/* Right: Independent Roll Outcome Table + Formula Proof + Batch Risk */}
        <div className="lg:col-span-8 space-y-5">
          <div className="rounded-lg border border-[#252A36] bg-[#13161C] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E232E] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold text-[#E6EAF2]">
                  已鉴定各档成品市价与独立期望拆解
                </h4>
                <p className="text-xs text-[#8F9AB0] mt-0.5">
                  各档价格与未鉴定价完全独立；最低档自动接入 API 废Roll底价，任意档位可直接填入 Trade2 实价。
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-[#9AA5B8]">
                概率和: {evalRes.totalProbPct.toFixed(1)}%
                {Math.abs(evalRes.totalProbPct - 100) > 0.1 ? ' (已自动归一化)' : ''}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#1E232E] text-[11px] text-[#7D889E] font-medium">
                    <th className="py-2.5 px-4">词缀 / Roll 档位</th>
                    <th className="py-2.5 px-3 text-right">命中概率 %</th>
                    <th className="py-2.5 px-3 text-right">
                      该档成品价 ({UNIT_LABELS[baseCurrency].short})
                    </th>
                    <th className="py-2.5 px-3 text-right">单件相对未鉴定盈亏</th>
                    <th className="py-2.5 px-4 text-right">期望贡献 / 占比</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A1F29] text-xs">
                  {outcomes.map((o, idx) => {
                    const tier = evalRes.tiers[idx];
                    const inputDisplayVal = Number(
                      tier.grossPrice.toFixed(
                        baseCurrency === 'divine' ? (tier.grossPrice < 0.1 ? 3 : 2) : 1
                      )
                    );
                    const sourceNote =
                      tier.priceSource === 'manual'
                        ? '已手动校准'
                        : tier.priceSource === 'api_floor'
                          ? 'API 实时底价'
                          : '神圣参考锚点';
                    return (
                      <tr key={o.id} className="hover:bg-[#171B24] transition-colors">
                        <td className="py-3 px-4 font-medium text-[#E6EAF2]">
                          <div>{o.label}</div>
                          <div className="text-[11px] text-[#7D889E] mt-0.5">
                            {sourceNote} ·{' '}
                            <span
                              className={tier.isLossVsUnid ? 'text-[#FCA5A5]' : 'text-[#86EFAC]'}
                            >
                              {tier.isLossVsUnid ? '低于未鉴定价' : '跑赢未鉴定价'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right align-top">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.5"
                            value={o.probPct}
                            onChange={(e) =>
                              handleUpdateOutcome(o.id, {
                                probPct: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-20 px-2 py-1 text-right font-mono tabular-nums bg-[#0C0E12] border border-[#2A3040] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
                          />
                          {Math.abs(evalRes.totalProbPct - 100) > 0.1 && (
                            <div className="text-[10px] font-mono tabular-nums text-[#6F7B91] mt-1">
                              归一 {tier.probPct.toFixed(1)}%
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right align-top">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={inputDisplayVal}
                            onChange={(e) => handleUpdateTierPriceInBase(o.id, e.target.value)}
                            className="w-24 px-2 py-1 text-right font-mono tabular-nums bg-[#0C0E12] border border-[#2A3040] rounded text-[#E4C07A] focus:outline-none focus:border-[#C89B53]"
                          />
                          <div className="text-[10px] font-mono tabular-nums text-[#6F7B91] mt-1">
                            {formatSecondaryEquivalent(tier.grossPrice, baseCurrency, rates)}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums align-top">
                          <div
                            className={`font-semibold ${
                              tier.deltaVsUnid >= 0 ? 'text-[#4ADE80]' : 'text-[#F87171]'
                            }`}
                          >
                            {tier.deltaVsUnid >= 0 ? '+' : ''}
                            {formatCurrency(tier.deltaVsUnid, baseCurrency)}
                          </div>
                          {sellingFrictionPct > 0 && (
                            <div className="text-[10px] text-[#6F7B91] mt-0.5">
                              折后 {formatCurrency(tier.netPrice, baseCurrency)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums align-top">
                          <div
                            className={`font-semibold ${
                              tier.isLossVsUnid ? 'text-[#9AA5B8]' : 'text-[#4ADE80]'
                            }`}
                          >
                            {formatCurrency(tier.contribution, baseCurrency)}
                          </div>
                          <div className="text-[10px] text-[#7D889E] mt-0.5">
                            占期望 {tier.evSharePct.toFixed(1)}%
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[#252A36] bg-[#0F1218] text-xs">
                    <td colSpan={3} className="py-3 px-4 text-[#9AA5B8]">
                      <div>
                        期望算式：ID EV ={' '}
                        <span className="font-mono text-[#CBD5E1]">
                          {evalRes.tiers
                            .map((t) => formatCurrency(t.contribution, baseCurrency))
                            .join(' + ')}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#6F7B91] mt-0.5">
                        单件标准差 σ = {formatCurrency(evalRes.stdDev, baseCurrency)} · 赢面{' '}
                        {evalRes.winProbPct.toFixed(1)}% / 亏本面 {evalRes.lossProbPct.toFixed(1)}%
                      </div>
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono font-semibold tabular-nums ${
                        evalRes.evDelta >= 0 ? 'text-[#4ADE80]' : 'text-[#F87171]'
                      }`}
                    >
                      {evalRes.evDelta >= 0 ? '+' : ''}
                      {formatCurrency(evalRes.evDelta, baseCurrency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[#E6EAF2]">
                      {formatCurrency(evalRes.identifiedEv, baseCurrency)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Multi-Piece Batch Variance Table (1 / 5 / 10 / 25 Pieces) */}
          <div className="rounded-lg border border-[#252A36] bg-[#13161C] overflow-hidden">
            <div className="px-5 py-3 border-b border-[#1E232E] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold text-[#E6EAF2]">
                  批量自鉴风险模拟 (2,000 次蒙特卡洛)
                </h4>
                <p className="text-xs text-[#8F9AB0] mt-0.5">
                  负期望时件数越多越容易亏本；正期望时需足够资金量平滑极端方差。
                </p>
              </div>
              <span className="text-xs text-[#7D889E] font-mono tabular-nums">
                顶档期望占比 {evalRes.topTierEvSharePct.toFixed(1)}%
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#1E232E] text-[11px] text-[#7D889E] font-medium">
                    <th className="py-2.5 px-4">批量件数</th>
                    <th className="py-2.5 px-3 text-right">总投入 (未鉴定成本)</th>
                    <th className="py-2.5 px-3 text-right">总计亏本概率</th>
                    <th className="py-2.5 px-3 text-right">黑脸 P10 净盈亏</th>
                    <th className="py-2.5 px-3 text-right">中位数 P50 净盈亏</th>
                    <th className="py-2.5 px-4 text-right">欧皇 P90 净盈亏</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A1F29] text-xs font-mono tabular-nums">
                  {evalRes.batchRisks.map((b) => (
                    <tr key={b.count} className="hover:bg-[#171B24]">
                      <td className="py-2.5 px-4 font-sans font-medium text-[#E6EAF2]">
                        连鉴 {b.count} 件
                      </td>
                      <td className="py-2.5 px-3 text-right text-[#9AA5B8]">
                        {formatCurrency(evalRes.unidPrice * b.count, baseCurrency)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-semibold ${
                          b.lossProbPct >= 65
                            ? 'text-[#F87171]'
                            : b.lossProbPct >= 45
                              ? 'text-[#F59E0B]'
                              : 'text-[#4ADE80]'
                        }`}
                      >
                        {b.lossProbPct.toFixed(1)}%
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right ${
                          b.p10Net >= 0 ? 'text-[#4ADE80]' : 'text-[#FCA5A5]'
                        }`}
                      >
                        {b.p10Net >= 0 ? '+' : ''}
                        {formatCurrency(b.p10Net, baseCurrency)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-semibold ${
                          b.p50Net >= 0 ? 'text-[#4ADE80]' : 'text-[#F87171]'
                        }`}
                      >
                        {b.p50Net >= 0 ? '+' : ''}
                        {formatCurrency(b.p50Net, baseCurrency)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right ${
                          b.p90Net >= 0 ? 'text-[#4ADE80]' : 'text-[#FCA5A5]'
                        }`}
                      >
                        {b.p90Net >= 0 ? '+' : ''}
                        {formatCurrency(b.p90Net, baseCurrency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
