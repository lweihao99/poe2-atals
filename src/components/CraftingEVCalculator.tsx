import { useEffect, useMemo, useState } from 'react';
import { Bookmark, Plus, Save, Trash2 } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { deleteSavedConfig, fetchSavedConfigs, saveConfig } from '../lib/api';
import {
  CRAFT_PRESETS,
  evaluateCraftingPipeline,
  resolveItemPriceInBase,
} from '../lib/engines';
import type { CraftMethodType, CraftStage, FailureRule } from '../lib/engines';
import { convertPrice, formatCurrency, UNIT_LABELS } from '../shared/types';
import type {
  CurrencyRates,
  CurrencyUnit,
  MarketItem,
  SavedConfigRecord,
} from '../shared/types';

interface SavedCraftPayload {
  finishedPriceEx: number;
  stages: CraftStage[];
}

interface CraftingEVCalculatorProps {
  league: string;
  items: MarketItem[];
  rates: CurrencyRates;
  baseCurrency: CurrencyUnit;
  token: string;
}

const METHOD_LABELS: Record<CraftMethodType, string> = {
  base: '基底获取',
  essence: '精华锁定',
  omen: '预兆定向',
  currency: '通货直点',
  vaal: '瓦尔腐化',
};

export function CraftingEVCalculator({
  league,
  items,
  rates,
  baseCurrency,
  token,
}: CraftingEVCalculatorProps) {
  const [activePresetId, setActivePresetId] = useState<string>(CRAFT_PRESETS[0].id);
  const [stages, setStages] = useState<CraftStage[]>(() =>
    structuredClone(CRAFT_PRESETS[0].stages)
  );
  const [finishedPriceEx, setFinishedPriceEx] = useState<number>(
    CRAFT_PRESETS[0].finishedMarketPriceEx
  );

  // SQLite persisted custom recipes
  const [savedRecipes, setSavedRecipes] = useState<Array<SavedConfigRecord<SavedCraftPayload>>>([]);
  const [saveName, setSaveName] = useState<string>('');
  const [savingRecipe, setSavingRecipe] = useState<boolean>(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  useEffect(() => {
    fetchSavedConfigs<SavedCraftPayload>('crafting_preset')
      .then((list) => setSavedRecipes(list))
      .catch(() => {
        // non-fatal
      });
  }, [league]);

  const handleSaveRecipe = async () => {
    const clean = saveName.trim();
    if (!clean) {
      setSaveMsg('请先输入方案名称');
      return;
    }
    setSavingRecipe(true);
    setSaveMsg(null);
    try {
      await saveConfig<SavedCraftPayload>(
        {
          kind: 'crafting_preset',
          name: clean,
          league: '',
          payload: { finishedPriceEx, stages },
        },
        token
      );
      const list = await fetchSavedConfigs<SavedCraftPayload>('crafting_preset');
      setSavedRecipes(list);
      setActivePresetId(`saved:${clean}`);
      setSaveName('');
      setSaveMsg(`方案「${clean}」已保存至 SQLite`);
      setTimeout(() => setSaveMsg(null), 2400);
    } catch (err) {
      setSaveMsg(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingRecipe(false);
    }
  };

  const handleLoadSavedRecipe = (rec: SavedConfigRecord<SavedCraftPayload>) => {
    if (!rec.payload || !Array.isArray(rec.payload.stages)) return;
    setActivePresetId(`saved:${rec.name}`);
    setStages(structuredClone(rec.payload.stages));
    setFinishedPriceEx(Number(rec.payload.finishedPriceEx) || 1000);
  };

  const handleDeleteSavedRecipe = async (id: number) => {
    try {
      await deleteSavedConfig(id, token);
      setSavedRecipes((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      setSaveMsg(err instanceof Error ? err.message : '删除失败');
    }
  };

  const finishedPriceBase = useMemo(
    () => convertPrice(finishedPriceEx, 'exalted', baseCurrency, rates),
    [finishedPriceEx, baseCurrency, rates]
  );

  const evaluation = useMemo(
    () =>
      evaluateCraftingPipeline({
        stages,
        finishedPrice: finishedPriceBase,
        items,
        rates,
        baseCurrency,
      }),
    [stages, finishedPriceBase, items, rates, baseCurrency]
  );

  const itemOptions = useMemo(() => {
    const names = new Set<string>(items.map((i) => i.name));
    for (const preset of CRAFT_PRESETS) {
      for (const st of preset.stages) {
        for (const m of st.materials) names.add(m.itemName);
      }
    }
    return Array.from(names).sort();
  }, [items]);

  const applyPreset = (presetId: string) => {
    const found = CRAFT_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setActivePresetId(found.id);
    setStages(structuredClone(found.stages));
    setFinishedPriceEx(found.finishedMarketPriceEx);
  };

  const updateStage = (stageId: string, patch: Partial<CraftStage>) => {
    setStages((prev) => prev.map((st) => (st.id === stageId ? { ...st, ...patch } : st)));
  };

  const addStage = () => {
    const id = `custom-${Date.now()}`;
    setStages((prev) => [
      ...prev,
      {
        id,
        name: `阶段 ${prev.length + 1} · 通货加工`,
        method: 'currency',
        successRatePct: 50,
        onFailure: 'retry_step',
        materials: [{ id: `mat-${Date.now()}`, itemName: 'Exalted Orb', qty: 2, fallbackPriceEx: 1 }],
      },
    ]);
  };

  const removeStage = (stageId: string) => {
    setStages((prev) => (prev.length > 1 ? prev.filter((s) => s.id !== stageId) : prev));
  };

  const addMaterial = (stageId: string) => {
    setStages((prev) =>
      prev.map((st) =>
        st.id === stageId
          ? {
              ...st,
              materials: [
                ...st.materials,
                { id: `m-${Date.now()}`, itemName: 'Chaos Orb', qty: 1, fallbackPriceEx: 4.2 },
              ],
            }
          : st
      )
    );
  };

  const updateMaterial = (
    stageId: string,
    matId: string,
    patch: Partial<{ itemName: string; qty: number; fallbackPriceEx: number }>
  ) => {
    setStages((prev) =>
      prev.map((st) =>
        st.id === stageId
          ? {
              ...st,
              materials: st.materials.map((m) => (m.id === matId ? { ...m, ...patch } : m)),
            }
          : st
      )
    );
  };

  const removeMaterial = (stageId: string, matId: string) => {
    setStages((prev) =>
      prev.map((st) =>
        st.id === stageId && st.materials.length > 1
          ? { ...st, materials: st.materials.filter((m) => m.id !== matId) }
          : st
      )
    );
  };

  const verdictConfig =
    evaluation.verdict === 'craft'
      ? {
          label: '推荐自制 · 正期望盈利',
          color: 'text-[#22C55E]',
          border: 'border-[#22C55E]/40',
          desc: `自制期望成本低于成品市价，单件期望净赚 ${formatCurrency(evaluation.expectedProfit, baseCurrency)}。`,
        }
      : evaluation.verdict === 'buy'
        ? {
            label: '建议直购 · 期望亏损',
            color: 'text-[#EF4444]',
            border: 'border-[#EF4444]/40',
            desc: `受材料溢价或炸胚风险影响，自制期望比直接市集购买多花 ${formatCurrency(Math.abs(evaluation.expectedProfit), baseCurrency)}。`,
          }
        : {
            label: '盈亏临界 · 谨慎决策',
            color: 'text-[#EAB308]',
            border: 'border-[#EAB308]/40',
            desc: '自制期望成本与成品市价接近，需关注 90% 分位非酋预算风险。',
          };

  return (
    <div className="space-y-6">
      {/* Preset Selector & SQLite Save Bar */}
      <div className="space-y-3 border-b border-[#252A36] pb-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#8F9AB0] mr-1">终局工艺模板:</span>
            {CRAFT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                  activePresetId === preset.id
                    ? 'bg-[#1D222E] border-[#C89B53] text-[#E4C07A]'
                    : 'bg-[#13161C] border-[#252A36] text-[#9AA5B8] hover:text-[#E6EAF2]'
                }`}
              >
                {preset.title}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="命名当前方案存档..."
              className="w-40 px-2.5 py-1.5 text-xs bg-[#0C0E12] border border-[#252A36] rounded-md text-[#E6EAF2] placeholder:text-[#5B657A] focus:outline-none focus:border-[#C89B53]"
            />
            <button
              type="button"
              onClick={handleSaveRecipe}
              disabled={savingRecipe}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#2E3545] bg-[#161A22] text-[#E4C07A] hover:border-[#C89B53] disabled:opacity-50 whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              保存方案
            </button>
            <button
              type="button"
              onClick={addStage}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-[#C89B53] text-[#0C0E12] hover:bg-[#D9AF6B] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              新增做装阶段
            </button>
          </div>
        </div>

        {(savedRecipes.length > 0 || saveMsg) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              {savedRecipes.length > 0 && (
                <>
                  <span className="inline-flex items-center gap-1 text-xs text-[#8F9AB0]">
                    <Bookmark className="w-3 h-3 text-[#C89B53]" />
                    我的存档:
                  </span>
                  {savedRecipes.map((rec) => (
                    <div
                      key={rec.id}
                      className={`inline-flex items-center rounded-md border text-xs ${
                        activePresetId === `saved:${rec.name}`
                          ? 'bg-[#1D222E] border-[#C89B53] text-[#E4C07A]'
                          : 'bg-[#13161C] border-[#252A36] text-[#CBD3E1]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleLoadSavedRecipe(rec)}
                        className="px-2.5 py-1 hover:text-[#E4C07A] whitespace-nowrap"
                      >
                        {rec.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSavedRecipe(rec.id)}
                        title="删除存档"
                        className="px-1.5 py-1 text-[#6F7B91] hover:text-[#EF4444] border-l border-[#252A36]"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </>
              )}
            </div>
            {saveMsg && <span className="text-xs text-[#4ADE80]">{saveMsg}</span>}
          </div>
        )}
      </div>

      {/* 4-Column KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="border border-[#252A36] bg-[#13161C] rounded-lg p-4">
          <div className="text-xs text-[#8F9AB0]">期望总成本 (EV)</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-[#E6EAF2]">
            {formatCurrency(evaluation.expectedCost, baseCurrency)}
          </div>
          <div className="mt-1 text-xs text-[#8F9AB0] font-mono tabular-nums">
            中位数 P50: {formatCurrency(evaluation.p50Cost, baseCurrency)}
          </div>
        </div>

        <div className="border border-[#252A36] bg-[#13161C] rounded-lg p-4">
          <div className="text-xs text-[#8F9AB0]">90% 分位安全预算 (P90)</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-[#E4C07A]">
            {formatCurrency(evaluation.p90Cost, baseCurrency)}
          </div>
          <div className="mt-1 text-xs text-[#8F9AB0] font-mono tabular-nums">
            极端 P95: {formatCurrency(evaluation.p95Cost, baseCurrency)}
          </div>
        </div>

        <div className="border border-[#252A36] bg-[#13161C] rounded-lg p-4">
          <label className="block text-xs text-[#8F9AB0]">
            成品市场直购价 ({UNIT_LABELS[baseCurrency].short})
          </label>
          <input
            type="number"
            min={0}
            step={baseCurrency === 'divine' ? 1 : 50}
            value={Number(finishedPriceBase.toFixed(2))}
            onChange={(e) => {
              const val = Number(e.target.value) || 0;
              setFinishedPriceEx(convertPrice(val, baseCurrency, 'exalted', rates));
            }}
            className="mt-1.5 w-full px-2.5 py-1.5 text-lg font-semibold font-mono tabular-nums bg-[#0C0E12] border border-[#2E3545] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
          />
          <div className="mt-1 text-xs text-[#8F9AB0] font-mono tabular-nums">
            期望 ROI: {evaluation.expectedRoiPct >= 0 ? '+' : ''}
            {evaluation.expectedRoiPct.toFixed(1)}%
          </div>
        </div>

        <div className={`border ${verdictConfig.border} bg-[#13161C] rounded-lg p-4`}>
          <div className="text-xs text-[#8F9AB0]">自制 vs 直购结论</div>
          <div className={`mt-1.5 text-lg font-semibold ${verdictConfig.color}`}>
            {verdictConfig.label}
          </div>
          <p className="mt-1 text-xs text-[#9AA5B8] leading-relaxed">{verdictConfig.desc}</p>
        </div>
      </div>

      {/* Main Split: Stage Pipeline Editor + Probability Curve & Cost Share */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Stage Editor */}
        <div className="lg:col-span-7 space-y-3">
          {stages.map((stage, idx) => {
            const evalStage = evaluation.stages[idx];
            return (
              <div
                key={stage.id}
                className="border border-[#252A36] bg-[#13161C] rounded-lg p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#1E232E]">
                  <div className="flex items-center gap-2.5 flex-1 min-w-[200px]">
                    <span className="text-xs font-mono text-[#8F9AB0] shrink-0">
                      0{idx + 1}.
                    </span>
                    <input
                      type="text"
                      value={stage.name}
                      onChange={(e) => updateStage(stage.id, { name: e.target.value })}
                      className="flex-1 bg-transparent text-sm font-semibold text-[#E6EAF2] focus:outline-none focus:border-b focus:border-[#C89B53]"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      value={stage.method}
                      onChange={(e) =>
                        updateStage(stage.id, { method: e.target.value as CraftMethodType })
                      }
                      className="px-2.5 py-1 text-xs bg-[#0C0E12] border border-[#252A36] rounded text-[#CBD3E1] focus:outline-none focus:border-[#C89B53]"
                    >
                      {(Object.keys(METHOD_LABELS) as CraftMethodType[]).map((m) => (
                        <option key={m} value={m}>
                          {METHOD_LABELS[m]}
                        </option>
                      ))}
                    </select>

                    <select
                      value={stage.onFailure}
                      onChange={(e) =>
                        updateStage(stage.id, { onFailure: e.target.value as FailureRule })
                      }
                      className="px-2.5 py-1 text-xs bg-[#0C0E12] border border-[#252A36] rounded text-[#CBD3E1] focus:outline-none focus:border-[#C89B53]"
                    >
                      <option value="retry_step">失败原地重试</option>
                      <option value="brick_reset">失败炸胚重头来</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => removeStage(stage.id)}
                      disabled={stages.length <= 1}
                      title="删除阶段"
                      className="p-1.5 text-[#7A859C] hover:text-[#EF4444] disabled:opacity-30 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Probability & Expected Stats */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 py-3 border-b border-[#1E232E]">
                  <label className="block">
                    <span className="block text-xs text-[#8F9AB0] mb-1">单步命中率 (%)</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      step={1}
                      value={stage.successRatePct}
                      onChange={(e) =>
                        updateStage(stage.id, {
                          successRatePct: Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
                    />
                  </label>

                  <div>
                    <div className="text-xs text-[#8F9AB0] mb-1">单次尝试成本</div>
                    <div className="py-1.5 text-sm font-mono tabular-nums text-[#E6EAF2]">
                      {formatCurrency(evalStage?.attemptCost ?? 0, baseCurrency)}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs text-[#8F9AB0] mb-1">
                      阶段期望消耗 (均 {(evalStage?.expectedAttempts ?? 1).toFixed(2)} 次)
                    </div>
                    <div className="py-1.5 text-sm font-mono tabular-nums font-semibold text-[#E4C07A]">
                      {formatCurrency(evalStage?.expectedStageCost ?? 0, baseCurrency)}
                    </div>
                  </div>
                </div>

                {/* Materials List */}
                <div className="pt-3 space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#8F9AB0]">
                    <span>材料消耗（自动联动当前联赛市价）</span>
                    <button
                      type="button"
                      onClick={() => addMaterial(stage.id)}
                      className="text-[#C89B53] hover:text-[#E4C07A] transition-colors"
                    >
                      + 添加材料
                    </button>
                  </div>

                  {stage.materials.map((mat) => {
                    const resolved = resolveItemPriceInBase(
                      mat.itemName,
                      mat.fallbackPriceEx,
                      items,
                      rates,
                      baseCurrency
                    );
                    return (
                      <div key={mat.id} className="flex flex-wrap items-center gap-2">
                        <select
                          value={mat.itemName}
                          onChange={(e) =>
                            updateMaterial(stage.id, mat.id, { itemName: e.target.value })
                          }
                          className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
                        >
                          {itemOptions.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>

                        <input
                          type="number"
                          min={0.1}
                          step={1}
                          value={mat.qty}
                          onChange={(e) =>
                            updateMaterial(stage.id, mat.id, {
                              qty: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-16 px-2 py-1.5 text-xs font-mono tabular-nums bg-[#0C0E12] border border-[#252A36] rounded text-[#E6EAF2] text-right focus:outline-none focus:border-[#C89B53]"
                        />

                        <span className="text-xs font-mono tabular-nums text-[#9AA5B8] min-w-[92px] text-right">
                          {formatCurrency(resolved.unitPrice * mat.qty, baseCurrency)}
                        </span>

                        <span className="text-[11px] text-[#6F7B91] w-12 text-right">
                          {resolved.fromMarket ? '实时价' : '参考价'}
                        </span>

                        <button
                          type="button"
                          onClick={() => removeMaterial(stage.id, mat.id)}
                          disabled={stage.materials.length <= 1}
                          className="p-1 text-[#6F7B91] hover:text-[#EF4444] disabled:opacity-25"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Column: Cumulative Hit Curve & Stage Share */}
        <div className="lg:col-span-5 space-y-6">
          <div className="border border-[#252A36] bg-[#13161C] rounded-lg p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-semibold text-[#E6EAF2]">预算达成概率曲线</h3>
                <p className="text-xs text-[#8F9AB0] mt-0.5">
                  2,000 次蒙特卡洛模拟（含炸胚回退链）
                </p>
              </div>
              <span className="text-xs font-mono text-[#8F9AB0]">
                单位: {UNIT_LABELS[baseCurrency].short}
              </span>
            </div>

            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={evaluation.curve} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="craftProbFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#C89B53" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#C89B53" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E232E" />
                  <XAxis
                    dataKey="budget"
                    stroke="#6F7B91"
                    tick={{ fill: '#8F9AB0', fontSize: 11 }}
                  />
                  <YAxis
                    domain={[0, 100]}
                    stroke="#6F7B91"
                    tick={{ fill: '#8F9AB0', fontSize: 11 }}
                    tickFormatter={(v) => `${v}%`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#101318',
                      borderColor: '#2E3545',
                      borderRadius: '6px',
                      fontSize: '12px',
                    }}
                    formatter={(value: unknown) => [`${value}% 概率成装`, '累计胜率']}
                    labelFormatter={(label) =>
                      `投入预算: ${label} ${UNIT_LABELS[baseCurrency].short}`
                    }
                  />
                  <ReferenceLine
                    x={Number(evaluation.expectedCost.toFixed(1))}
                    stroke="#22C55E"
                    strokeDasharray="4 4"
                    label={{ value: 'EV', fill: '#22C55E', fontSize: 11, position: 'insideTopRight' }}
                  />
                  <ReferenceLine
                    x={Number(evaluation.p90Cost.toFixed(1))}
                    stroke="#EAB308"
                    strokeDasharray="4 4"
                    label={{ value: 'P90', fill: '#EAB308', fontSize: 11, position: 'insideTopLeft' }}
                  />
                  <Area
                    type="monotone"
                    dataKey="probabilityPct"
                    stroke="#C89B53"
                    strokeWidth={2}
                    fill="url(#craftProbFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Stage Cost Share */}
          <div className="border border-[#252A36] bg-[#13161C] rounded-lg p-5">
            <h3 className="text-sm font-semibold text-[#E6EAF2] mb-4">各阶段期望成本占比</h3>
            <div className="space-y-3">
              {evaluation.stages.map((st, idx) => {
                const share =
                  evaluation.expectedCost > 0
                    ? (st.expectedStageCost / evaluation.expectedCost) * 100
                    : 0;
                return (
                  <div key={st.id}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-[#CBD3E1] truncate max-w-[65%]">
                        0{idx + 1}. {st.name}
                      </span>
                      <span className="font-mono tabular-nums text-[#E6EAF2]">
                        {formatCurrency(st.expectedStageCost, baseCurrency)} ({share.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-[#1C212C] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#C89B53] rounded-full"
                        style={{ width: `${Math.min(100, share)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
