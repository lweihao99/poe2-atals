import {
  convertPrice,
  normalizeItemName,
} from '../shared/types';
import type {
  BossDifficultyTier,
  CurrencyRates,
  CurrencyUnit,
  MarketItem,
  MarketPair,
  PriceConfidence,
} from '../shared/types';

// ============================================================================
// Shared Price Resolution with Full Provenance & Aliases
// ============================================================================

export interface ResolvedMarketPrice {
  unitPrice: number;
  fromMarket: boolean;
  priceSource: string;
  confidence: PriceConfidence;
  divergencePct: number | null;
  sampleCount: number;
  matchedName: string;
}

const ITEM_NAME_ALIASES: Record<string, string[]> = {
  'audience with the king': ['an audience with the king'],
  'an audience with the king': ['audience with the king'],
  'breachstone': ['twisted domain'],
  'ingenuity utility belt': ['ingenuity'],
  'ingenuity': ['ingenuity utility belt'],
  'from nothing diamond': ['from nothing'],
  'from nothing': ['from nothing diamond'],
  'beetlebite velour shoes': ['beetlebite'],
  'beetlebite': ['beetlebite velour shoes'],
  'the burden of shadows': ['the burden of shadows chiming staff'],
  'pragmatism': ['pragmatism explorer armour'],
  'hand of wisdom and action': ['hand of wisdom and action furtive wraps', 'howa'],
  'controlled metamorphosis': ['controlled metamorphosis diamond'],
  'xophs blood amber amulet': ["xoph's blood", "xoph's blood amber amulet"],
  "xoph's blood": ['xophs blood amber amulet', "xoph's blood amber amulet"],
  'choir of the storm': ['choir of the storm jade amulet'],
  'beyond reach': ['beyond reach visored quiver'],
  'skin of the loyal': ['skin of the loyal garment'],
  'morior invictus grand regalia': ['morior invictus'],
  'morior invictus': ['morior invictus grand regalia'],
  'sacred flame shrine sceptre': ['sacred flame'],
  'sacred flame': ['sacred flame shrine sceptre'],
  'sine aequo grand manchettes': ['sine aequo'],
  'sine aequo': ['sine aequo grand manchettes'],
  'solus ipse': ['solus ipse grand visor'],
  'ab aeterno': ['ab aeterno grand cuisses'],
  'prism of belief': ['prism of belief diamond'],
  'against the darkness': ['against the darkness time-lost diamond'],
  'temporalis': ['temporalis silk robe'],
  'sandstorm visage': ['sandstorm visage hooded mask'],
  "sekhema's resolve": ["sekhema's resolve ring"],
  'the last flame': ['the last flame incense relic'],
  'the desperate alliance': ['the desperate alliance vase relic'],
  'melting maelstrom': ['melting maelstrom ultimate mana flask'],
  'megalomaniac diamond': ['megalomaniac'],
  'megalomaniac': ['megalomaniac diamond'],
  'assailum': ['assailum closed helm'],
  'perfidy': ['perfidy knight armour'],
  'collapsing horizon': ['collapsing horizon wyrm quarterstaff'],
  "olroth's resolve ultimate life flask": ["olroth's resolve"],
  "olroth's resolve": ["olroth's resolve ultimate life flask"],
  'heroic tragedy timeless jewel': ['heroic tragedy'],
  'heroic tragedy': ['heroic tragedy timeless jewel'],
  'svalinn': ['svalinn crucible tower shield'],
  'adorned diamond': ['the adorned', 'the adorned diamond'],
  'the adorned': ['adorned diamond', 'the adorned diamond'],
  "mahuxotl's machination": ["mahuxotl's machination oaken shield"],
  'hateforge': ['hateforge moulded mitts'],
  'glimpse of chaos': ['glimpse of chaos tribal mask'],
  "zerphi's genesis": ["zerphi's genesis heavy belt"],
  'djinn barya (4 trials)': ['djinn barya', 'barya'],
  'expedition logbook (area 80+)': ['expedition logbook', 'logbook'],
  'distilled isolation': ['concentrated liquid isolation', 'liquid isolation'],
  'concentrated liquid isolation': ['distilled isolation', 'liquid isolation'],
  'distilled suffering': ['concentrated liquid suffering', 'liquid suffering'],
  'concentrated liquid suffering': ['distilled suffering', 'liquid suffering'],
  'distilled fear': ['concentrated liquid fear', 'liquid fear'],
  'potent liquid contempt': ['liquid contempt', 'distilled contempt'],
  'the pandemonius': ['the pandemonius jade amulet'],
  'strugglescream': ['strugglescream stellar amulet'],
  'grand spectrum': ['grand spectrum ruby', 'grand spectrum sapphire', 'grand spectrum emerald'],
  'voices': ['voices sapphire', 'voices diamond'],
  'split personality': ['split personality ruby', 'split personality sapphire', 'split personality emerald'],
};

export function resolveItemPriceDetailed(
  itemName: string,
  fallbackPriceEx: number,
  items: MarketItem[],
  rates: CurrencyRates,
  baseCurrency: CurrencyUnit
): ResolvedMarketPrice {
  const targetNorm = normalizeItemName(itemName);
  const aliases = ITEM_NAME_ALIASES[targetNorm] ?? [];

  // 1. Exact primary name match first (never shadowed by a higher-volume alias)
  let found = items.find((i) => i.normalized_name === targetNorm);

  // 2. Alias match in declared priority order
  if (!found) {
    for (const alias of aliases) {
      found = items.find((i) => i.normalized_name === alias);
      if (found) break;
    }
  }

  // 3. Prefix/contains fallback for unique items whose API name omits base type (e.g. "Ingenuity")
  const candidates = [targetNorm, ...aliases];
  if (!found) {
    found = items.find(
      (i) =>
        i.normalized_name.length >= 6 &&
        candidates.some(
          (c) =>
            c.length >= 6 &&
            (i.normalized_name === c ||
              i.normalized_name.startsWith(`${c} `) ||
              c.startsWith(`${i.normalized_name} `))
        )
    );
  }

  if (found && found.avg_price > 0) {
    return {
      unitPrice: convertPrice(found.avg_price, found.unit, baseCurrency, rates),
      fromMarket: true,
      priceSource: found.price_source ?? 'auto',
      confidence: found.confidence ?? (found.sample_count >= 15 ? 'high' : found.sample_count >= 4 ? 'medium' : 'low'),
      divergencePct: found.source_divergence_pct ?? null,
      sampleCount: found.sample_count,
      matchedName: found.name,
    };
  }

  return {
    unitPrice: convertPrice(fallbackPriceEx, 'exalted', baseCurrency, rates),
    fromMarket: false,
    priceSource: 'fallback_estimate',
    confidence: 'low',
    divergencePct: null,
    sampleCount: 0,
    matchedName: itemName,
  };
}

export function resolveItemPriceInBase(
  itemName: string,
  fallbackPriceEx: number,
  items: MarketItem[],
  rates: CurrencyRates,
  baseCurrency: CurrencyUnit
): { unitPrice: number; fromMarket: boolean } {
  const res = resolveItemPriceDetailed(itemName, fallbackPriceEx, items, rates, baseCurrency);
  return { unitPrice: res.unitPrice, fromMarket: res.fromMarket };
}

// ============================================================================
// 1. Arbitrage Radar Engine (Real Exchange Pairs + Bid/Ask + Honest Provenance)
// ============================================================================

export type ArbitragePricingBasis = 'real_orderbook' | 'exchange_pair' | 'estimated_spread';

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
  pricingBasis: ArbitragePricingBasis;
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
  norm: string;
  short: string;
  priceEx: number;
  bidEx: number | null;
  askEx: number | null;
  hasRealOrderbook: boolean;
  samples: number;
  goldPerUnit: number;
  spreadPct: number;
}

const CURRENCY_GOLD_WEIGHTS: Record<string, { short: string; gold: number; baseSpread: number }> = {
  'divine orb': { short: 'Div', gold: 420, baseSpread: 0.015 },
  'exalted orb': { short: 'Ex', gold: 45, baseSpread: 0.01 },
  'chaos orb': { short: 'Chaos', gold: 110, baseSpread: 0.02 },
  'greater chaos orb': { short: 'G.Chaos', gold: 180, baseSpread: 0.026 },
  'orb of annulment': { short: 'Annul', gold: 240, baseSpread: 0.03 },
  'orb of alchemy': { short: 'Alch', gold: 55, baseSpread: 0.024 },
  'orb of chance': { short: 'Chance', gold: 95, baseSpread: 0.026 },
  'vaal orb': { short: 'Vaal', gold: 65, baseSpread: 0.022 },
  'regal orb': { short: 'Regal', gold: 40, baseSpread: 0.022 },
  "artificer's orb": { short: 'Artificer', gold: 75, baseSpread: 0.025 },
  "greater jeweller's orb": { short: 'G.Jewel', gold: 210, baseSpread: 0.032 },
  "perfect jeweller's orb": { short: 'P.Jewel', gold: 520, baseSpread: 0.035 },
  'fracturing orb': { short: 'Fracture', gold: 620, baseSpread: 0.038 },
  'omen of whittling': { short: 'Whittling', gold: 580, baseSpread: 0.04 },
  'omen of dextral erasure': { short: 'D.Erasure', gold: 610, baseSpread: 0.036 },
  'omen of sinistral erasure': { short: 'S.Erasure', gold: 610, baseSpread: 0.036 },
  'soul core of azcapa': { short: 'Azcapa', gold: 380, baseSpread: 0.034 },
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
  pairs?: MarketPair[];
  rates: CurrencyRates;
  baseCurrency: CurrencyUnit;
  capital: number;
  goldMultiplier: number;
  minLiquidity: number;
  realPairsOnly?: boolean;
}): ArbitrageOpportunity[] {
  const {
    items,
    pairs = [],
    rates,
    baseCurrency,
    capital,
    goldMultiplier,
    minLiquidity,
    realPairsOnly = false,
  } = params;
  if (items.length === 0 || capital <= 0) return [];

  // Index real directed exchange pairs: "normA->normB" => { rate, volumeEx }
  const directPairMap = new Map<string, { rate: number; volumeEx: number }>();
  for (const p of pairs) {
    const a = normalizeItemName(p.base_name);
    const b = normalizeItemName(p.quote_name);
    if (p.rate > 0) {
      const k1 = `${a}->${b}`;
      const existing = directPairMap.get(k1);
      if (!existing || p.volume_ex > existing.volumeEx) {
        directPairMap.set(k1, { rate: p.rate, volumeEx: p.volume_ex });
      }
    }
    if (p.reverse_rate > 0) {
      const k2 = `${b}->${a}`;
      const existing = directPairMap.get(k2);
      if (!existing || p.volume_ex > existing.volumeEx) {
        directPairMap.set(k2, { rate: p.reverse_rate, volumeEx: p.volume_ex });
      }
    }
  }

  const nodes: CurrencyNode[] = [];
  for (const item of items) {
    const key = normalizeItemName(item.name);
    const meta = CURRENCY_GOLD_WEIGHTS[key];
    if (!meta) continue;
    if (item.sample_count < minLiquidity) continue;

    const priceEx = convertPrice(item.avg_price, item.unit, 'exalted', rates);
    if (!Number.isFinite(priceEx) || priceEx <= 0) continue;

    const bidEx =
      item.bid_price && item.bid_price > 0
        ? convertPrice(item.bid_price, item.unit, 'exalted', rates)
        : null;
    const askEx =
      item.ask_price && item.ask_price > 0
        ? convertPrice(item.ask_price, item.unit, 'exalted', rates)
        : null;
    const hasRealOrderbook = Boolean(bidEx && askEx && askEx > bidEx);

    const volBoost = Math.min(0.025, Math.abs(item.change_24h ?? 0) * 0.001);
    const liqAdjust = item.sample_count < 80 ? 0.008 : item.sample_count > 350 ? -0.003 : 0.002;
    const spreadPct = hasRealOrderbook
      ? Math.max(0.004, (askEx! - bidEx!) / priceEx)
      : Math.max(0.01, meta.baseSpread + volBoost + liqAdjust);

    nodes.push({
      name: item.name,
      norm: key,
      short: meta.short,
      priceEx,
      bidEx,
      askEx,
      hasRealOrderbook,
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

  const anchor = nodes.find((n) => n.norm === baseAnchorName) ?? nodes[0];
  if (!anchor || nodes.length < 2) return [];

  const capitalEx = convertPrice(capital, baseCurrency, 'exalted', rates);
  const startUnits = capitalEx / anchor.priceEx;
  const results: ArbitrageOpportunity[] = [];

  // 1. Bidirectional market-making flips: Anchor -> Target (Buy Bid) -> Anchor (Sell Ask)
  for (const target of nodes) {
    if (target.norm === anchor.norm) continue;
    const directBuy = directPairMap.get(`${anchor.norm}->${target.norm}`);
    const directSell = directPairMap.get(`${target.norm}->${anchor.norm}`);
    const hasRealPair = Boolean(directBuy && directSell && directBuy.volumeEx > 0);

    const pricingBasis: ArbitragePricingBasis = target.hasRealOrderbook
      ? 'real_orderbook'
      : hasRealPair
        ? 'exchange_pair'
        : 'estimated_spread';

    if (realPairsOnly && pricingBasis === 'estimated_spread') continue;

    const minSamples = Math.min(anchor.samples, target.samples);
    const buyRate = target.hasRealOrderbook
      ? anchor.priceEx / target.bidEx!
      : hasRealPair
        ? directBuy!.rate * (1 + Math.min(0.018, target.spreadPct * 0.45))
        : (anchor.priceEx / target.priceEx) * (1 + target.spreadPct * 0.52);
    const sellRate = target.hasRealOrderbook
      ? target.askEx! / anchor.priceEx
      : hasRealPair
        ? directSell!.rate * (1 + Math.min(0.018, target.spreadPct * 0.45))
        : (target.priceEx / anchor.priceEx) * (1 + target.spreadPct * 0.48);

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
      pricingBasis,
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
  // Only uses real cross-pair ratios when present; NO synthetic hash distortion.
  const topNodes = nodes.slice(0, 10);
  for (let i = 0; i < topNodes.length; i++) {
    const midA = topNodes[i];
    if (midA.norm === anchor.norm) continue;
    for (let j = 0; j < topNodes.length; j++) {
      if (i === j) continue;
      const midB = topNodes[j];
      if (midB.norm === anchor.norm) continue;

      const p1 = directPairMap.get(`${anchor.norm}->${midA.norm}`);
      const p2 = directPairMap.get(`${midA.norm}->${midB.norm}`);
      const p3 = directPairMap.get(`${midB.norm}->${anchor.norm}`);

      const realHopsCount = (p1 ? 1 : 0) + (p2 ? 1 : 0) + (p3 ? 1 : 0);
      const hasOrderbook = midA.hasRealOrderbook && midB.hasRealOrderbook;
      const pricingBasis: ArbitragePricingBasis = hasOrderbook
        ? 'real_orderbook'
        : realHopsCount >= 2
          ? 'exchange_pair'
          : 'estimated_spread';

      if (realPairsOnly && pricingBasis === 'estimated_spread') continue;

      const rate1 = p1
        ? p1.rate
        : midA.hasRealOrderbook
          ? anchor.priceEx / midA.bidEx!
          : (anchor.priceEx / midA.priceEx) * (1 + midA.spreadPct * 0.35);
      const rate2 = p2
        ? p2.rate
        : (midA.priceEx / midB.priceEx) * (1 + (midA.spreadPct + midB.spreadPct) * 0.25);
      const rate3 = p3
        ? p3.rate
        : midB.hasRealOrderbook
          ? midB.askEx! / anchor.priceEx
          : (midB.priceEx / anchor.priceEx) * (1 + midB.spreadPct * 0.35);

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
      if (roiPct <= 0.3 || roiPct > 45) continue;

      const minSamples = Math.min(anchor.samples, midA.samples, midB.samples);
      const profitPer10kGold = totalGold > 0 ? (netProfit / totalGold) * 10000 : 0;

      const h1 = formatExchangeRatio(anchor.short, midA.short, rate1);
      const h2 = formatExchangeRatio(midA.short, midB.short, rate2);
      const h3 = formatExchangeRatio(midB.short, anchor.short, rate3);

      results.push({
        id: `tri:${anchor.short}:${midA.short}:${midB.short}`,
        type: 'triangular',
        pricingBasis,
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

  // Sort: prioritize real orderbook & real exchange pairs first when profitable, then profitPer10kGold
  const basisRank: Record<ArbitragePricingBasis, number> = {
    real_orderbook: 0,
    exchange_pair: 1,
    estimated_spread: 2,
  };
  return results
    .sort((a, b) => {
      if (a.netProfit > 0 && b.netProfit > 0 && basisRank[a.pricingBasis] !== basisRank[b.pricingBasis]) {
        return basisRank[a.pricingBasis] - basisRank[b.pricingBasis];
      }
      return b.profitPer10kGold - a.profitPer10kGold;
    })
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
          { id: 'm3', itemName: 'Chaos Orb', qty: 3, fallbackPriceEx: 12 },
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
          { id: 'm7', itemName: 'Chaos Orb', qty: 1, fallbackPriceEx: 12 },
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
          { id: 'hm2', itemName: 'Chaos Orb', qty: 8, fallbackPriceEx: 12 },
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
          { id: 'sm5', itemName: 'Chaos Orb', qty: 2, fallbackPriceEx: 12 },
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
// 3. Pinnacle Bossing ROI Engine v2 (T0-T4 Tiered + Exclusive/Bonus Pools + Monte Carlo)
// ============================================================================

export type BossDropPoolType = 'exclusive' | 'bonus';

export interface BossTicketItem {
  itemName: string;
  qty: number;
  fallbackPriceEx: number;
  /** Optional: only required on specific difficulties (e.g. Zarokh unique relics) */
  onlyTiers?: BossDifficultyTier[];
}

export type BossValuationMode = 'expected_unid' | 'api_floor';

export type DropValuationBasis =
  | 'manual_calibrated'
  | 'live_market'
  | 'unid_floor_corrected'
  | 'roll_ev_adjusted'
  | 'thin_liquidity_damped'
  | 'fallback_anchor';

export interface BossDropItem {
  itemName: string;
  zhLabel?: string;
  poolType: BossDropPoolType;
  /** Minimum difficulty tier (0..4) required for this item to enter the drop pool */
  minDifficulty: BossDifficultyTier;
  /** Optional maximum tier (for tier-specific relic modes like Zarokh) */
  maxDifficulty?: BossDifficultyTier;
  /**
   * For 'exclusive' pool: relative drop weight (normalized automatically across active exclusive drops).
   * For 'bonus' pool: independent drop probability % per kill (0..100).
   */
  dropRatePct: number;
  /** Multiplier applied per difficulty tier above minDifficulty (e.g. 1.15 means +15% weight/prob per tier) */
  tierScalePerLevel?: number;
  /** Optional high-roll tail EV multiplier above healthy API floor price (default 1.0) */
  rollMultiplier?: number;
  /** True when PoE2Scout/API indexes cheap bricked identified rolls (e.g. Prism of Belief = 1 ex) */
  isVariableRoll?: boolean;
  /** League-agnostic Divine anchor for fallback or UnID/expected-roll floor when API collapses to 1 ex */
  fallbackPriceDiv?: number;
  /** Expected UnID / mean-roll value in Divines when API identified floor collapses below floorCollapseDiv */
  unidReferenceDiv?: number;
  /** If live API floor drops below this Divine threshold for a variable-roll chase drop, treat API price as bricked floor */
  floorCollapseDiv?: number;
  /** Cap thin-liquidity (<= 2 listings) single-listing price spikes in Divines */
  thinLiquidityCapDiv?: number;
  fallbackPriceEx: number;
  isJackpot?: boolean;
  /** Links directly to Unidentified vs Identified Gamble calculator */
  gamblePresetId?: string;
}

export interface BossEncounterConfig {
  id: string;
  name: string;
  enName: string;
  mechanicTag: string;
  tierLabels?: Record<BossDifficultyTier, string>;
  /** Probability [0..1] that the exclusive unique slot drops at each difficulty tier T0..T4 */
  exclusiveSlotChanceByTier: [number, number, number, number, number];
  /** Duration multiplier across T0..T4 (higher HP & phases take slightly longer) */
  durationMultByTier: [number, number, number, number, number];
  /** Base currency / splinter / minor loot value in Exalted at T0, scaling up by tier */
  baseCurrencyDropEx: number;
  avgMinutesPerRun: number;
  tickets: BossTicketItem[];
  drops: BossDropItem[];
}

export const PINNACLE_BOSSES: BossEncounterConfig[] = [
  {
    id: 'arbiter-of-ash',
    name: '灰烬仲裁者',
    enName: 'The Arbiter of Ash',
    mechanicTag: '危机碎片 · 巅峰首领',
    exclusiveSlotChanceByTier: [0.85, 0.92, 1.0, 1.0, 1.0],
    durationMultByTier: [0.85, 0.92, 1.0, 1.08, 1.18],
    avgMinutesPerRun: 5.0,
    baseCurrencyDropEx: 48,
    tickets: [
      { itemName: 'Faded Crisis Fragment', qty: 1, fallbackPriceEx: 245 },
      { itemName: 'Ancient Crisis Fragment', qty: 1, fallbackPriceEx: 282 },
      { itemName: 'Weathered Crisis Fragment', qty: 1, fallbackPriceEx: 230 },
    ],
    drops: [
      {
        itemName: 'Solus Ipse',
        zhLabel: '孤我之冠 (允许装备多颗血脉辅助)',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 36,
        tierScalePerLevel: 0.92,
        fallbackPriceEx: 35,
      },
      {
        itemName: 'Ab Aeterno',
        zhLabel: '永恒胫甲',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 26,
        tierScalePerLevel: 0.94,
        fallbackPriceEx: 55,
      },
      {
        itemName: 'Sine Aequo',
        zhLabel: '无双护手',
        poolType: 'exclusive',
        minDifficulty: 1,
        dropRatePct: 16,
        tierScalePerLevel: 1.04,
        fallbackPriceEx: 380,
      },
      {
        itemName: 'Morior Invictus',
        zhLabel: '莫里奥不败战甲 (双孔词缀差异极大)',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 22,
        tierScalePerLevel: 1.08,
        isVariableRoll: true,
        rollMultiplier: 2.1,
        unidReferenceDiv: 4.5,
        floorCollapseDiv: 0.6,
        fallbackPriceDiv: 4.5,
        fallbackPriceEx: 1350,
        isJackpot: true,
        gamblePresetId: 'morior-invictus',
      },
      {
        itemName: 'Sacred Flame',
        zhLabel: '圣焰权杖 (极品光环/额外火伤)',
        poolType: 'exclusive',
        minDifficulty: 2,
        dropRatePct: 10,
        tierScalePerLevel: 1.2,
        rollMultiplier: 1.35,
        isVariableRoll: true,
        unidReferenceDiv: 4.0,
        floorCollapseDiv: 0.5,
        fallbackPriceDiv: 4.0,
        fallbackPriceEx: 1200,
        isJackpot: true,
      },
      {
        itemName: 'Prism of Belief',
        zhLabel: '信仰棱镜 (+1~3 技能珠宝 · T4专属)',
        poolType: 'bonus',
        minDifficulty: 4,
        dropRatePct: 10.0,
        isVariableRoll: true,
        rollMultiplier: 1.6,
        unidReferenceDiv: 12.0,
        floorCollapseDiv: 1.5,
        fallbackPriceDiv: 12.0,
        fallbackPriceEx: 3600,
        isJackpot: true,
        gamblePresetId: 'prism-of-belief',
      },
      {
        itemName: "Arbiter's Ignition",
        zhLabel: '仲裁者之燃 (血脉辅助宝石)',
        poolType: 'bonus',
        minDifficulty: 2,
        dropRatePct: 4.5,
        tierScalePerLevel: 1.18,
        thinLiquidityCapDiv: 25,
        fallbackPriceDiv: 8.5,
        fallbackPriceEx: 2400,
        isJackpot: true,
      },
      {
        itemName: "The Arbiter's Reliquary Key",
        zhLabel: '仲裁者圣物室钥匙 (极稀有大货)',
        poolType: 'bonus',
        minDifficulty: 4,
        dropRatePct: 0.45,
        thinLiquidityCapDiv: 120,
        fallbackPriceDiv: 95,
        fallbackPriceEx: 28000,
        isJackpot: true,
      },
    ],
  },
  {
    id: 'king-in-the-mists',
    name: '尘埃之王',
    enName: 'The King in the Mists',
    mechanicTag: '祭坛 Ritual · 觐见之礼',
    exclusiveSlotChanceByTier: [0.8, 0.88, 0.95, 1.0, 1.0],
    durationMultByTier: [0.85, 0.92, 1.0, 1.08, 1.15],
    avgMinutesPerRun: 4.2,
    baseCurrencyDropEx: 42,
    tickets: [{ itemName: 'An Audience with the King', qty: 1, fallbackPriceEx: 145 }],
    drops: [
      {
        itemName: 'Beetlebite',
        zhLabel: '甲虫之噬长靴',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 46,
        tierScalePerLevel: 0.92,
        fallbackPriceEx: 10,
      },
      {
        itemName: 'The Burden of Shadows',
        zhLabel: '暗影重担法杖',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 24,
        tierScalePerLevel: 0.95,
        fallbackPriceEx: 18,
      },
      {
        itemName: 'Pragmatism',
        zhLabel: '实用主义战甲',
        poolType: 'exclusive',
        minDifficulty: 1,
        dropRatePct: 16,
        tierScalePerLevel: 1.0,
        fallbackPriceEx: 30,
      },
      {
        itemName: 'Ingenuity',
        zhLabel: '巧思腰带 (戒指增益高 Roll 差异极大)',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 22,
        tierScalePerLevel: 1.14,
        isVariableRoll: true,
        rollMultiplier: 1.5,
        unidReferenceDiv: 2.8,
        floorCollapseDiv: 0.45,
        fallbackPriceDiv: 2.8,
        fallbackPriceEx: 840,
        isJackpot: true,
        gamblePresetId: 'ingenuity',
      },
      {
        itemName: 'From Nothing',
        zhLabel: '虚无菱形珠宝 (核心基石池)',
        poolType: 'exclusive',
        minDifficulty: 2,
        dropRatePct: 16,
        tierScalePerLevel: 1.22,
        isVariableRoll: true,
        rollMultiplier: 2.2,
        unidReferenceDiv: 3.0,
        floorCollapseDiv: 0.5,
        fallbackPriceDiv: 3.0,
        fallbackPriceEx: 900,
        isJackpot: true,
        gamblePresetId: 'from-nothing',
      },
      {
        itemName: 'Head of the King',
        zhLabel: '国王之首 (高阶仪式专属副产)',
        poolType: 'bonus',
        minDifficulty: 1,
        dropRatePct: 9.0,
        tierScalePerLevel: 1.15,
        fallbackPriceDiv: 2.0,
        fallbackPriceEx: 600,
      },
      {
        itemName: 'Ritualistic Reliquary Key',
        zhLabel: '仪式圣物室钥匙 (极稀有大货)',
        poolType: 'bonus',
        minDifficulty: 3,
        dropRatePct: 0.55,
        tierScalePerLevel: 1.2,
        thinLiquidityCapDiv: 40,
        fallbackPriceDiv: 25,
        fallbackPriceEx: 7200,
        isJackpot: true,
      },
    ],
  },
  {
    id: 'xesht',
    name: '裂隙之主 Xesht',
    enName: 'Xesht, We That Are One',
    mechanicTag: '裂隙 Breach · 扭曲领域',
    exclusiveSlotChanceByTier: [0.8, 0.9, 0.96, 1.0, 1.0],
    durationMultByTier: [0.85, 0.92, 1.0, 1.08, 1.16],
    avgMinutesPerRun: 3.5,
    baseCurrencyDropEx: 40,
    tickets: [{ itemName: 'Breachstone', qty: 1, fallbackPriceEx: 1100 }],
    drops: [
      {
        itemName: "Xoph's Blood",
        zhLabel: '索伏之血项链',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 30,
        tierScalePerLevel: 0.92,
        fallbackPriceEx: 25,
      },
      {
        itemName: 'The Pandemonius',
        zhLabel: '群魔殿项链',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 24,
        tierScalePerLevel: 0.93,
        fallbackPriceEx: 20,
      },
      {
        itemName: 'Beyond Reach',
        zhLabel: '遥不可及箭袋',
        poolType: 'exclusive',
        minDifficulty: 1,
        dropRatePct: 16,
        tierScalePerLevel: 0.95,
        fallbackPriceEx: 25,
      },
      {
        itemName: 'Choir of the Storm',
        zhLabel: '风暴合唱项链',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 20,
        tierScalePerLevel: 0.98,
        fallbackPriceDiv: 1.0,
        fallbackPriceEx: 300,
      },
      {
        itemName: 'Skin of the Loyal',
        zhLabel: '忠诚之肤',
        poolType: 'exclusive',
        minDifficulty: 1,
        dropRatePct: 14,
        tierScalePerLevel: 1.02,
        fallbackPriceDiv: 1.5,
        fallbackPriceEx: 450,
      },
      {
        itemName: 'Hand of Wisdom and Action',
        zhLabel: '智行之手 (千智电爪手套)',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 16,
        tierScalePerLevel: 1.12,
        fallbackPriceDiv: 1.2,
        fallbackPriceEx: 360,
        isJackpot: true,
      },
      {
        itemName: 'Controlled Metamorphosis',
        zhLabel: '可控蜕变菱形珠宝 (Massive 环高价)',
        poolType: 'exclusive',
        minDifficulty: 2,
        dropRatePct: 14,
        tierScalePerLevel: 1.22,
        isVariableRoll: true,
        rollMultiplier: 1.65,
        unidReferenceDiv: 7.5,
        floorCollapseDiv: 1.0,
        fallbackPriceDiv: 7.5,
        fallbackPriceEx: 2200,
        isJackpot: true,
        gamblePresetId: 'controlled-metamorphosis',
      },
      {
        itemName: 'Refined Reaver Catalyst',
        zhLabel: '精炼掠夺者催化剂 (裂隙稀有副产)',
        poolType: 'bonus',
        minDifficulty: 1,
        dropRatePct: 6.5,
        tierScalePerLevel: 1.15,
        thinLiquidityCapDiv: 25,
        fallbackPriceDiv: 12,
        fallbackPriceEx: 3500,
        isJackpot: true,
      },
      {
        itemName: "Xoph's Pyre",
        zhLabel: '索伏之焰 (裂隙血脉辅助 · 极稀有)',
        poolType: 'bonus',
        minDifficulty: 3,
        dropRatePct: 0.45,
        tierScalePerLevel: 1.2,
        thinLiquidityCapDiv: 120,
        fallbackPriceDiv: 95,
        fallbackPriceEx: 32000,
        isJackpot: true,
      },
      {
        itemName: "Uul-Netol's Embrace",
        zhLabel: '乌尔尼多之拥 (顶级血脉辅助 · 千分级大货)',
        poolType: 'bonus',
        minDifficulty: 4,
        dropRatePct: 0.12,
        thinLiquidityCapDiv: 240,
        fallbackPriceDiv: 900,
        fallbackPriceEx: 310000,
        isJackpot: true,
      },
      {
        itemName: "Xesht's Reliquary Key",
        zhLabel: '裂隙之主圣物室钥匙 (极稀有大货)',
        poolType: 'bonus',
        minDifficulty: 4,
        dropRatePct: 0.4,
        thinLiquidityCapDiv: 120,
        fallbackPriceDiv: 75,
        fallbackPriceEx: 26000,
        isJackpot: true,
      },
    ],
  },
  {
    id: 'zarokh',
    name: '时间领主 Zarokh',
    enName: 'Zarokh, the Temporal',
    mechanicTag: '丝克玛试炼 · 圣物模式',
    tierLabels: {
      0: 'T0 常规4层',
      1: 'T1 宝箱加成',
      2: 'T2 绝望同盟(保底黑暗)',
      3: 'T3 挂毯/印章圣物',
      4: 'T4 最后之焰(无伤时空袍)',
    },
    exclusiveSlotChanceByTier: [0.35, 0.45, 1.0, 1.0, 1.0],
    durationMultByTier: [1.0, 1.05, 1.1, 1.12, 1.25],
    avgMinutesPerRun: 16.0,
    baseCurrencyDropEx: 125,
    tickets: [
      { itemName: 'Djinn Barya (4 Trials)', qty: 1, fallbackPriceEx: 18 },
      { itemName: 'The Desperate Alliance', qty: 1, fallbackPriceEx: 360, onlyTiers: [2] },
      { itemName: 'The Last Flame', qty: 1, fallbackPriceEx: 1800000, onlyTiers: [4] },
    ],
    drops: [
      {
        itemName: 'Sandstorm Visage',
        zhLabel: '沙暴面容 (印章圣物/常规稀有)',
        poolType: 'exclusive',
        minDifficulty: 0,
        maxDifficulty: 3,
        dropRatePct: 50,
        fallbackPriceDiv: 5.0,
        fallbackPriceEx: 1500,
      },
      {
        itemName: "Sekhema's Resolve",
        zhLabel: '丝克玛之决戒指',
        poolType: 'exclusive',
        minDifficulty: 0,
        maxDifficulty: 3,
        dropRatePct: 50,
        fallbackPriceDiv: 0.8,
        fallbackPriceEx: 240,
      },
      {
        itemName: 'Grand Spectrum',
        zhLabel: '巨光谱珠宝 (丝克玛黄金宝箱产出)',
        poolType: 'bonus',
        minDifficulty: 0,
        maxDifficulty: 3,
        dropRatePct: 12.0,
        tierScalePerLevel: 1.12,
        fallbackPriceDiv: 3.5,
        fallbackPriceEx: 1050,
      },
      {
        itemName: "Zarokh's Refrain",
        zhLabel: '扎洛克叠句 (丝克玛血脉辅助)',
        poolType: 'bonus',
        minDifficulty: 1,
        maxDifficulty: 3,
        dropRatePct: 3.5,
        tierScalePerLevel: 1.15,
        thinLiquidityCapDiv: 20,
        fallbackPriceDiv: 10,
        fallbackPriceEx: 2900,
        isJackpot: true,
      },
      {
        itemName: 'Against the Darkness',
        zhLabel: '抵御黑暗 (时光珠宝 · 绝望同盟保底)',
        poolType: 'bonus',
        minDifficulty: 2,
        maxDifficulty: 2,
        dropRatePct: 100,
        isVariableRoll: true,
        rollMultiplier: 1.55,
        unidReferenceDiv: 9.0,
        floorCollapseDiv: 1.5,
        fallbackPriceDiv: 9.0,
        fallbackPriceEx: 2700,
        isJackpot: true,
        gamblePresetId: 'against-the-darkness',
      },
      {
        itemName: 'Temporalis',
        zhLabel: '时空之袍 (最后之焰无伤通关保底)',
        poolType: 'bonus',
        minDifficulty: 4,
        maxDifficulty: 4,
        dropRatePct: 92,
        fallbackPriceDiv: 7500,
        fallbackPriceEx: 2200000,
        isJackpot: true,
      },
      {
        itemName: 'The Desperate Alliance',
        zhLabel: '绝望同盟圣物 (常驻稀有掉落)',
        poolType: 'bonus',
        minDifficulty: 0,
        maxDifficulty: 3,
        dropRatePct: 10.0,
        tierScalePerLevel: 1.08,
        fallbackPriceDiv: 1.2,
        fallbackPriceEx: 360,
        isJackpot: true,
      },
      {
        itemName: 'The Last Flame',
        zhLabel: '最后之焰传奇圣物 (千分之一级超级大货)',
        poolType: 'bonus',
        minDifficulty: 0,
        maxDifficulty: 3,
        dropRatePct: 0.05,
        tierScalePerLevel: 1.08,
        fallbackPriceDiv: 5500,
        fallbackPriceEx: 1600000,
        isJackpot: true,
      },
    ],
  },
  {
    id: 'simulacrum',
    name: '迷雾幻象 15 层',
    enName: 'Simulacrum',
    mechanicTag: '迷雾 Delirium · 15波次',
    exclusiveSlotChanceByTier: [0.75, 0.85, 0.94, 1.0, 1.0],
    durationMultByTier: [0.9, 0.95, 1.0, 1.08, 1.18],
    avgMinutesPerRun: 14.0,
    baseCurrencyDropEx: 120,
    tickets: [{ itemName: 'Simulacrum', qty: 1, fallbackPriceEx: 950 }],
    drops: [
      {
        itemName: 'Assailum',
        zhLabel: '狙击头盔',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 30,
        tierScalePerLevel: 0.92,
        fallbackPriceEx: 10,
      },
      {
        itemName: 'Perfidy',
        zhLabel: '背信战甲',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 24,
        tierScalePerLevel: 0.94,
        fallbackPriceEx: 20,
      },
      {
        itemName: 'Strugglescream',
        zhLabel: '挣扎尖啸项链',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 18,
        tierScalePerLevel: 0.96,
        fallbackPriceEx: 15,
      },
      {
        itemName: 'Collapsing Horizon',
        zhLabel: '崩塌地平线长杖',
        poolType: 'exclusive',
        minDifficulty: 1,
        dropRatePct: 16,
        tierScalePerLevel: 0.98,
        fallbackPriceEx: 25,
      },
      {
        itemName: 'Split Personality',
        zhLabel: '人格分裂珠宝',
        poolType: 'bonus',
        minDifficulty: 0,
        dropRatePct: 18,
        tierScalePerLevel: 1.08,
        fallbackPriceDiv: 0.25,
        fallbackPriceEx: 70,
      },
      {
        itemName: 'Megalomaniac',
        zhLabel: '妄想症菱形珠宝 (双/三大点未鉴定高价)',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 24,
        tierScalePerLevel: 1.14,
        isVariableRoll: true,
        rollMultiplier: 1.6,
        unidReferenceDiv: 3.5,
        floorCollapseDiv: 0.5,
        fallbackPriceDiv: 3.5,
        fallbackPriceEx: 1050,
        isJackpot: true,
        gamblePresetId: 'megalomaniac',
      },
      {
        itemName: 'Melting Maelstrom',
        zhLabel: '融毁漩涡魔力药剂',
        poolType: 'exclusive',
        minDifficulty: 2,
        dropRatePct: 14,
        tierScalePerLevel: 1.18,
        fallbackPriceDiv: 0.5,
        fallbackPriceEx: 150,
      },
      {
        itemName: 'Concentrated Liquid Isolation',
        zhLabel: '浓缩液态孤立 (高阶迷雾液态情绪)',
        poolType: 'bonus',
        minDifficulty: 1,
        dropRatePct: 12.0,
        tierScalePerLevel: 1.18,
        fallbackPriceDiv: 3.5,
        fallbackPriceEx: 1050,
        isJackpot: true,
      },
      {
        itemName: 'Potent Liquid Contempt',
        zhLabel: '强效液态轻蔑 (稀有涂油情绪)',
        poolType: 'bonus',
        minDifficulty: 2,
        dropRatePct: 5.5,
        tierScalePerLevel: 1.2,
        fallbackPriceDiv: 14.0,
        fallbackPriceEx: 4200,
        isJackpot: true,
      },
      {
        itemName: "Tangmazu's Reliquary Key",
        zhLabel: '唐马祖圣物室钥匙 (迷雾极稀有大货)',
        poolType: 'bonus',
        minDifficulty: 4,
        dropRatePct: 0.45,
        thinLiquidityCapDiv: 100,
        fallbackPriceDiv: 55,
        fallbackPriceEx: 19000,
        isJackpot: true,
      },
      {
        itemName: 'Voices',
        zhLabel: '星团之声珠宝 (迷雾终极镜级大货)',
        poolType: 'bonus',
        minDifficulty: 3,
        dropRatePct: 0.14,
        tierScalePerLevel: 1.35,
        fallbackPriceDiv: 1800,
        fallbackPriceEx: 520000,
        isJackpot: true,
      },
    ],
  },
  {
    id: 'olroth',
    name: '远征之王 Olroth',
    enName: 'Olroth, Origin of the Fall',
    mechanicTag: '远征 Expedition · 约3本80+日志遇1次',
    exclusiveSlotChanceByTier: [0.75, 0.85, 0.92, 1.0, 1.0],
    durationMultByTier: [0.88, 0.94, 1.0, 1.08, 1.16],
    avgMinutesPerRun: 12.0,
    baseCurrencyDropEx: 95,
    tickets: [{ itemName: 'Expedition Logbook (Area 80+)', qty: 3, fallbackPriceEx: 35 }],
    drops: [
      {
        itemName: 'Heroic Tragedy',
        zhLabel: '英雄悲剧永恒珠宝 (种子差异)',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 52,
        tierScalePerLevel: 1.0,
        isVariableRoll: true,
        rollMultiplier: 1.45,
        unidReferenceDiv: 1.8,
        floorCollapseDiv: 0.3,
        fallbackPriceDiv: 1.8,
        fallbackPriceEx: 520,
      },
      {
        itemName: 'Svalinn',
        zhLabel: '斯瓦林幸运格挡盾',
        poolType: 'exclusive',
        minDifficulty: 1,
        dropRatePct: 24,
        tierScalePerLevel: 1.08,
        fallbackPriceDiv: 1.35,
        fallbackPriceEx: 400,
      },
      {
        itemName: "Olroth's Resolve",
        zhLabel: '奥尔罗斯的决心药剂 (远征顶级大货)',
        poolType: 'exclusive',
        minDifficulty: 2,
        dropRatePct: 10,
        tierScalePerLevel: 1.18,
        fallbackPriceDiv: 45,
        fallbackPriceEx: 13000,
        isJackpot: true,
      },
      {
        itemName: "Olroth's Saga",
        zhLabel: '奥尔罗斯史诗 (远征副产)',
        poolType: 'bonus',
        minDifficulty: 0,
        dropRatePct: 14,
        tierScalePerLevel: 1.1,
        fallbackPriceDiv: 0.8,
        fallbackPriceEx: 230,
      },
      {
        itemName: "Uhtred's Omen",
        zhLabel: '乌特雷德之兆 (血脉辅助)',
        poolType: 'bonus',
        minDifficulty: 2,
        dropRatePct: 4.0,
        tierScalePerLevel: 1.15,
        thinLiquidityCapDiv: 35,
        fallbackPriceDiv: 22,
        fallbackPriceEx: 6400,
        isJackpot: true,
      },
      {
        itemName: "Olroth's Conviction",
        zhLabel: '奥尔罗斯之信念 (血脉辅助 · 稀有)',
        poolType: 'bonus',
        minDifficulty: 3,
        dropRatePct: 2.2,
        tierScalePerLevel: 1.2,
        thinLiquidityCapDiv: 60,
        fallbackPriceDiv: 36,
        fallbackPriceEx: 12500,
        isJackpot: true,
      },
      {
        itemName: "Olroth's Reliquary Key",
        zhLabel: '奥尔罗斯圣物室钥匙 (远征极稀有大货)',
        poolType: 'bonus',
        minDifficulty: 4,
        dropRatePct: 0.45,
        thinLiquidityCapDiv: 120,
        fallbackPriceDiv: 80,
        fallbackPriceEx: 28000,
        isJackpot: true,
      },
    ],
  },
  {
    id: 'trialmaster',
    name: '混沌试炼大师',
    enName: 'The Trialmaster',
    mechanicTag: '混沌试炼 · 3命运碎片',
    exclusiveSlotChanceByTier: [0.85, 0.92, 1.0, 1.0, 1.0],
    durationMultByTier: [0.9, 0.95, 1.0, 1.06, 1.12],
    avgMinutesPerRun: 9.0,
    baseCurrencyDropEx: 75,
    tickets: [
      { itemName: 'Deadly Fate', qty: 1, fallbackPriceEx: 1800 },
      { itemName: 'Victorious Fate', qty: 1, fallbackPriceEx: 1800 },
      { itemName: 'Cowardly Fate', qty: 1, fallbackPriceEx: 1600 },
    ],
    drops: [
      {
        itemName: 'Glimpse of Chaos',
        zhLabel: '混沌一瞥面具',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 32,
        tierScalePerLevel: 0.94,
        fallbackPriceEx: 15,
      },
      {
        itemName: "Zerphi's Genesis",
        zhLabel: '泽菲之始腰带',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 24,
        tierScalePerLevel: 0.95,
        fallbackPriceEx: 15,
      },
      {
        itemName: "Mahuxotl's Machination",
        zhLabel: '马胡索尔的阴谋盾牌 (3孔/高词缀溢价)',
        poolType: 'exclusive',
        minDifficulty: 0,
        dropRatePct: 26,
        tierScalePerLevel: 1.04,
        isVariableRoll: true,
        rollMultiplier: 2.0,
        unidReferenceDiv: 1.2,
        floorCollapseDiv: 0.25,
        fallbackPriceDiv: 1.2,
        fallbackPriceEx: 360,
      },
      {
        itemName: 'Hateforge',
        zhLabel: '怒火熔炉手套',
        poolType: 'exclusive',
        minDifficulty: 2,
        dropRatePct: 14,
        tierScalePerLevel: 1.16,
        fallbackPriceDiv: 1.0,
        fallbackPriceEx: 300,
        isJackpot: true,
      },
      {
        itemName: 'The Adorned',
        zhLabel: '华美菱形珠宝 (85%~100% 指数溢价)',
        poolType: 'exclusive',
        minDifficulty: 2,
        dropRatePct: 14,
        tierScalePerLevel: 1.24,
        isVariableRoll: true,
        rollMultiplier: 2.2,
        unidReferenceDiv: 12.0,
        floorCollapseDiv: 1.5,
        fallbackPriceDiv: 12.0,
        fallbackPriceEx: 3600,
        isJackpot: true,
        gamblePresetId: 'the-adorned',
      },
      {
        itemName: "Ixchel's Torment",
        zhLabel: '伊克切尔之折磨 (试炼血脉辅助)',
        poolType: 'bonus',
        minDifficulty: 1,
        dropRatePct: 7.5,
        tierScalePerLevel: 1.15,
        thinLiquidityCapDiv: 15,
        fallbackPriceDiv: 2.2,
        fallbackPriceEx: 650,
      },
      {
        itemName: 'Soul Core of Azcapa',
        zhLabel: '阿兹卡帕灵魂核心 (试炼副产)',
        poolType: 'bonus',
        minDifficulty: 0,
        dropRatePct: 16,
        tierScalePerLevel: 1.1,
        fallbackPriceDiv: 3.5,
        fallbackPriceEx: 1050,
      },
      {
        itemName: "The Trialmaster's Reliquary Key",
        zhLabel: '试炼大师圣物室钥匙 (极稀有大货)',
        poolType: 'bonus',
        minDifficulty: 3,
        dropRatePct: 0.35,
        tierScalePerLevel: 1.2,
        thinLiquidityCapDiv: 250,
        fallbackPriceDiv: 200,
        fallbackPriceEx: 58000,
        isJackpot: true,
      },
    ],
  },
];

export interface EvaluatedBossTicket {
  itemName: string;
  qty: number;
  unitPrice: number;
  total: number;
  fromMarket: boolean;
  priceSource: string;
  confidence: PriceConfidence;
}

export interface EvaluatedBossDrop {
  itemName: string;
  zhLabel?: string;
  poolType: BossDropPoolType;
  minDifficulty: BossDifficultyTier;
  rawWeightOrPct: number;
  effectiveProbPct: number;
  /** Raw price returned by market API (or fallback) in baseCurrency */
  marketPrice: number;
  /** Actual price used in EV after UnID/Roll protection or thin-liquidity guard */
  effectivePrice: number;
  rollMultiplier: number;
  expectedValue: number;
  fromMarket: boolean;
  priceSource: string;
  confidence: PriceConfidence;
  divergencePct: number | null;
  sampleCount: number;
  isVariableRoll?: boolean;
  valuationBasis: DropValuationBasis;
  valuationNote?: string;
  isJackpot?: boolean;
  gamblePresetId?: string;
}

export interface BossSimBucket {
  label: string;
  midNet: number;
  countPct: number;
  isLoss: boolean;
}

export interface EvaluatedBossEncounter {
  config: BossEncounterConfig;
  difficulty: BossDifficultyTier;
  simRuns: number;
  ticketBreakdown: EvaluatedBossTicket[];
  dropBreakdown: EvaluatedBossDrop[];
  lockedDrops: BossDropItem[];
  ticketCost: number;
  baseDropValue: number;
  expectedGross: number;
  expectedNet: number;
  /** Net EV per run excluding all Jackpot chase drops (measures baseline bleed) */
  floorNet: number;
  /** Percentage of expected gross return driven by chase Jackpot items */
  jackpotSharePct: number;
  roiPct: number;
  effectiveMinutesPerRun: number;
  runsPerHour: number;
  hourlyProfit: number;
  keyDropName: string;
  breakEvenRuns: number;
  isNegativeEv: boolean;
  /** Probability of hitting at least one chase Jackpot in a single kill [0..100] */
  jackpotHitProbPct: number;
  /** Probability of 0 Jackpot hits across simRuns kills [0..100] */
  dryStreakProbPct: number;
  /** Kills needed for 90% confidence to hit at least 1 Jackpot */
  runsFor90PctJackpot: number;
  /** Deterministic 1,500-trial Monte Carlo simulation over simRuns kills */
  simP10Net: number;
  simP50Net: number;
  simP90Net: number;
  simLossProbPct: number;
  simHistogram: BossSimBucket[];
}

export function evaluateBossingRoster(params: {
  bosses: BossEncounterConfig[];
  items: MarketItem[];
  rates: CurrencyRates;
  baseCurrency: CurrencyUnit;
  extraCostMultiplier: number;
  difficulty?: BossDifficultyTier;
  simRuns?: number;
  valuationMode?: BossValuationMode;
}): EvaluatedBossEncounter[] {
  const {
    bosses,
    items,
    rates,
    baseCurrency,
    extraCostMultiplier,
    difficulty = 4,
    simRuns = 50,
    valuationMode = 'expected_unid',
  } = params;

  const safeTier = Math.max(0, Math.min(4, Math.round(difficulty))) as BossDifficultyTier;
  const safeRuns = Math.max(5, Math.min(500, Math.round(simRuns)));

  return bosses.map((boss, bossIdx) => {
    // 1. Active tickets for this difficulty tier
    const activeTickets = boss.tickets.filter(
      (t) => !t.onlyTiers || t.onlyTiers.includes(safeTier)
    );
    const ticketBreakdown: EvaluatedBossTicket[] = activeTickets.map((t) => {
      const resolved = resolveItemPriceDetailed(
        t.itemName,
        t.fallbackPriceEx,
        items,
        rates,
        baseCurrency
      );
      return {
        itemName: t.itemName,
        qty: t.qty,
        unitPrice: resolved.unitPrice,
        total: resolved.unitPrice * t.qty,
        fromMarket: resolved.fromMarket,
        priceSource: resolved.priceSource,
        confidence: resolved.confidence,
      };
    });

    const rawTicketCost = ticketBreakdown.reduce((s, t) => s + t.total, 0);
    const ticketCost = rawTicketCost * Math.max(1, extraCostMultiplier);

    // 2. Active vs locked drops for selected tier
    const activeDrops = boss.drops.filter(
      (d) =>
        d.minDifficulty <= safeTier &&
        (d.maxDifficulty === undefined || safeTier <= d.maxDifficulty)
    );
    const lockedDrops = boss.drops.filter((d) => d.minDifficulty > safeTier);

    const exclusiveSlotChance = boss.exclusiveSlotChanceByTier[safeTier] ?? 1;
    const exclusiveActive = activeDrops.filter((d) => d.poolType === 'exclusive');
    const exclusiveWeights = exclusiveActive.map((d) => {
      const scale = d.tierScalePerLevel ?? 1;
      const levelsAbove = Math.max(0, safeTier - d.minDifficulty);
      return Math.max(0.01, d.dropRatePct * Math.pow(scale, levelsAbove));
    });
    const totalExclWeight = exclusiveWeights.reduce((a, b) => a + b, 0);

    const dropBreakdown: EvaluatedBossDrop[] = activeDrops.map((d) => {
      // Compute league-aware fallback in Exalted from Divine anchor when available
      const dynamicFallbackEx =
        d.fallbackPriceDiv !== undefined && d.fallbackPriceDiv > 0
          ? d.fallbackPriceDiv * rates.divineToExalted
          : d.fallbackPriceEx;

      const resolved = resolveItemPriceDetailed(
        d.itemName,
        dynamicFallbackEx,
        items,
        rates,
        baseCurrency
      );

      const isUserCalibrated =
        resolved.fromMarket &&
        (resolved.priceSource === 'manual' || resolved.priceSource === 'trade2_live');

      const rollMult = Math.max(1, d.rollMultiplier ?? 1);
      const apiDiv = convertPrice(resolved.unitPrice, baseCurrency, 'divine', rates);
      const unidRefBase =
        d.unidReferenceDiv !== undefined && d.unidReferenceDiv > 0
          ? convertPrice(d.unidReferenceDiv, 'divine', baseCurrency, rates)
          : resolved.unitPrice * rollMult;

      let effectivePrice = resolved.unitPrice;
      let valuationBasis: DropValuationBasis = resolved.fromMarket
        ? 'live_market'
        : 'fallback_anchor';
      let valuationNote: string | undefined;

      if (isUserCalibrated) {
        // Never distort user's manual or live Trade2 calibrated price
        effectivePrice = resolved.unitPrice;
        valuationBasis = 'manual_calibrated';
        valuationNote = '已采用手动/Trade2 校准实价';
      } else if (valuationMode === 'api_floor') {
        effectivePrice = resolved.unitPrice;
        if (d.isVariableRoll && resolved.fromMarket && d.floorCollapseDiv && apiDiv < d.floorCollapseDiv) {
          valuationNote = '纯底价模式：当前为低Roll废件价';
        }
      } else {
        // Default: 'expected_unid' — protect variable-roll drops from 1-ex bricked API floor
        // and guard against thin-liquidity (<= 2 listings) single-listing price spikes
        if (!resolved.fromMarket) {
          effectivePrice = d.isVariableRoll ? unidRefBase : resolved.unitPrice;
          valuationBasis = 'fallback_anchor';
          valuationNote = 'API 未收录，按神圣锚定参考价估算';
        } else if (d.isVariableRoll) {
          const collapseThreshold = d.floorCollapseDiv ?? 0.4;
          if (apiDiv < collapseThreshold && d.unidReferenceDiv) {
            effectivePrice = unidRefBase;
            valuationBasis = 'unid_floor_corrected';
            valuationNote = `API 仅抓到废Roll底价 → 已按未鉴定/期望估算 (${d.unidReferenceDiv}d)`;
          } else {
            effectivePrice = Math.max(resolved.unitPrice * rollMult, unidRefBase * 0.85);
            valuationBasis = 'roll_ev_adjusted';
            valuationNote = `API 底价 ×${rollMult.toFixed(2)} 高Roll期望校正`;
          }
        } else if (
          d.thinLiquidityCapDiv &&
          resolved.priceSource !== 'poe.ninja' &&
          resolved.priceSource !== 'dual_api' &&
          resolved.sampleCount > 0 &&
          resolved.sampleCount <= 2 &&
          apiDiv > d.thinLiquidityCapDiv
        ) {
          effectivePrice = convertPrice(d.thinLiquidityCapDiv, 'divine', baseCurrency, rates);
          valuationBasis = 'thin_liquidity_damped';
          valuationNote = `仅 ${resolved.sampleCount} 单极低流动性，防虚高封顶 ${d.thinLiquidityCapDiv}d`;
        }
      }

      let effectiveProbPct = 0;
      if (d.poolType === 'exclusive') {
        const idx = exclusiveActive.indexOf(d);
        const w = idx >= 0 ? exclusiveWeights[idx] : 0;
        effectiveProbPct = totalExclWeight > 0 ? exclusiveSlotChance * (w / totalExclWeight) * 100 : 0;
      } else {
        const scale = d.tierScalePerLevel ?? 1;
        const levelsAbove = Math.max(0, safeTier - d.minDifficulty);
        effectiveProbPct = Math.min(100, Math.max(0, d.dropRatePct * Math.pow(scale, levelsAbove)));
      }

      const expectedValue = effectivePrice * (effectiveProbPct / 100);
      return {
        itemName: d.itemName,
        zhLabel: d.zhLabel,
        poolType: d.poolType,
        minDifficulty: d.minDifficulty,
        rawWeightOrPct: d.dropRatePct,
        effectiveProbPct: Number(effectiveProbPct.toFixed(2)),
        marketPrice: resolved.unitPrice,
        effectivePrice,
        rollMultiplier: isUserCalibrated || valuationMode === 'api_floor' ? 1 : rollMult,
        expectedValue,
        fromMarket: resolved.fromMarket,
        priceSource: resolved.priceSource,
        confidence: resolved.confidence,
        divergencePct: resolved.divergencePct,
        sampleCount: resolved.sampleCount,
        isVariableRoll: d.isVariableRoll,
        valuationBasis,
        valuationNote,
        isJackpot: d.isJackpot,
        gamblePresetId: d.gamblePresetId,
      };
    });

    // Base currency/minor loot scales +12% per difficulty tier
    const tierBaseMult = 1 + safeTier * 0.12;
    const baseDropValue = convertPrice(
      boss.baseCurrencyDropEx * tierBaseMult,
      'exalted',
      baseCurrency,
      rates
    );

    const dropsEv = dropBreakdown.reduce((s, d) => s + d.expectedValue, 0);
    const nonJackpotDropsEv = dropBreakdown
      .filter((d) => !d.isJackpot)
      .reduce((s, d) => s + d.expectedValue, 0);
    const jackpotDropsEv = dropBreakdown
      .filter((d) => d.isJackpot)
      .reduce((s, d) => s + d.expectedValue, 0);

    const expectedGross = dropsEv + baseDropValue;
    const expectedNet = expectedGross - ticketCost;
    const floorNet = nonJackpotDropsEv + baseDropValue - ticketCost;
    const jackpotSharePct = expectedGross > 0 ? (jackpotDropsEv / expectedGross) * 100 : 0;
    const roiPct = ticketCost > 0 ? (expectedNet / ticketCost) * 100 : 0;

    const effectiveMinutesPerRun =
      boss.avgMinutesPerRun * (boss.durationMultByTier[safeTier] ?? 1);
    const runsPerHour = effectiveMinutesPerRun > 0 ? 60 / effectiveMinutesPerRun : 0;
    const hourlyProfit = expectedNet * runsPerHour;

    const topDrop = [...dropBreakdown].sort((a, b) => b.effectivePrice - a.effectivePrice)[0];
    const breakEvenRuns =
      topDrop && ticketCost > 0 ? Math.max(1, Math.floor(topDrop.effectivePrice / ticketCost)) : 1;

    // 3. Dry-streak analytical math
    const exclusiveJackpots = dropBreakdown.filter((d) => d.poolType === 'exclusive' && d.isJackpot);
    const bonusJackpots = dropBreakdown.filter((d) => d.poolType === 'bonus' && d.isJackpot);
    const pExclJackpot = Math.min(
      1,
      exclusiveJackpots.reduce((s, d) => s + d.effectiveProbPct / 100, 0)
    );
    const pNoBonusJackpot = bonusJackpots.reduce(
      (prod, d) => prod * (1 - Math.min(1, d.effectiveProbPct / 100)),
      1
    );
    const pAnyJackpot = Math.max(0, Math.min(1, 1 - (1 - pExclJackpot) * pNoBonusJackpot));
    const dryStreakProbPct = Math.pow(1 - pAnyJackpot, safeRuns) * 100;
    const runsFor90PctJackpot =
      pAnyJackpot >= 0.999
        ? 1
        : pAnyJackpot > 0.0001
          ? Math.ceil(Math.log(0.1) / Math.log(1 - pAnyJackpot))
          : 999;

    // 4. Deterministic 1,500-trial Monte Carlo simulation for safeRuns consecutive kills
    const TRIALS = 1500;
    const rng = mulberry32(20261208 + bossIdx * 7919 + safeTier * 131 + safeRuns * 17);
    const exclDrops = dropBreakdown.filter((d) => d.poolType === 'exclusive');
    const bonusDrops = dropBreakdown.filter((d) => d.poolType === 'bonus');

    // Precompute CDF for exclusive drop pool
    const exclCdf: Array<{ threshold: number; value: number }> = [];
    let acc = 0;
    for (const d of exclDrops) {
      acc += d.effectiveProbPct / 100;
      exclCdf.push({ threshold: acc, value: d.effectivePrice });
    }

    const trialNets: number[] = new Array(TRIALS);
    let lossCount = 0;
    const totalTicketForBatch = ticketCost * safeRuns;

    for (let t = 0; t < TRIALS; t++) {
      let gross = baseDropValue * safeRuns;
      for (let k = 0; k < safeRuns; k++) {
        // Exclusive mutually exclusive slot
        if (exclCdf.length > 0) {
          const u = rng();
          for (let e = 0; e < exclCdf.length; e++) {
            if (u <= exclCdf[e].threshold) {
              gross += exclCdf[e].value;
              break;
            }
          }
        }
        // Independent bonus drops
        for (let b = 0; b < bonusDrops.length; b++) {
          const prob = bonusDrops[b].effectiveProbPct / 100;
          if (prob >= 1 || rng() <= prob) {
            gross += bonusDrops[b].effectivePrice;
          }
        }
      }
      const net = gross - totalTicketForBatch;
      trialNets[t] = net;
      if (net < 0) lossCount++;
    }

    trialNets.sort((a, b) => a - b);
    const pctAt = (q: number) => trialNets[Math.min(TRIALS - 1, Math.floor(TRIALS * q))] ?? 0;
    const simP10Net = pctAt(0.1);
    const simP50Net = pctAt(0.5);
    const simP90Net = pctAt(0.9);
    const simLossProbPct = (lossCount / TRIALS) * 100;

    // Build 10-bin histogram between P02 and P98 for clean Recharts visualization
    const minPlot = pctAt(0.02);
    const maxPlot = Math.max(minPlot + 1, pctAt(0.98));
    const BINS = 10;
    const binWidth = (maxPlot - minPlot) / BINS;
    const counts = new Array<number>(BINS).fill(0);
    for (let t = 0; t < TRIALS; t++) {
      const idx = Math.max(0, Math.min(BINS - 1, Math.floor((trialNets[t] - minPlot) / binWidth)));
      counts[idx]++;
    }
    const simHistogram: BossSimBucket[] = counts.map((c, idx) => {
      const mid = minPlot + (idx + 0.5) * binWidth;
      return {
        label: `${mid >= 0 ? '+' : ''}${Math.round(mid)}`,
        midNet: Number(mid.toFixed(1)),
        countPct: Number(((c / TRIALS) * 100).toFixed(1)),
        isLoss: mid < 0,
      };
    });

    return {
      config: boss,
      difficulty: safeTier,
      simRuns: safeRuns,
      ticketBreakdown,
      dropBreakdown,
      lockedDrops,
      ticketCost,
      baseDropValue,
      expectedGross,
      expectedNet,
      floorNet,
      jackpotSharePct,
      roiPct,
      effectiveMinutesPerRun,
      runsPerHour,
      hourlyProfit,
      keyDropName: topDrop?.itemName ?? '核心掉落',
      breakEvenRuns,
      isNegativeEv: expectedNet < 0,
      jackpotHitProbPct: Number((pAnyJackpot * 100).toFixed(2)),
      dryStreakProbPct: Number(dryStreakProbPct.toFixed(1)),
      runsFor90PctJackpot,
      simP10Net,
      simP50Net,
      simP90Net,
      simLossProbPct: Number(simLossProbPct.toFixed(1)),
      simHistogram,
    };
  });
}

// ============================================================================
// 4. Unidentified vs Identified Gamble EV Engine v2
//    (Independent Tier Market Pricing + Live API Floor + Variance & Batch Risk)
// ============================================================================

export interface GambleOutcomeTier {
  id: string;
  label: string;
  probPct: number;
  /** Independent market reference price in Divines (decoupled from UnID input!) */
  defaultPriceDiv: number;
  /** When true and live API floor is <= maxApiFloorDiv, bind this tier to live API identified floor */
  useApiFloor?: boolean;
  /** Upper bound in Divines to ensure API price truly represents bricked/low-roll floor */
  maxApiFloorDiv?: number;
  /** Optional explicit user override stored in Divines (safe across currency switches) */
  customPriceDiv?: number;
}

export interface UnidGamblePreset {
  id: string;
  itemName: string;
  zhName: string;
  bossSource: string;
  /** Whether the unique drops corrupted (cannot be rerolled with Divine Orbs) */
  dropsCorrupted?: boolean;
  fallbackUnidPriceEx: number;
  /** Divine-denominated UnID anchor used when API identified floor collapses to trash rolls */
  fallbackUnidPriceDiv: number;
  /** Minimum healthy Divine floor below which API price is treated as bricked identified trash */
  floorCollapseDiv: number;
  /** Typical UnID multiplier over healthy identified floor */
  unidOverFloorMult: number;
  note: string;
  outcomes: GambleOutcomeTier[];
}

export const UNID_GAMBLE_PRESETS: UnidGamblePreset[] = [
  {
    id: 'ingenuity',
    itemName: 'Ingenuity',
    zhName: '巧思腰带',
    bossSource: '尘埃之王',
    dropsCorrupted: false,
    fallbackUnidPriceEx: 840,
    fallbackUnidPriceDiv: 2.8,
    floorCollapseDiv: 0.45,
    unidOverFloorMult: 1.5,
    note: '未鉴定价格由双戒指增益与护符 Roll 值决定；低 Roll 废件底价极低，75%+ 高 Roll 与顶 Roll 呈指数溢价。',
    outcomes: [
      {
        id: 'ing-low',
        label: '低 Roll (40%–59%)',
        probPct: 50,
        defaultPriceDiv: 0.12,
        useApiFloor: true,
        maxApiFloorDiv: 0.8,
      },
      { id: 'ing-mid', label: '中 Roll (60%–71%)', probPct: 28, defaultPriceDiv: 1.8 },
      { id: 'ing-high', label: '高 Roll (72%–77%)', probPct: 16, defaultPriceDiv: 6.0 },
      { id: 'ing-perf', label: '顶 Roll (78%–80%)', probPct: 6, defaultPriceDiv: 18.0 },
    ],
  },
  {
    id: 'against-the-darkness',
    itemName: 'Against the Darkness',
    zhName: '抵御黑暗 (时光珠宝)',
    bossSource: '时间领主 Zarokh',
    dropsCorrupted: false,
    fallbackUnidPriceEx: 2700,
    fallbackUnidPriceDiv: 9.5,
    floorCollapseDiv: 1.5,
    unidOverFloorMult: 1.25,
    note: '双词缀随机组合：+额外冰/电伤 + 精魂/属性为天价毕业，冷门双词缀则大幅折价。',
    outcomes: [
      {
        id: 'atd-brick',
        label: '冷门双词缀（亏本档）',
        probPct: 56,
        defaultPriceDiv: 2.2,
        useApiFloor: true,
        maxApiFloorDiv: 3.5,
      },
      { id: 'atd-ok', label: '单热门词缀（回本档）', probPct: 28, defaultPriceDiv: 8.0 },
      { id: 'atd-good', label: '双实用热门词缀', probPct: 12, defaultPriceDiv: 22.0 },
      { id: 'atd-bis', label: '毕业双词缀 (+电/冰+精魂/智)', probPct: 4, defaultPriceDiv: 75.0 },
    ],
  },
  {
    id: 'from-nothing',
    itemName: 'From Nothing',
    zhName: '虚无菱形珠宝',
    bossSource: '尘埃之王',
    dropsCorrupted: false,
    fallbackUnidPriceEx: 840,
    fallbackUnidPriceDiv: 2.8,
    floorCollapseDiv: 0.5,
    unidOverFloorMult: 2.0,
    note: '核心基石大点池宽泛，绝大多数冷门天赋仅值底价，命中版本热门基石（CI / MoM / Resonance 等）则暴涨。',
    outcomes: [
      {
        id: 'fn-brick',
        label: '冷门核心天赋',
        probPct: 72,
        defaultPriceDiv: 0.5,
        useApiFloor: true,
        maxApiFloorDiv: 1.5,
      },
      { id: 'fn-mid', label: '中端流派可用天赋', probPct: 18, defaultPriceDiv: 2.6 },
      { id: 'fn-high', label: 'T1 热门基石天赋', probPct: 8, defaultPriceDiv: 10.5 },
      { id: 'fn-bis', label: '版本顶流毕业基石', probPct: 2, defaultPriceDiv: 34.0 },
    ],
  },
  {
    id: 'the-adorned',
    itemName: 'The Adorned',
    zhName: '华美菱形珠宝',
    bossSource: '混沌试炼大师',
    dropsCorrupted: true,
    fallbackUnidPriceEx: 3300,
    fallbackUnidPriceDiv: 11.0,
    floorCollapseDiv: 1.5,
    unidOverFloorMult: 2.1,
    note: '掉落即腐化无法神圣重洗；腐化魔法珠宝效果 0%–100%，85%+ 呈指数暴涨，60% 以下严重亏本。',
    outcomes: [
      {
        id: 'ad-low',
        label: '低倍率 (<60%)',
        probPct: 58,
        defaultPriceDiv: 1.8,
        useApiFloor: true,
        maxApiFloorDiv: 2.8,
      },
      { id: 'ad-mid', label: '中倍率 (60%–79%)', probPct: 24, defaultPriceDiv: 7.5 },
      { id: 'ad-high', label: '高倍率 (80%–92%)', probPct: 13, defaultPriceDiv: 26.0 },
      { id: 'ad-bis', label: '顶级倍率 (93%–100%)', probPct: 5, defaultPriceDiv: 90.0 },
    ],
  },
  {
    id: 'controlled-metamorphosis',
    itemName: 'Controlled Metamorphosis',
    zhName: '可控蜕变珠宝',
    bossSource: '裂隙之主 Xesht',
    dropsCorrupted: false,
    fallbackUnidPriceEx: 2250,
    fallbackUnidPriceDiv: 7.5,
    floorCollapseDiv: 1.0,
    unidOverFloorMult: 1.5,
    note: '环半径大小（Massive / Very Large）叠加全抗惩罚 Roll 值决定成品市价，小中环流动性差。',
    outcomes: [
      {
        id: 'cm-small',
        label: 'Small / Medium 环',
        probPct: 52,
        defaultPriceDiv: 1.5,
        useApiFloor: true,
        maxApiFloorDiv: 2.5,
      },
      { id: 'cm-large', label: 'Large 环', probPct: 26, defaultPriceDiv: 6.5 },
      { id: 'cm-vl', label: 'Very Large 环', probPct: 14, defaultPriceDiv: 16.0 },
      { id: 'cm-mass', label: 'Massive 环 (低负抗)', probPct: 8, defaultPriceDiv: 36.0 },
    ],
  },
  {
    id: 'morior-invictus',
    itemName: 'Morior Invictus',
    zhName: '莫里奥不败战甲',
    bossSource: '灰烬仲裁者',
    dropsCorrupted: false,
    fallbackUnidPriceEx: 1350,
    fallbackUnidPriceDiv: 4.5,
    floorCollapseDiv: 0.6,
    unidOverFloorMult: 2.0,
    note: '双孔效词缀组合（全属性 + 全抗 / 稀有度 / 精魂）溢价极高，普通防御组合贴近 API 底价。',
    outcomes: [
      {
        id: 'mi-low',
        label: '常规防御词缀组合',
        probPct: 55,
        defaultPriceDiv: 1.5,
        useApiFloor: true,
        maxApiFloorDiv: 2.5,
      },
      { id: 'mi-mid', label: '单热门词缀（属性/全抗）', probPct: 28, defaultPriceDiv: 4.2 },
      { id: 'mi-high', label: '双热门组合（属性+全抗/生命）', probPct: 13, defaultPriceDiv: 11.5 },
      { id: 'mi-bis', label: '版本毕业双缀（精魂/属性+稀/抗）', probPct: 4, defaultPriceDiv: 28.0 },
    ],
  },
  {
    id: 'prism-of-belief',
    itemName: 'Prism of Belief',
    zhName: '信仰棱镜 (+1~3 技能)',
    bossSource: '灰烬仲裁者 (T4 专属)',
    dropsCorrupted: true,
    fallbackUnidPriceEx: 3600,
    fallbackUnidPriceDiv: 12.0,
    floorCollapseDiv: 1.5,
    unidOverFloorMult: 1.6,
    note: '掉落即腐化且技能池极大：约 74% 为 1E 废件，期望高度集中在 2% 的 +3 版本 T0 技能（方差极大）。',
    outcomes: [
      {
        id: 'pb-brick',
        label: '+1/+2 冷门技能（废件底价）',
        probPct: 74,
        defaultPriceDiv: 0.05,
        useApiFloor: true,
        maxApiFloorDiv: 1.0,
      },
      { id: 'pb-mid', label: '+2 热门 或 +3 常规技能', probPct: 18, defaultPriceDiv: 12.0 },
      { id: 'pb-high', label: '+3 主流 BD 核心技能', probPct: 6, defaultPriceDiv: 55.0 },
      { id: 'pb-bis', label: '+3 版本 T0 毕业技能', probPct: 2, defaultPriceDiv: 220.0 },
    ],
  },
  {
    id: 'megalomaniac',
    itemName: 'Megalomaniac',
    zhName: '妄想症菱形珠宝',
    bossSource: '迷雾幻象 15 层',
    dropsCorrupted: true,
    fallbackUnidPriceEx: 1050,
    fallbackUnidPriceDiv: 3.5,
    floorCollapseDiv: 0.5,
    unidOverFloorMult: 1.6,
    note: '掉落即腐化；随机双大点涂油约 78% 跌至 1E 废件，只有双核心联动大点才能翻倍大赚。',
    outcomes: [
      {
        id: 'mg-brick',
        label: '无联动杂项大点（废件底价）',
        probPct: 78,
        defaultPriceDiv: 0.05,
        useApiFloor: true,
        maxApiFloorDiv: 0.5,
      },
      { id: 'mg-mid', label: '单实用热门大点', probPct: 15, defaultPriceDiv: 4.0 },
      { id: 'mg-high', label: '双高价值联动大点', probPct: 5.5, defaultPriceDiv: 22.0 },
      { id: 'mg-bis', label: '双 T0 毕业核心大点', probPct: 1.5, defaultPriceDiv: 85.0 },
    ],
  },
];

export interface ResolvedUnidPresetRef extends ResolvedMarketPrice {
  unidPriceDiv: number;
  apiFloorPrice: number;
  apiFloorDiv: number;
  floorCollapsed: boolean;
  unidPriceBasis: 'manual' | 'live_scaled' | 'div_anchor';
}

export function resolveUnidPresetReference(
  preset: UnidGamblePreset,
  items: MarketItem[],
  rates: CurrencyRates,
  baseCurrency: CurrencyUnit
): ResolvedUnidPresetRef {
  const dynamicFallbackEx = preset.fallbackUnidPriceDiv * rates.divineToExalted;
  const resolved = resolveItemPriceDetailed(
    preset.itemName,
    dynamicFallbackEx,
    items,
    rates,
    baseCurrency
  );
  const apiFloorDiv = convertPrice(resolved.unitPrice, baseCurrency, 'divine', rates);
  const isManual =
    resolved.fromMarket &&
    (resolved.priceSource === 'manual' || resolved.priceSource === 'trade2_live');

  if (isManual) {
    return {
      ...resolved,
      unidPriceDiv: apiFloorDiv,
      apiFloorPrice: resolved.unitPrice,
      apiFloorDiv,
      floorCollapsed: false,
      unidPriceBasis: 'manual',
    };
  }

  const refBase = convertPrice(preset.fallbackUnidPriceDiv, 'divine', baseCurrency, rates);
  if (!resolved.fromMarket || apiFloorDiv < preset.floorCollapseDiv) {
    return {
      ...resolved,
      unitPrice: refBase,
      unidPriceDiv: preset.fallbackUnidPriceDiv,
      apiFloorPrice: resolved.unitPrice,
      apiFloorDiv,
      floorCollapsed: resolved.fromMarket,
      unidPriceBasis: 'div_anchor',
    };
  }

  const scaledBase = Math.max(resolved.unitPrice * preset.unidOverFloorMult, refBase * 0.85);
  return {
    ...resolved,
    unitPrice: scaledBase,
    unidPriceDiv: convertPrice(scaledBase, baseCurrency, 'divine', rates),
    apiFloorPrice: resolved.unitPrice,
    apiFloorDiv,
    floorCollapsed: false,
    unidPriceBasis: 'live_scaled',
  };
}

export interface EvaluatedGambleTier {
  id: string;
  label: string;
  rawProbPct: number;
  probPct: number;
  /** Gross identified market price in baseCurrency before selling friction */
  grossPrice: number;
  /** Gross identified market price in Divines */
  grossPriceDiv: number;
  /** Net realizable price in baseCurrency after selling friction */
  netPrice: number;
  /** Profit or loss vs selling UnID (netPrice - unidPrice) */
  deltaVsUnid: number;
  /** Expected contribution to net ID EV */
  contribution: number;
  /** Share of total ID EV contributed by this tier [0..100] */
  evSharePct: number;
  priceSource: 'manual' | 'api_floor' | 'div_anchor';
  isLossVsUnid: boolean;
}

export interface BatchRiskPoint {
  count: number;
  lossProbPct: number;
  p10Net: number;
  p50Net: number;
  p90Net: number;
}

export interface UnidGambleEval {
  unidPrice: number;
  sellingFrictionPct: number;
  /** Gross identified EV before selling friction */
  grossIdentifiedEv: number;
  /** Net realizable identified EV after selling friction */
  identifiedEv: number;
  /** Exact breakeven UnID price (= identifiedEv) */
  breakevenUnidPrice: number;
  evDelta: number;
  evDeltaPct: number;
  /** Median (P50) single-item identified outcome */
  medianPrice: number;
  /** Lowest tier net identified price (worst case) */
  floorPrice: number;
  /** Highest tier net identified price (jackpot) */
  jackpotPrice: number;
  /** Standard deviation of single-item identified outcome */
  stdDev: number;
  /** Share of total ID EV driven by the single top jackpot tier [0..100] */
  topTierEvSharePct: number;
  lossProbPct: number;
  winProbPct: number;
  totalProbPct: number;
  verdict: 'identify' | 'sell_unid' | 'neutral';
  tiers: EvaluatedGambleTier[];
  batchRisks: BatchRiskPoint[];
}

export function evaluateUnidGamble(params: {
  unidPrice: number;
  outcomes: GambleOutcomeTier[];
  rates: CurrencyRates;
  baseCurrency: CurrencyUnit;
  apiFloorDiv?: number;
  fromMarket?: boolean;
  sellingFrictionPct?: number;
}): UnidGambleEval {
  const {
    unidPrice,
    outcomes,
    rates,
    baseCurrency,
    apiFloorDiv = 0,
    fromMarket = false,
    sellingFrictionPct = 0,
  } = params;

  const safeUnid = Math.max(0.0001, unidPrice);
  const safeFriction = Math.max(0, Math.min(35, sellingFrictionPct));
  const netFactor = 1 - safeFriction / 100;

  const totalProbPct = outcomes.reduce((s, o) => s + Math.max(0, o.probPct), 0);
  const normFactor = totalProbPct > 0 ? 100 / totalProbPct : 1;

  let grossIdentifiedEv = 0;
  let identifiedEv = 0;
  let lossProbPct = 0;

  const preTiers = outcomes.map((o) => {
    const p = Math.max(0, o.probPct) * normFactor;
    let grossDiv = o.defaultPriceDiv;
    let priceSource: 'manual' | 'api_floor' | 'div_anchor' = 'div_anchor';

    if (typeof o.customPriceDiv === 'number' && Number.isFinite(o.customPriceDiv) && o.customPriceDiv >= 0) {
      grossDiv = o.customPriceDiv;
      priceSource = 'manual';
    } else if (
      o.useApiFloor &&
      fromMarket &&
      apiFloorDiv > 0 &&
      (o.maxApiFloorDiv === undefined || apiFloorDiv <= o.maxApiFloorDiv)
    ) {
      grossDiv = apiFloorDiv;
      priceSource = 'api_floor';
    }

    const grossPrice = convertPrice(grossDiv, 'divine', baseCurrency, rates);
    const netPrice = grossPrice * netFactor;
    const grossContribution = grossPrice * (p / 100);
    const contribution = netPrice * (p / 100);
    const deltaVsUnid = netPrice - safeUnid;
    const isLossVsUnid = netPrice < safeUnid;

    grossIdentifiedEv += grossContribution;
    identifiedEv += contribution;
    if (isLossVsUnid) lossProbPct += p;

    return {
      id: o.id,
      label: o.label,
      rawProbPct: o.probPct,
      probPct: Number(p.toFixed(1)),
      probDec: p / 100,
      grossPrice,
      grossPriceDiv: grossDiv,
      netPrice,
      deltaVsUnid,
      contribution,
      priceSource,
      isLossVsUnid,
    };
  });

  const tiers: EvaluatedGambleTier[] = preTiers.map((t) => ({
    id: t.id,
    label: t.label,
    rawProbPct: t.rawProbPct,
    probPct: t.probPct,
    grossPrice: t.grossPrice,
    grossPriceDiv: t.grossPriceDiv,
    netPrice: t.netPrice,
    deltaVsUnid: t.deltaVsUnid,
    contribution: t.contribution,
    evSharePct: identifiedEv > 0 ? Number(((t.contribution / identifiedEv) * 100).toFixed(1)) : 0,
    priceSource: t.priceSource,
    isLossVsUnid: t.isLossVsUnid,
  }));

  // Variance & StdDev
  const variance = preTiers.reduce(
    (acc, t) => acc + t.probDec * Math.pow(t.netPrice - identifiedEv, 2),
    0
  );
  const stdDev = Math.sqrt(Math.max(0, variance));

  // Sorted ascending for Median (P50), Floor, and Jackpot
  const sortedByPrice = [...preTiers].sort((a, b) => a.netPrice - b.netPrice);
  const floorPrice = sortedByPrice[0]?.netPrice ?? 0;
  const jackpotPrice = sortedByPrice[sortedByPrice.length - 1]?.netPrice ?? 0;
  const topTier = [...tiers].sort((a, b) => b.netPrice - a.netPrice)[0];
  const topTierEvSharePct = topTier?.evSharePct ?? 0;

  let medianPrice = floorPrice;
  let cumProb = 0;
  for (const t of sortedByPrice) {
    cumProb += t.probDec;
    if (cumProb >= 0.5) {
      medianPrice = t.netPrice;
      break;
    }
  }

  // Deterministic multi-piece batch risk (N = 1, 5, 10, 25)
  const cdf: Array<{ threshold: number; netPrice: number }> = [];
  let accProb = 0;
  for (const t of sortedByPrice) {
    accProb += t.probDec;
    cdf.push({ threshold: accProb, netPrice: t.netPrice });
  }
  if (cdf.length > 0) cdf[cdf.length - 1].threshold = 1.0001;

  const pctSingle = (q: number): number => {
    let c = 0;
    for (const t of sortedByPrice) {
      c += t.probDec;
      if (c >= q) return t.netPrice - safeUnid;
    }
    return (sortedByPrice[sortedByPrice.length - 1]?.netPrice ?? 0) - safeUnid;
  };

  const batchCounts = [1, 5, 10, 25];
  const TRIALS = 2000;
  const batchRisks: BatchRiskPoint[] = batchCounts.map((count) => {
    if (count === 1) {
      return {
        count: 1,
        lossProbPct: Number(lossProbPct.toFixed(1)),
        p10Net: pctSingle(0.1),
        p50Net: pctSingle(0.5),
        p90Net: pctSingle(0.9),
      };
    }

    const rng = mulberry32(20261209 + count * 997 + Math.round(safeUnid * 10));
    const nets: number[] = new Array(TRIALS);
    let losses = 0;
    const batchUnidCost = safeUnid * count;

    for (let tr = 0; tr < TRIALS; tr++) {
      let totalId = 0;
      for (let k = 0; k < count; k++) {
        const u = rng();
        for (let i = 0; i < cdf.length; i++) {
          if (u <= cdf[i].threshold) {
            totalId += cdf[i].netPrice;
            break;
          }
        }
      }
      const net = totalId - batchUnidCost;
      nets[tr] = net;
      if (net < 0) losses++;
    }

    nets.sort((a, b) => a - b);
    const at = (q: number) => nets[Math.min(TRIALS - 1, Math.floor(TRIALS * q))] ?? 0;
    return {
      count,
      lossProbPct: Number(((losses / TRIALS) * 100).toFixed(1)),
      p10Net: at(0.1),
      p50Net: at(0.5),
      p90Net: at(0.9),
    };
  });

  const evDelta = identifiedEv - safeUnid;
  const evDeltaPct = (evDelta / safeUnid) * 100;
  let verdict: 'identify' | 'sell_unid' | 'neutral' = 'neutral';
  if (evDeltaPct >= 5) verdict = 'identify';
  else if (evDeltaPct <= -3) verdict = 'sell_unid';

  return {
    unidPrice: safeUnid,
    sellingFrictionPct: safeFriction,
    grossIdentifiedEv,
    identifiedEv,
    breakevenUnidPrice: identifiedEv,
    evDelta,
    evDeltaPct,
    medianPrice,
    floorPrice,
    jackpotPrice,
    stdDev,
    topTierEvSharePct,
    lossProbPct: Number(lossProbPct.toFixed(1)),
    winProbPct: Number(Math.max(0, 100 - lossProbPct).toFixed(1)),
    totalProbPct: Number(totalProbPct.toFixed(1)),
    verdict,
    tiers,
    batchRisks,
  };
}

