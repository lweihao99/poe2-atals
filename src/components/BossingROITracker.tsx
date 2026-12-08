import { useMemo, useState } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { evaluateBossingRoster, PINNACLE_BOSSES } from '../lib/engines';
import type { BossEncounterConfig } from '../lib/engines';
import { formatCurrency, UNIT_LABELS } from '../shared/types';
import type { CurrencyRates, CurrencyUnit, MarketItem } from '../shared/types';

interface BossingROITrackerProps {
  items: MarketItem[];
  rates: CurrencyRates;
  baseCurrency: CurrencyUnit;
  onLoadMock: () => void;
  loading: boolean;
}

export function BossingROITracker({
  items,
  rates,
  baseCurrency,
  onLoadMock,
  loading,
}: BossingROITrackerProps) {
  const [bosses, setBosses] = useState<BossEncounterConfig[]>(() =>
    structuredClone(PINNACLE_BOSSES)
  );
  const [extraCostMultiplier, setExtraCostMultiplier] = useState<number>(1.0);
  const [selectedBossId, setSelectedBossId] = useState<string>(PINNACLE_BOSSES[0].id);

  const evaluated = useMemo(
    () =>
      evaluateBossingRoster({
        bosses,
        items,
        rates,
        baseCurrency,
        extraCostMultiplier,
      }),
    [bosses, items, rates, baseCurrency, extraCostMultiplier]
  );

  const negativeBosses = evaluated.filter((b) => b.isNegativeEv);
  const bestHourly = [...evaluated].sort((a, b) => b.hourlyProfit - a.hourlyProfit)[0] ?? null;
  const activeBoss = evaluated.find((b) => b.config.id === selectedBossId) ?? evaluated[0] ?? null;

  const chartData = evaluated.map((e) => ({
    name: e.config.name.replace(/\s.*/, ''),
    门票成本: Number(e.ticketCost.toFixed(2)),
    期望产出: Number(e.expectedGross.toFixed(2)),
  }));

  const updateBossMinutes = (bossId: string, minutes: number) => {
    setBosses((prev) =>
      prev.map((b) =>
        b.id === bossId ? { ...b, avgMinutesPerRun: Math.max(0.5, minutes) } : b
      )
    );
  };

  const updateDropRate = (bossId: string, itemName: string, ratePct: number) => {
    setBosses((prev) =>
      prev.map((b) =>
        b.id === bossId
          ? {
              ...b,
              drops: b.drops.map((d) =>
                d.itemName === itemName
                  ? { ...d, dropRatePct: Math.max(0, Math.min(100, ratePct)) }
                  : d
              ),
            }
          : b
      )
    );
  };

  const resetDefaults = () => {
    setBosses(structuredClone(PINNACLE_BOSSES));
    setExtraCostMultiplier(1.0);
  };

  if (!loading && items.length === 0) {
    return (
      <div className="border border-[#252A36] bg-[#13161C] rounded-lg p-12 text-center">
        <h2 className="text-lg font-semibold text-[#E6EAF2]">尚无门票与 Boss 掉落行情</h2>
        <p className="mt-2 text-sm text-[#8F9AB0] max-w-md mx-auto">
          巅峰 Boss 收益追踪依赖实时门票碎片价与暗金掉落价。请先一键载入 PoE2 仿真行情或使用油猴脚本同步市集数据。
        </p>
        <button
          type="button"
          onClick={onLoadMock}
          className="mt-6 px-5 py-2.5 text-sm font-semibold rounded-md bg-[#C89B53] text-[#0C0E12] hover:bg-[#D9AF6B] transition-colors"
        >
          载入 PoE2 仿真行情
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Negative EV Red Warning Banner */}
      {negativeBosses.length > 0 && (
        <div className="border border-[#EF4444]/50 bg-[#EF4444]/10 rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-[#EF4444] shrink-0" />
            <div>
              <div className="text-sm font-semibold text-[#FCA5A5]">
                门票倒挂亏损预警：当前有 {negativeBosses.length} 个巅峰 Boss 单把期望转负
              </div>
              <div className="text-xs text-[#F87171]/90 mt-0.5">
                {negativeBosses
                  .map(
                    (b) =>
                      `${b.config.name} (单把 ${formatCurrency(b.expectedNet, baseCurrency)} / ROI ${b.roiPct.toFixed(1)}%)`
                  )
                  .join(' · ')}
              </div>
            </div>
          </div>
          <span className="text-xs font-mono text-[#FCA5A5] shrink-0">
            建议暂缓买票入场或转为出售门票
          </span>
        </div>
      )}

      {/* Top Controls & Best Hourly Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 border border-[#252A36] bg-[#13161C] rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#E6EAF2]">巅峰 Boss 收益参数</h2>
            <p className="text-xs text-[#8F9AB0] mt-0.5">
              自动联动实时门票与专属暗金市价，支持自定义单把通关耗时与掉率权重
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-xs text-[#8F9AB0]">
              <span>翻车/额外成本系数</span>
              <input
                type="number"
                min={1}
                max={2}
                step={0.05}
                value={extraCostMultiplier}
                onChange={(e) => setExtraCostMultiplier(Math.max(1, Number(e.target.value) || 1))}
                className="w-20 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
              />
            </label>

            <button
              type="button"
              onClick={resetDefaults}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded border border-[#2E3545] text-[#CBD3E1] hover:border-[#C89B53] hover:text-[#E4C07A] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              重置默认权重
            </button>
          </div>
        </div>

        <div className="lg:col-span-4 border border-[#252A36] bg-[#13161C] rounded-lg p-5">
          <div className="text-xs text-[#8F9AB0]">当前最高期望时薪 Boss</div>
          {bestHourly && (
            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <div className="text-lg font-semibold text-[#E6EAF2] truncate">
                {bestHourly.config.name}
              </div>
              <div
                className={`text-xl font-semibold font-mono tabular-nums shrink-0 ${
                  bestHourly.isNegativeEv ? 'text-[#EF4444]' : 'text-[#22C55E]'
                }`}
              >
                {bestHourly.hourlyProfit >= 0 ? '+' : ''}
                {formatCurrency(bestHourly.hourlyProfit, baseCurrency)}/h
              </div>
            </div>
          )}
          {bestHourly && (
            <div className="mt-1 text-xs text-[#8F9AB0] font-mono tabular-nums">
              {bestHourly.runsPerHour.toFixed(1)} 把/时 · ROI {bestHourly.roiPct >= 0 ? '+' : ''}
              {bestHourly.roiPct.toFixed(1)}%
            </div>
          )}
        </div>
      </div>

      {/* Boss Table */}
      <div className="border border-[#252A36] bg-[#13161C] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#252A36] flex items-center justify-between">
          <span className="text-sm font-semibold text-[#E6EAF2]">巅峰 Boss 门票与产出总览</span>
          <span className="text-xs text-[#8F9AB0]">点击任意行查看掉落池明细与调整掉率</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#252A36] text-xs text-[#8F9AB0] bg-[#101318]">
                <th className="py-3 px-4 font-medium">巅峰首领</th>
                <th className="py-3 px-3 font-medium text-right">单把耗时</th>
                <th className="py-3 px-3 font-medium text-right">门票总成本</th>
                <th className="py-3 px-3 font-medium text-right">期望总产出</th>
                <th className="py-3 px-3 font-medium text-right">单把期望净利</th>
                <th className="py-3 px-3 font-medium text-right">ROI</th>
                <th className="py-3 px-3 font-medium text-right">预估时薪</th>
                <th className="py-3 px-4 font-medium text-right">状态 / 回本门槛</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E232E] text-sm">
              {evaluated.map((row) => {
                const isSelected = activeBoss?.config.id === row.config.id;
                return (
                  <tr
                    key={row.config.id}
                    onClick={() => setSelectedBossId(row.config.id)}
                    className={`cursor-pointer transition-colors ${
                      row.isNegativeEv
                        ? isSelected
                          ? 'bg-[#EF4444]/15'
                          : 'bg-[#EF4444]/6 hover:bg-[#EF4444]/12'
                        : isSelected
                          ? 'bg-[#1C212D]'
                          : 'hover:bg-[#171B24]'
                    }`}
                  >
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-medium text-[#E6EAF2]">{row.config.name}</div>
                      <div className="text-xs text-[#7A859C]">{row.config.enName}</div>
                    </td>
                    <td
                      className="py-3 px-3 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="number"
                        min={0.5}
                        step={0.5}
                        value={row.config.avgMinutesPerRun}
                        onChange={(e) =>
                          updateBossMinutes(row.config.id, Number(e.target.value) || 1)
                        }
                        className="w-16 px-2 py-1 text-right text-xs font-mono tabular-nums bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
                      />
                      <span className="ml-1 text-xs text-[#7A859C]">分</span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-[#CBD3E1] whitespace-nowrap">
                      {formatCurrency(row.ticketCost, baseCurrency)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-[#E6EAF2] whitespace-nowrap">
                      {formatCurrency(row.expectedGross, baseCurrency)}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono tabular-nums text-xs font-semibold whitespace-nowrap ${
                        row.isNegativeEv ? 'text-[#EF4444]' : 'text-[#22C55E]'
                      }`}
                    >
                      {row.expectedNet >= 0 ? '+' : ''}
                      {formatCurrency(row.expectedNet, baseCurrency)}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono tabular-nums text-xs whitespace-nowrap ${
                        row.isNegativeEv ? 'text-[#EF4444]' : 'text-[#22C55E]'
                      }`}
                    >
                      {row.roiPct >= 0 ? '+' : ''}
                      {row.roiPct.toFixed(1)}%
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono tabular-nums text-xs font-medium whitespace-nowrap ${
                        row.isNegativeEv ? 'text-[#EF4444]' : 'text-[#E4C07A]'
                      }`}
                    >
                      {row.hourlyProfit >= 0 ? '+' : ''}
                      {formatCurrency(row.hourlyProfit, baseCurrency)}/h
                    </td>
                    <td className="py-3 px-4 text-right text-xs whitespace-nowrap">
                      {row.isNegativeEv ? (
                        <span className="text-[#EF4444] font-semibold">亏损预警 · 门票倒挂</span>
                      ) : (
                        <span className="text-[#9AA5B8]">
                          正收益 · {row.breakEvenRuns} 把内出大货回本
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Split: Selected Boss Drop Pool + Ticket vs Revenue Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {activeBoss && (
          <div className="lg:col-span-6 border border-[#252A36] bg-[#13161C] rounded-lg p-5">
            <div className="flex items-center justify-between pb-3 border-b border-[#252A36]">
              <div>
                <h3 className="text-sm font-semibold text-[#E6EAF2]">
                  {activeBoss.config.name} · 门票与专属掉落池拆解
                </h3>
                <p className="text-xs text-[#8F9AB0] mt-0.5">
                  核心回本大货: {activeBoss.keyDropName}（{activeBoss.breakEvenRuns} 把内出货即可覆盖全部门票）
                </p>
              </div>
              {activeBoss.isNegativeEv && (
                <span className="text-xs font-semibold text-[#EF4444]">期望为负</span>
              )}
            </div>

            <div className="mt-4">
              <div className="text-xs text-[#8F9AB0] mb-2">进场门票构成</div>
              <div className="space-y-1.5 pb-4 border-b border-[#1E232E]">
                {activeBoss.ticketBreakdown.map((t) => (
                  <div
                    key={t.itemName}
                    className="flex items-center justify-between text-xs font-mono tabular-nums"
                  >
                    <span className="text-[#CBD3E1]">
                      {t.itemName} × {t.qty}
                    </span>
                    <span className="text-[#E6EAF2]">
                      {formatCurrency(t.total, baseCurrency)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="text-xs text-[#8F9AB0] mt-4 mb-2">专属掉落池（可微调掉率 %）</div>
              <div className="space-y-2.5">
                {activeBoss.dropBreakdown.map((drop) => (
                  <div
                    key={drop.itemName}
                    className="flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[#E6EAF2] truncate">
                        {drop.itemName}
                        {drop.isJackpot && (
                          <span className="ml-2 text-[#E4C07A]">核心大奖</span>
                        )}
                      </div>
                      <div className="text-[#7A859C] font-mono tabular-nums">
                        市价 {formatCurrency(drop.marketPrice, baseCurrency)}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={drop.dropRatePct}
                        onChange={(e) =>
                          updateDropRate(
                            activeBoss.config.id,
                            drop.itemName,
                            Number(e.target.value) || 0
                          )
                        }
                        className="w-16 px-2 py-1 text-right font-mono tabular-nums bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
                      />
                      <span className="text-[#7A859C]">%</span>
                      <span className="w-24 text-right font-mono tabular-nums text-[#22C55E]">
                        +{formatCurrency(drop.expectedValue, baseCurrency)}
                      </span>
                    </div>
                  </div>
                ))}

                <div className="pt-2 border-t border-[#1E232E] flex items-center justify-between text-xs text-[#8F9AB0] font-mono tabular-nums">
                  <span>基础通货与碎屑保底产出</span>
                  <span>+{formatCurrency(activeBoss.baseDropValue, baseCurrency)}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="lg:col-span-6 border border-[#252A36] bg-[#13161C] rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-[#E6EAF2]">门票成本 vs 期望产出对比</h3>
              <p className="text-xs text-[#8F9AB0] mt-0.5">
                单位: {UNIT_LABELS[baseCurrency].name} ({UNIT_LABELS[baseCurrency].short})
              </p>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E232E" />
                <XAxis
                  dataKey="name"
                  stroke="#6F7B91"
                  tick={{ fill: '#9AA5B8', fontSize: 11 }}
                />
                <YAxis stroke="#6F7B91" tick={{ fill: '#8F9AB0', fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#101318',
                    borderColor: '#2E3545',
                    borderRadius: '6px',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Bar dataKey="门票成本" fill="#64748B" radius={[3, 3, 0, 0]} />
                <Bar dataKey="期望产出" fill="#C89B53" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
