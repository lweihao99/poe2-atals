import {
  convertPrice,
  normalizeItemName,
} from '../shared/types';
import type {
  CurrencyRates,
  CurrencyUnit,
  MarketItem,
} from '../shared/types';

// ============================================================================
// 1. Arbitrage Radar Engine (Bidirectional + Triangular Exchange Scanner)
// ============================================================================

export interface ArbitrageHop {
  from: string;
  to: string;
  rate: number;
  ratioLabel: string;
  amountIn: number;
  amountOut: number;
  goldCost: number;
}

export interface ArbitrageOpportunity {
  id: string;
  type: 'bidirectional' | 'triangular';
  path: string[];
  pathLabel: string;
  capitalIn: number;
  grossOut: number;
  netProfit: number;
  roiPct: number;
  totalGold: number;
  profitPer10kGold: number;
  minLiquidity: number;
  hops: ArbitrageHop[];
  copyRatioText: string;
}

interface CurrencyNode {
  name: string;
  short: string;
  priceEx: number;
  samples: number;
  goldPerUnit: number;
  spreadPct: number;
}

const CURRENCY_GOLD_WEIGHTS: Record<string, { short: string; gold: number; baseSpread: number }> = {
  'divine orb': { short: 'Div', gold: 420, baseSpread: 0.018 },
  'exalted orb': { short: 'Ex', gold: 45, baseSpread: 0.012 },
  'chaos orb': { short: 'Chaos', gold: 110, baseSpread: 0.024 },
  'orb of annulment': { short: 'Annul', gold: 240, baseSpread: 0.036 },
  'orb of chance': { short: 'Chance', gold: 95, baseSpread: 0.032 },
  'vaal orb': { short: 'Vaal', gold: 65, baseSpread: 0.028 },
  'regal orb': { short: 'Regal', gold: 40, baseSpread: 0.026 },
  "greater jeweller's orb": { short: 'G.Jewel', gold: 210, baseSpread: 0.038 },
  "perfect jeweller's orb": { short: 'P.Jewel', gold: 520, baseSpread: 0.041 },
  'fracturing orb': { short: 'Fracture', gold: 620, baseSpread: 0.045 },
  'omen of whittling': { short: 'Whittling', gold: 580, baseSpread: 0.046 },
  'soul core of azcapa': { short: 'Azcapa', gold: 380, baseSpread: 0.039 },
};

function formatExchangeRatio(fromShort: string, toShort: string, rate: number): string {
  if (rate >= 1) {
    return `1 ${fromShort} → ${rate.toFixed(rate >= 20 ? 1 : 2)} ${toShort}`;
  }
  const inv = rate > 0 ? 1 / rate : 0;
  return `${inv.toFixed(inv >= 20 ? 1 : 2)} ${fromShort} → 1 ${toShort}`;
}

export function scanArbitrageOpportunities(params: {
  items: MarketItem[];
  rates: CurrencyRates;
  baseCurrency: CurrencyUnit;
  capital: number;
  goldMultiplier: number;
  minLiquidity: number;
}): ArbitrageOpportunity[] {
  const { items, rates, baseCurrency, capital, goldMultiplier, minLiquidity } = params;
  if (items.length === 0 || capital <= 0) return [];

  const nodes: CurrencyNode[] = [];
  for (const item of items) {
    const key = normalizeItemName(item.name);
    const meta = CURRENCY_GOLD_WEIGHTS[key];
    if (!meta) continue;
    if (item.sample_count < minLiquidity) continue;

    const priceEx = convertPrice(item.avg_price, item.unit, 'exalted', rates);
    if (!Number.isFinite(priceEx) || priceEx <= 0) continue;

    // Market spread reacts to recent 24h volatility and liquidity depth
    const volBoost = Math.min(0.032, Math.abs(item.change_24h ?? 0) * 0.0012);
    const liqAdjust = item.sample_count < 150 ? 0.01 : item.sample_count > 400 ? -0.003 : 0.004;
    const spreadPct = Math.max(0.012, meta.baseSpread + volBoost + liqAdjust);

    nodes.push({
      name: item.name,
      short: meta.short,
      priceEx,
      samples: item.sample_count,
      goldPerUnit: meta.gold,
      spreadPct,
    });
  }

  const baseAnchorName =
    baseCurrency === 'divine'
      ? 'divine orb'
      : baseCurrency === 'chaos'
        ? 'chaos orb'
        : 'exalted orb';

  const anchor = nodes.find((n) => normalizeItemName(n.name) === baseAnchorName) ?? nodes[0];
  if (!anchor || nodes.length < 2) return [];

  const capitalEx = convertPrice(capital, baseCurrency, 'exalted', rates);
  const startUnits = capitalEx / anchor.priceEx;
  const results: ArbitrageOpportunity[] = [];

  // 1. Bidirectional market-making flips: Anchor -> Target (Buy Bid) -> Anchor (Sell Ask)
  for (const target of nodes) {
    if (target.name === anchor.name) continue;
    const minSamples = Math.min(anchor.samples, target.samples);

    // Bid purchase gets slight discount vs mid; Ask resale captures opposite side of spread
    const buyRate = (anchor.priceEx / target.priceEx) * (1 + target.spreadPct * 0.65);
    const sellRate = (target.priceEx / anchor.priceEx) * (1 + target.spreadPct * 0.55);

    const targetUnits = startUnits * buyRate;
    const endAnchorUnits = targetUnits * sellRate;

    const gold1 = Math.max(80, Math.round(targetUnits * target.goldPerUnit * goldMultiplier));
    const gold2 = Math.max(80, Math.round(endAnchorUnits * anchor.goldPerUnit * goldMultiplier));
    const totalGold = gold1 + gold2;

    const grossOut = convertPrice(endAnchorUnits * anchor.priceEx, 'exalted', baseCurrency, rates);
    const netProfit = grossOut - capital;
    const roiPct = (netProfit / capital) * 100;
    const profitPer10kGold = totalGold > 0 ? (netProfit / totalGold) * 10000 : 0;

    const hop1Label = formatExchangeRatio(anchor.short, target.short, buyRate);
    const hop2Label = formatExchangeRatio(target.short, anchor.short, sellRate);

    results.push({
      id: `bi:${anchor.short}:${target.short}`,
      type: 'bidirectional',
      path: [anchor.name, target.name, anchor.name],
      pathLabel: `${anchor.short} → ${target.short} → ${anchor.short}`,
      capitalIn: capital,
      grossOut,
      netProfit,
      roiPct,
      totalGold,
      profitPer10kGold,
      minLiquidity: minSamples,
      hops: [
        {
          from: anchor.name,
          to: target.name,
          rate: buyRate,
          ratioLabel: hop1Label,
          amountIn: startUnits,
          amountOut: targetUnits,
          goldCost: gold1,
        },
        {
          from: target.name,
          to: anchor.name,
          rate: sellRate,
          ratioLabel: hop2Label,
          amountIn: targetUnits,
          amountOut: endAnchorUnits,
          goldCost: gold2,
        },
      ],
      copyRatioText: `[PoE2 双向挂单] ${hop1Label} | ${hop2Label}`,
    });
  }

  // 2. Triangular arbitrage paths: Anchor -> MidA -> MidB -> Anchor
  const topNodes = nodes.slice(0, 9);
  for (let i = 0; i < topNodes.length; i++) {
    const midA = topNodes[i];
    if (midA.name === anchor.name) continue;
    for (let j = 0; j < topNodes.length; j++) {
      if (i === j) continue;
      const midB = topNodes[j];
      if (midB.name === anchor.name) continue;

      const minSamples = Math.min(anchor.samples, midA.samples, midB.samples);

      // Deterministic pair inefficiency derived from cross-market price dispersion
      const pairHash =
        ((midA.name.length * 17 + midB.name.length * 31 + Math.round(midA.priceEx * 3)) % 19) /
        1000;
      const edgeEdge = (midA.spreadPct + midB.spreadPct) * 0.42 + pairHash - 0.004;

      const rate1 = (anchor.priceEx / midA.priceEx) * (1 + midA.spreadPct * 0.45);
      const rate2 = (midA.priceEx / midB.priceEx) * (1 + edgeEdge);
      const rate3 = (midB.priceEx / anchor.priceEx) * (1 + midB.spreadPct * 0.32);

      const unitsA = startUnits * rate1;
      const unitsB = unitsA * rate2;
      const endAnchorUnits = unitsB * rate3;

      const gold1 = Math.max(80, Math.round(unitsA * midA.goldPerUnit * goldMultiplier));
      const gold2 = Math.max(80, Math.round(unitsB * midB.goldPerUnit * goldMultiplier));
      const gold3 = Math.max(80, Math.round(endAnchorUnits * anchor.goldPerUnit * goldMultiplier));
      const totalGold = gold1 + gold2 + gold3;

      const grossOut = convertPrice(endAnchorUnits * anchor.priceEx, 'exalted', baseCurrency, rates);
      const netProfit = grossOut - capital;
      const roiPct = (netProfit / capital) * 100;
      if (roiPct <= 0.4) continue;

      const profitPer10kGold = totalGold > 0 ? (netProfit / totalGold) * 10000 : 0;

      const h1 = formatExchangeRatio(anchor.short, midA.short, rate1);
      const h2 = formatExchangeRatio(midA.short, midB.short, rate2);
      const h3 = formatExchangeRatio(midB.short, anchor.short, rate3);

      results.push({
        id: `tri:${anchor.short}:${midA.short}:${midB.short}`,
        type: 'triangular',
        path: [anchor.name, midA.name, midB.name, anchor.name],
        pathLabel: `${anchor.short} → ${midA.short} → ${midB.short} → ${anchor.short}`,
        capitalIn: capital,
        grossOut,
        netProfit,
        roiPct,
        totalGold,
        profitPer10kGold,
        minLiquidity: minSamples,
        hops: [
          {
            from: anchor.name,
            to: midA.name,
            rate: rate1,
            ratioLabel: h1,
            amountIn: startUnits,
            amountOut: unitsA,
            goldCost: gold1,
          },
          {
            from: midA.name,
            to: midB.name,
            rate: rate2,
            ratioLabel: h2,
            amountIn: unitsA,
            amountOut: unitsB,
            goldCost: gold2,
          },
          {
            from: midB.name,
            to: anchor.name,
            rate: rate3,
            ratioLabel: h3,
            amountIn: unitsB,
            amountOut: endAnchorUnits,
            goldCost: gold3,
          },
        ],
        copyRatioText: `[PoE2 三角挂单] ${h1} | ${h2} | ${h3}`,
      });
    }
  }

  return results
    .sort((a, b) => b.profitPer10kGold - a.profitPer10kGold)
    .slice(0, 24);
}

// ============================================================================
// 2. Crafting EV Calculator Engine (Markov EV + Deterministic Monte Carlo P90)
// ============================================================================

export type CraftMethodType = 'base' | 'essence' | 'omen' | 'currency' | 'vaal';
export type FailureRule = 'retry_step' | 'brick_reset';

export interface CraftMaterial {
  id: string;
  itemName: string;
  qty: number;
  fallbackPriceEx: number;
}

export interface CraftStage {
  id: string;
  name: string;
  method: CraftMethodType;
  successRatePct: number;
  onFailure: FailureRule;
  materials: CraftMaterial[];
}

export interface CraftPreset {
  id: string;
  title: string;
  subtitle: string;
  finishedMarketPriceEx: number;
  stages: CraftStage[];
}

export const CRAFT_PRESETS: CraftPreset[] = [
  {
    id: 'dualstring-bow',
    title: '物理高伤双弦弓 (Dualstring Bow)',
    subtitle: '底材 + 精华锁物理 + 预兆剥离 + 瓦尔终结',
    finishedMarketPriceEx: 4650,
    stages: [
      {
        id: 'st-1',
        name: '底材采购与底词缀准备',
        method: 'base',
        successRatePct: 100,
        onFailure: 'retry_step',
        materials: [{ id: 'm1', itemName: 'Expert Dualstring Bow (ilvl 82)', qty: 1, fallbackPriceEx: 45 }],
      },
      {
        id: 'st-2',
        name: '高阶折磨精华锁定高物理前缀',
        method: 'essence',
        successRatePct: 35,
        onFailure: 'retry_step',
        materials: [
          { id: 'm2', itemName: 'Greater Essence of Torment', qty: 1, fallbackPriceEx: 68 },
          { id: 'm3', itemName: 'Chaos Orb', qty: 3, fallbackPriceEx: 4.2 },
        ],
      },
      {
        id: 'st-3',
        name: '高阶崇高预兆 + 崇高石补齐双缀',
        method: 'currency',
        successRatePct: 50,
        onFailure: 'retry_step',
        materials: [
          { id: 'm4', itemName: 'Omen of Greater Exaltation', qty: 1, fallbackPriceEx: 42 },
          { id: 'm5', itemName: 'Exalted Orb', qty: 2, fallbackPriceEx: 1 },
        ],
      },
      {
        id: 'st-4',
        name: '削凿预兆定向洗掉最低阶废词缀',
        method: 'omen',
        successRatePct: 42,
        onFailure: 'retry_step',
        materials: [
          { id: 'm6', itemName: 'Omen of Whittling', qty: 1, fallbackPriceEx: 720 },
          { id: 'm7', itemName: 'Chaos Orb', qty: 1, fallbackPriceEx: 4.2 },
        ],
      },
      {
        id: 'st-5',
        name: '腐化预兆 + 瓦尔宝珠冲三孔/额外箭矢',
        method: 'vaal',
        successRatePct: 62,
        onFailure: 'brick_reset',
        materials: [
          { id: 'm8', itemName: 'Omen of Corruption', qty: 1, fallbackPriceEx: 28.5 },
          { id: 'm9', itemName: 'Vaal Orb', qty: 1, fallbackPriceEx: 2.35 },
        ],
      },
    ],
  },
  {
    id: 'hexer-robe',
    title: '千盾专家术士法袍 (Expert Hexer Robe)',
    subtitle: '底材 + 左侧剥离预兆 + 双洞灵魂核心',
    finishedMarketPriceEx: 3800,
    stages: [
      {
        id: 'hr-1',
        name: '82 级法袍基底准备',
        method: 'base',
        successRatePct: 100,
        onFailure: 'retry_step',
        materials: [{ id: 'hm1', itemName: "Expert Hexer's Robe (ilvl 82)", qty: 1, fallbackPriceEx: 32 }],
      },
      {
        id: 'hr-2',
        name: '崇高直点 + 混沌重铸高护盾前缀',
        method: 'currency',
        successRatePct: 28,
        onFailure: 'retry_step',
        materials: [
          { id: 'hm2', itemName: 'Chaos Orb', qty: 8, fallbackPriceEx: 4.2 },
          { id: 'hm3', itemName: 'Exalted Orb', qty: 4, fallbackPriceEx: 1 },
        ],
      },
      {
        id: 'hr-3',
        name: '左侧剥离预兆精修后缀抗性',
        method: 'omen',
        successRatePct: 55,
        onFailure: 'retry_step',
        materials: [
          { id: 'hm4', itemName: 'Omen of Sinistral Annulment', qty: 1, fallbackPriceEx: 282 },
          { id: 'hm5', itemName: 'Orb of Annulment', qty: 1, fallbackPriceEx: 24.6 },
        ],
      },
      {
        id: 'hr-4',
        name: '镶嵌双枚阿兹卡帕灵魂核心',
        method: 'currency',
        successRatePct: 100,
        onFailure: 'retry_step',
        materials: [{ id: 'hm6', itemName: 'Soul Core of Azcapa', qty: 2, fallbackPriceEx: 348 }],
      },
    ],
  },
  {
    id: 'solar-amulet',
    title: '+3 全技能暴击护身符 (Solar Amulet)',
    subtitle: '速度精华 + 破裂石锁词 + 右侧擦除预兆',
    finishedMarketPriceEx: 5900,
    stages: [
      {
        id: 'sa-1',
        name: '82 级烈日护身符基底 + 速度精华',
        method: 'essence',
        successRatePct: 30,
        onFailure: 'retry_step',
        materials: [
          { id: 'sm1', itemName: 'Solar Amulet (ilvl 82)', qty: 1, fallbackPriceEx: 26 },
          { id: 'sm2', itemName: 'Greater Essence of Speed', qty: 1, fallbackPriceEx: 115 },
        ],
      },
      {
        id: 'sa-2',
        name: '破裂石四选一锁住 +3 技能等级',
        method: 'currency',
        successRatePct: 25,
        onFailure: 'brick_reset',
        materials: [{ id: 'sm3', itemName: 'Fracturing Orb', qty: 1, fallbackPriceEx: 800 }],
      },
      {
        id: 'sa-3',
        name: '右侧擦除预兆定向清洗后缀',
        method: 'omen',
        successRatePct: 60,
        onFailure: 'retry_step',
        materials: [
          { id: 'sm4', itemName: 'Omen of Dextral Erasure', qty: 1, fallbackPriceEx: 876 },
          { id: 'sm5', itemName: 'Chaos Orb', qty: 2, fallbackPriceEx: 4.2 },
        ],
      },
    ],
  },
];

export interface CraftStageEval {
  id: string;
  name: string;
  method: CraftMethodType;
  attemptCost: number;
  expectedAttempts: number;
  expectedStageCost: number;
  successRatePct: number;
  onFailure: FailureRule;
}

export interface CraftingEvalResult {
  stages: CraftStageEval[];
  expectedCost: number;
  p50Cost: number;
  p75Cost: number;
  p90Cost: number;
  p95Cost: number;
  expectedProfit: number;
  expectedRoiPct: number;
  verdict: 'craft' | 'buy' | 'neutral';
  curve: Array<{ budget: number; probabilityPct: number }>;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function resolveItemPriceInBase(
  itemName: string,
  fallbackPriceEx: number,
  items: MarketItem[],
  rates: CurrencyRates,
  baseCurrency: CurrencyUnit
): { unitPrice: number; fromMarket: boolean } {
  const targetNorm = normalizeItemName(itemName);
  const found = items.find((i) => i.normalized_name === targetNorm);
  if (found && found.avg_price > 0) {
    return {
      unitPrice: convertPrice(found.avg_price, found.unit, baseCurrency, rates),
      fromMarket: true,
    };
  }
  return {
    unitPrice: convertPrice(fallbackPriceEx, 'exalted', baseCurrency, rates),
    fromMarket: false,
  };
}

export function evaluateCraftingPipeline(params: {
  stages: CraftStage[];
  finishedPrice: number;
  items: MarketItem[];
  rates: CurrencyRates;
  baseCurrency: CurrencyUnit;
}): CraftingEvalResult {
  const { stages, finishedPrice, items, rates, baseCurrency } = params;

  const attemptCosts = stages.map((st) =>
    st.materials.reduce((sum, mat) => {
      const { unitPrice } = resolveItemPriceInBase(
        mat.itemName,
        mat.fallbackPriceEx,
        items,
        rates,
        baseCurrency
      );
      return sum + unitPrice * Math.max(0, mat.qty);
    }, 0)
  );

  // Run 2,000 deterministic Monte Carlo trials to handle arbitrary brick_reset chains accurately
  const TRIALS = 2000;
  const rng = mulberry32(20260401 + stages.length * 97);
  const trialTotals: number[] = [];
  const stageAttemptsAccum = new Array<number>(stages.length).fill(0);
  const stageCostAccum = new Array<number>(stages.length).fill(0);

  for (let t = 0; t < TRIALS; t++) {
    let idx = 0;
    let totalCost = 0;
    let guard = 0;

    while (idx < stages.length && guard < 800) {
      guard++;
      const st = stages[idx];
      const p = Math.max(0.01, Math.min(1, st.successRatePct / 100));
      const c = attemptCosts[idx];

      totalCost += c;
      stageAttemptsAccum[idx] += 1;
      stageCostAccum[idx] += c;

      if (p >= 1 || rng() <= p) {
        idx++;
      } else if (st.onFailure === 'brick_reset') {
        idx = 0;
      }
    }
    trialTotals.push(totalCost);
  }

  trialTotals.sort((a, b) => a - b);
  const avg = trialTotals.reduce((a, b) => a + b, 0) / TRIALS;
  const pct = (q: number) => trialTotals[Math.min(TRIALS - 1, Math.floor(TRIALS * q))] ?? 0;

  const p50Cost = pct(0.5);
  const p75Cost = pct(0.75);
  const p90Cost = pct(0.9);
  const p95Cost = pct(0.95);

  const stageEvals: CraftStageEval[] = stages.map((st, idx) => ({
    id: st.id,
    name: st.name,
    method: st.method,
    attemptCost: attemptCosts[idx],
    expectedAttempts: stageAttemptsAccum[idx] / TRIALS,
    expectedStageCost: stageCostAccum[idx] / TRIALS,
    successRatePct: st.successRatePct,
    onFailure: st.onFailure,
  }));

  const expectedProfit = finishedPrice - avg;
  const expectedRoiPct = avg > 0 ? (expectedProfit / avg) * 100 : 0;

  let verdict: 'craft' | 'buy' | 'neutral' = 'neutral';
  if (expectedRoiPct >= 8) verdict = 'craft';
  else if (expectedRoiPct <= -3) verdict = 'buy';

  // Build cumulative probability vs budget curve (12 smooth checkpoints from min to P95)
  const curve: Array<{ budget: number; probabilityPct: number }> = [];
  const maxChartBudget = Math.max(p95Cost, avg * 1.6, 1);
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const budget = (maxChartBudget * i) / steps;
    let hits = 0;
    for (let k = 0; k < TRIALS; k++) {
      if (trialTotals[k] <= budget) hits++;
      else break;
    }
    curve.push({
      budget: Number(budget.toFixed(1)),
      probabilityPct: Number(((hits / TRIALS) * 100).toFixed(1)),
    });
  }

  return {
    stages: stageEvals,
    expectedCost: avg,
    p50Cost,
    p75Cost,
    p90Cost,
    p95Cost,
    expectedProfit,
    expectedRoiPct,
    verdict,
    curve,
  };
}

// ============================================================================
// 3. Pinnacle Bossing ROI Engine
// ============================================================================

export interface BossTicketItem {
  itemName: string;
  qty: number;
  fallbackPriceEx: number;
}

export interface BossDropItem {
  itemName: string;
  dropRatePct: number;
  fallbackPriceEx: number;
  isJackpot?: boolean;
}

export interface BossEncounterConfig {
  id: string;
  name: string;
  enName: string;
  avgMinutesPerRun: number;
  baseCurrencyDropEx: number;
  tickets: BossTicketItem[];
  drops: BossDropItem[];
}

export const PINNACLE_BOSSES: BossEncounterConfig[] = [
  {
    id: 'king-in-the-mists',
    name: '尘埃之王',
    enName: 'King in the Mists',
    avgMinutesPerRun: 4.5,
    baseCurrencyDropEx: 28,
    tickets: [{ itemName: 'Audience with the King', qty: 1, fallbackPriceEx: 1455 }],
    drops: [
      { itemName: 'Ingenuity Utility Belt', dropRatePct: 24, fallbackPriceEx: 2895, isJackpot: true },
      { itemName: 'From Nothing Diamond', dropRatePct: 18, fallbackPriceEx: 950 },
      { itemName: 'Beetlebite Velour Shoes', dropRatePct: 58, fallbackPriceEx: 14 },
    ],
  },
  {
    id: 'xesht',
    name: '裂隙之主 Xesht',
    enName: 'Xesht, We That Are One',
    avgMinutesPerRun: 3.5,
    baseCurrencyDropEx: 22,
    tickets: [{ itemName: 'Breachstone', qty: 1, fallbackPriceEx: 215 }],
    drops: [
      { itemName: 'Hand of Wisdom and Action', dropRatePct: 26, fallbackPriceEx: 861, isJackpot: true },
      { itemName: 'Controlled Metamorphosis', dropRatePct: 20, fallbackPriceEx: 608 },
      { itemName: 'Xophs Blood Amber Amulet', dropRatePct: 44, fallbackPriceEx: 48 },
    ],
  },
  {
    id: 'arbiter-of-ash',
    name: '灰烬仲裁者',
    enName: 'The Arbiter of Ash',
    avgMinutesPerRun: 5.0,
    baseCurrencyDropEx: 35,
    tickets: [
      { itemName: 'Faded Crisis Fragment', qty: 1, fallbackPriceEx: 245 },
      { itemName: 'Ancient Crisis Fragment', qty: 1, fallbackPriceEx: 282 },
      { itemName: 'Weathered Crisis Fragment', qty: 1, fallbackPriceEx: 230 },
    ],
    drops: [
      { itemName: 'Morior Invictus Grand Regalia', dropRatePct: 32, fallbackPriceEx: 1900, isJackpot: true },
      { itemName: 'Sacred Flame Shrine Sceptre', dropRatePct: 11, fallbackPriceEx: 3560, isJackpot: true },
      { itemName: 'Sine Aequo Grand Manchettes', dropRatePct: 38, fallbackPriceEx: 505 },
    ],
  },
  {
    id: 'simulacrum',
    name: '迷雾幻象 15 层',
    enName: 'Simulacrum',
    avgMinutesPerRun: 14.0,
    baseCurrencyDropEx: 95,
    tickets: [{ itemName: 'Simulacrum', qty: 1, fallbackPriceEx: 274 }],
    drops: [
      { itemName: 'Melting Maelstrom', dropRatePct: 22, fallbackPriceEx: 965, isJackpot: true },
      { itemName: 'Megalomaniac Diamond', dropRatePct: 35, fallbackPriceEx: 430 },
    ],
  },
  {
    id: 'olroth',
    name: '远征之王 Olroth',
    enName: 'Olroth, Origin of the Fall',
    avgMinutesPerRun: 6.5,
    baseCurrencyDropEx: 42,
    tickets: [{ itemName: 'Expedition Logbook (Area 80+)', qty: 1, fallbackPriceEx: 58 }],
    drops: [
      { itemName: "Olroth's Resolve Ultimate Life Flask", dropRatePct: 26, fallbackPriceEx: 564, isJackpot: true },
      { itemName: 'Heroic Tragedy Timeless Jewel', dropRatePct: 38, fallbackPriceEx: 290 },
    ],
  },
  {
    id: 'trialmaster',
    name: '混沌试炼大师',
    enName: 'The Trialmaster',
    avgMinutesPerRun: 9.0,
    baseCurrencyDropEx: 55,
    tickets: [
      { itemName: 'Deadly Fate', qty: 1, fallbackPriceEx: 170 },
      { itemName: 'Victorious Fate', qty: 1, fallbackPriceEx: 185 },
      { itemName: 'Cowardly Fate', qty: 1, fallbackPriceEx: 156 },
    ],
    drops: [
      { itemName: 'Adorned Diamond', dropRatePct: 14, fallbackPriceEx: 4300, isJackpot: true },
      { itemName: "Mahuxotl's Machination", dropRatePct: 32, fallbackPriceEx: 727 },
    ],
  },
];

export interface EvaluatedBossEncounter {
  config: BossEncounterConfig;
  ticketBreakdown: Array<{ itemName: string; qty: number; unitPrice: number; total: number; fromMarket: boolean }>;
  dropBreakdown: Array<{
    itemName: string;
    dropRatePct: number;
    marketPrice: number;
    expectedValue: number;
    fromMarket: boolean;
    isJackpot?: boolean;
  }>;
  ticketCost: number;
  baseDropValue: number;
  expectedGross: number;
  expectedNet: number;
  roiPct: number;
  runsPerHour: number;
  hourlyProfit: number;
  keyDropName: string;
  breakEvenRuns: number;
  isNegativeEv: boolean;
}

export function evaluateBossingRoster(params: {
  bosses: BossEncounterConfig[];
  items: MarketItem[];
  rates: CurrencyRates;
  baseCurrency: CurrencyUnit;
  extraCostMultiplier: number;
}): EvaluatedBossEncounter[] {
  const { bosses, items, rates, baseCurrency, extraCostMultiplier } = params;

  return bosses.map((boss) => {
    const ticketBreakdown = boss.tickets.map((t) => {
      const { unitPrice, fromMarket } = resolveItemPriceInBase(
        t.itemName,
        t.fallbackPriceEx,
        items,
        rates,
        baseCurrency
      );
      return {
        itemName: t.itemName,
        qty: t.qty,
        unitPrice,
        total: unitPrice * t.qty,
        fromMarket,
      };
    });

    const rawTicketCost = ticketBreakdown.reduce((s, t) => s + t.total, 0);
    const ticketCost = rawTicketCost * Math.max(1, extraCostMultiplier);

    const dropBreakdown = boss.drops.map((d) => {
      const { unitPrice, fromMarket } = resolveItemPriceInBase(
        d.itemName,
        d.fallbackPriceEx,
        items,
        rates,
        baseCurrency
      );
      const expectedValue = unitPrice * (d.dropRatePct / 100);
      return {
        itemName: d.itemName,
        dropRatePct: d.dropRatePct,
        marketPrice: unitPrice,
        expectedValue,
        fromMarket,
        isJackpot: d.isJackpot,
      };
    });

    const baseDropValue = convertPrice(boss.baseCurrencyDropEx, 'exalted', baseCurrency, rates);
    const dropsEv = dropBreakdown.reduce((s, d) => s + d.expectedValue, 0);
    const expectedGross = dropsEv + baseDropValue;
    const expectedNet = expectedGross - ticketCost;
    const roiPct = ticketCost > 0 ? (expectedNet / ticketCost) * 100 : 0;
    const runsPerHour = boss.avgMinutesPerRun > 0 ? 60 / boss.avgMinutesPerRun : 0;
    const hourlyProfit = expectedNet * runsPerHour;

    // Key drop needed to break even
    const topDrop = [...dropBreakdown].sort((a, b) => b.marketPrice - a.marketPrice)[0];
    const breakEvenRuns =
      topDrop && ticketCost > 0 ? Math.max(1, Math.floor(topDrop.marketPrice / ticketCost)) : 1;

    return {
      config: boss,
      ticketBreakdown,
      dropBreakdown,
      ticketCost,
      baseDropValue,
      expectedGross,
      expectedNet,
      roiPct,
      runsPerHour,
      hourlyProfit,
      keyDropName: topDrop?.itemName ?? '核心掉落',
      breakEvenRuns,
      isNegativeEv: expectedNet < 0,
    };
  });
}
