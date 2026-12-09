import { useMemo, useState } from 'react';
import { ArrowRight, Check, Copy, Search } from 'lucide-react';
import { scanArbitrageOpportunities } from '../lib/engines';
import type { ArbitragePricingBasis } from '../lib/engines';
import { formatCurrency, UNIT_LABELS } from '../shared/types';
import type { CurrencyRates, CurrencyUnit, MarketItem, MarketPair } from '../shared/types';

const PRICING_BASIS_META: Record<ArbitragePricingBasis, { label: string; color: string }> = {
  real_orderbook: { label: 'Trade2实盘', color: 'text-[#4ADE80]' },
  exchange_pair: { label: '交易所真实对', color: 'text-[#E4C07A]' },
  estimated_spread: { label: '波动率估算', color: 'text-[#7A859C]' },
};

interface ArbitrageRadarProps {
  items: MarketItem[];
  pairs?: MarketPair[];
  rates: CurrencyRates;
  baseCurrency: CurrencyUnit;
  onLoadMock: () => void;
  loading: boolean;
}

export function ArbitrageRadar({
  items,
  pairs = [],
  rates,
  baseCurrency,
  onLoadMock,
  loading,
}: ArbitrageRadarProps) {
  const [capital, setCapital] = useState<number>(baseCurrency === 'divine' ? 10 : 1000);
  const [goldMultiplier, setGoldMultiplier] = useState<number>(1.0);
  const [minLiquidity, setMinLiquidity] = useState<number>(80);
  const [routeFilter, setRouteFilter] = useState<'all' | 'bidirectional' | 'triangular'>('all');
  const [realPairsOnly, setRealPairsOnly] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const opportunities = useMemo(() => {
    const raw = scanArbitrageOpportunities({
      items,
      pairs,
      rates,
      baseCurrency,
      capital: Math.max(1, capital),
      goldMultiplier: Math.max(0.2, goldMultiplier),
      minLiquidity: Math.max(0, minLiquidity),
      realPairsOnly,
    });

    return raw.filter((op) => {
      if (routeFilter !== 'all' && op.type !== routeFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          op.pathLabel.toLowerCase().includes(q) ||
          op.path.some((p) => p.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [
    items,
    pairs,
    rates,
    baseCurrency,
    capital,
    goldMultiplier,
    minLiquidity,
    realPairsOnly,
    routeFilter,
    searchQuery,
  ]);

  const activeOpp =
    opportunities.find((o) => o.id === selectedId) ?? opportunities[0] ?? null;

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  if (!loading && items.length === 0) {
    return (
      <div className="border border-[#252A36] bg-[#13161C] rounded-lg p-12 text-center">
        <h2 className="text-lg font-semibold text-[#E6EAF2]">当前联赛尚无通货行情数据</h2>
        <p className="mt-2 text-sm text-[#8F9AB0] max-w-md mx-auto">
          套利雷达需要实时通货报价以构建跨通货兑换图。你可以点击下方按钮一键载入 PoE2 仿真行情，或通过油猴脚本同步 Trade2 页面挂单。
        </p>
        <button
          type="button"
          onClick={onLoadMock}
          className="mt-6 px-5 py-2.5 text-sm font-semibold rounded-md bg-[#C89B53] text-[#0C0E12] hover:bg-[#D9AF6B] transition-colors whitespace-nowrap"
        >
          载入 PoE2 仿真行情
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Parameters & Summary Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 border border-[#252A36] bg-[#13161C] rounded-lg p-5">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#252A36]">
            <div>
              <h2 className="text-base font-semibold text-[#E6EAF2]">套利扫描参数</h2>
              <p className="text-xs text-[#8F9AB0] mt-0.5">
                优先采用交易所真实跨币交易对（当前已载入 {pairs.length} 组真实交易对）与油猴盘口，其余路径标注波动率估算
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-[#CBD3E1] bg-[#0C0E12] border border-[#252A36] rounded-md cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={realPairsOnly}
                  onChange={(e) => setRealPairsOnly(e.target.checked)}
                />
                仅看真实盘口/交易对
              </label>
              <div className="flex items-center gap-1 p-1 bg-[#0C0E12] border border-[#252A36] rounded-md">
                {(
                  [
                    { id: 'all', label: '全部路径' },
                    { id: 'bidirectional', label: '双向套利' },
                    { id: 'triangular', label: '三角套利' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRouteFilter(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      routeFilter === tab.id
                        ? 'bg-[#212633] text-[#E4C07A]'
                        : 'text-[#8F9AB0] hover:text-[#E6EAF2]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-4">
            <label className="block">
              <span className="block text-xs text-[#8F9AB0] mb-1.5">
                投入资金 ({UNIT_LABELS[baseCurrency].short})
              </span>
              <input
                type="number"
                min={1}
                step={baseCurrency === 'divine' ? 1 : 50}
                value={capital}
                onChange={(e) => setCapital(Number(e.target.value) || 0)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0C0E12] border border-[#252A36] rounded-md text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
              />
            </label>

            <label className="block">
              <span className="block text-xs text-[#8F9AB0] mb-1.5">市集金币税系数</span>
              <input
                type="number"
                min={0.2}
                max={5}
                step={0.1}
                value={goldMultiplier}
                onChange={(e) => setGoldMultiplier(Number(e.target.value) || 1)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0C0E12] border border-[#252A36] rounded-md text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
              />
            </label>

            <label className="block">
              <span className="block text-xs text-[#8F9AB0] mb-1.5">最低流动性 (样本数)</span>
              <input
                type="number"
                min={0}
                step={20}
                value={minLiquidity}
                onChange={(e) => setMinLiquidity(Number(e.target.value) || 0)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0C0E12] border border-[#252A36] rounded-md text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
              />
            </label>

            <label className="block">
              <span className="block text-xs text-[#8F9AB0] mb-1.5">筛选通货名称</span>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6F7B91] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Divine / Chaos..."
                  className="w-full pl-8 pr-3 py-2 text-sm bg-[#0C0E12] border border-[#252A36] rounded-md text-[#E6EAF2] placeholder:text-[#5B657A] focus:outline-none focus:border-[#C89B53]"
                />
              </div>
            </label>
          </div>
        </div>

        {/* Best Path KPI Panel */}
        <div className="lg:col-span-4 border border-[#252A36] bg-[#13161C] rounded-lg p-5 flex flex-col justify-between">
          <div>
            <div className="text-xs text-[#8F9AB0]">当前最优每万金币收益路径</div>
            {activeOpp ? (
              <>
                <div className="mt-2 text-lg font-semibold text-[#E6EAF2] font-mono">
                  {activeOpp.pathLabel}
                </div>
                <div className="mt-1 text-xs text-[#8F9AB0] flex flex-wrap items-center gap-2">
                  <span>{activeOpp.type === 'triangular' ? '三角套利' : '双向做市'}</span>
                  <span aria-hidden="true">·</span>
                  <span className={PRICING_BASIS_META[activeOpp.pricingBasis].color}>
                    {PRICING_BASIS_META[activeOpp.pricingBasis].label}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">流动性 {activeOpp.minLiquidity}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">消耗 {activeOpp.totalGold.toLocaleString()} 金币</span>
                </div>
              </>
            ) : (
              <div className="mt-2 text-sm text-[#8F9AB0]">未命中满足流动性门槛的路径</div>
            )}
          </div>

          {activeOpp && (
            <div className="mt-4 pt-4 border-t border-[#252A36] flex items-end justify-between gap-4">
              <div>
                <div className="text-xs text-[#8F9AB0]">每万金币净收益</div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-[#22C55E]">
                  +{formatCurrency(activeOpp.profitPer10kGold, baseCurrency)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(activeOpp.id, activeOpp.copyRatioText)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-[#C89B53] text-[#0C0E12] hover:bg-[#D9AF6B] transition-colors whitespace-nowrap shrink-0"
              >
                {copiedId === activeOpp.id ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    已复制比例
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    复制最优挂单
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Split: Opportunities Table + Selected Execution Plan */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 border border-[#252A36] bg-[#13161C] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#252A36] flex items-center justify-between">
            <span className="text-sm font-semibold text-[#E6EAF2]">
              可执行套利路径 ({opportunities.length})
            </span>
            <span className="text-xs text-[#8F9AB0]">按每万金币净收益降序</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#252A36] text-xs text-[#8F9AB0] bg-[#101318]">
                  <th className="py-3 px-4 font-medium">套利路径</th>
                  <th className="py-3 px-3 font-medium">类型</th>
                  <th className="py-3 px-3 font-medium text-right">净收益</th>
                  <th className="py-3 px-3 font-medium text-right">ROI</th>
                  <th className="py-3 px-3 font-medium text-right">金币税</th>
                  <th className="py-3 px-3 font-medium text-right">每万金币净收益</th>
                  <th className="py-3 px-4 font-medium text-right">挂单比例</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E232E] text-sm">
                {opportunities.map((op) => {
                  const isSelected = activeOpp?.id === op.id;
                  return (
                    <tr
                      key={op.id}
                      onClick={() => setSelectedId(op.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#1C212D]' : 'hover:bg-[#171B24]'
                      }`}
                    >
                      <td className="py-3 px-4 font-mono text-xs text-[#E6EAF2] whitespace-nowrap">
                        <div>{op.pathLabel}</div>
                        <div className="text-[11px] font-sans mt-0.5 flex items-center gap-1.5">
                          <span className={PRICING_BASIS_META[op.pricingBasis].color}>
                            {PRICING_BASIS_META[op.pricingBasis].label}
                          </span>
                          <span className="text-[#4B5568]" aria-hidden="true">·</span>
                          <span className="text-[#7A859C] tabular-nums">样本 {op.minLiquidity}</span>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-[#9AA5B8] whitespace-nowrap">
                        {op.type === 'triangular' ? '三角' : '双向'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-xs font-medium text-[#22C55E] whitespace-nowrap">
                        +{formatCurrency(op.netProfit, baseCurrency)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-[#CBD3E1] whitespace-nowrap">
                        +{op.roiPct.toFixed(2)}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-[#9AA5B8] whitespace-nowrap">
                        {op.totalGold.toLocaleString()}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-xs font-semibold text-[#E4C07A] whitespace-nowrap">
                        +{formatCurrency(op.profitPer10kGold, baseCurrency)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCopy(op.id, op.copyRatioText);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-[#2E3545] text-[#CBD3E1] hover:border-[#C89B53] hover:text-[#E4C07A] transition-colors"
                        >
                          {copiedId === op.id ? (
                            <>
                              <Check className="w-3 h-3 text-[#22C55E]" />
                              已复制
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              复制
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {opportunities.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-sm text-[#8F9AB0]">
                      暂无满足条件的套利路径，请尝试降低最低流动性门槛或清空搜索关键词。
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Execution Step Breakdown */}
        <div className="lg:col-span-4 border border-[#252A36] bg-[#13161C] rounded-lg p-5">
          <h3 className="text-sm font-semibold text-[#E6EAF2]">分步挂单执行方案</h3>
          {activeOpp ? (
            <div className="mt-4 space-y-4">
              <div className="text-xs text-[#8F9AB0] flex items-center justify-between pb-3 border-b border-[#252A36]">
                <span>起始本金: {formatCurrency(activeOpp.capitalIn, baseCurrency)}</span>
                <span className="text-[#22C55E] font-mono tabular-nums">
                  预计回收 {formatCurrency(activeOpp.grossOut, baseCurrency)}
                </span>
              </div>

              <div className="space-y-3">
                {activeOpp.hops.map((hop, idx) => (
                  <div
                    key={`${activeOpp.id}-${idx}`}
                    className="pb-3 border-b border-[#1E232E] last:border-b-0 last:pb-0"
                  >
                    <div className="flex items-center justify-between text-xs text-[#8F9AB0]">
                      <span>步骤 0{idx + 1}</span>
                      <span className="font-mono tabular-nums">
                        手续费约 {hop.goldCost.toLocaleString()} Gold
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-sm font-medium text-[#E6EAF2]">
                      <span>{hop.from}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#C89B53] shrink-0" />
                      <span>{hop.to}</span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className="text-[#E4C07A]">{hop.ratioLabel}</span>
                      <span className="text-[#9AA5B8]">
                        {hop.amountIn.toFixed(2)} → {hop.amountOut.toFixed(2)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-2">
                <div className="text-xs text-[#8F9AB0] mb-1.5">一键复制文本预览</div>
                <div className="p-2.5 rounded bg-[#0C0E12] border border-[#252A36] font-mono text-xs text-[#CBD3E1] break-all">
                  {activeOpp.copyRatioText}
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-xs text-[#8F9AB0]">选择左侧任意路径以查看分步挂单比例与金币税拆解。</p>
          )}
        </div>
      </div>
    </div>
  );
}
