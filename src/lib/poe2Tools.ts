import { convertPrice, normalizeItemName } from '../shared/types';
import type { CurrencyRates, CurrencyUnit, MarketItem } from '../shared/types';

// ============================================================================
// 1. PoE2 Distilled Emotions Anointing Recipes
// ============================================================================

export type EmotionTier =
  | 'Ire'
  | 'Guilt'
  | 'Greed'
  | 'Paranoia'
  | 'Envy'
  | 'Disgust'
  | 'Despair'
  | 'Fear'
  | 'Suffering'
  | 'Isolation';

export interface EmotionMeta {
  key: EmotionTier;
  zh: string;
  en: string;
  fallbackEx: number;
}

export const DISTILLED_EMOTIONS: EmotionMeta[] = [
  { key: 'Ire', zh: '愤怒', en: 'Distilled Ire', fallbackEx: 1.5 },
  { key: 'Guilt', zh: '内疚', en: 'Distilled Guilt', fallbackEx: 3.0 },
  { key: 'Greed', zh: '贪婪', en: 'Distilled Greed', fallbackEx: 6.5 },
  { key: 'Paranoia', zh: '偏执', en: 'Distilled Paranoia', fallbackEx: 14 },
  { key: 'Envy', zh: '嫉妒', en: 'Distilled Envy', fallbackEx: 28 },
  { key: 'Disgust', zh: '厌恶', en: 'Distilled Disgust', fallbackEx: 65 },
  { key: 'Despair', zh: '绝望', en: 'Distilled Despair', fallbackEx: 145 },
  { key: 'Fear', zh: '恐惧', en: 'Distilled Fear', fallbackEx: 320 },
  { key: 'Suffering', zh: '苦难', en: 'Distilled Suffering', fallbackEx: 680 },
  { key: 'Isolation', zh: '孤立', en: 'Distilled Isolation', fallbackEx: 1450 },
];

export interface AnointNotable {
  id: string;
  name: string;
  zhName: string;
  category: '输出' | '防御' | '暴击' | '速度/功能' | '召唤/法术';
  effect: string;
  emotions: [EmotionTier, EmotionTier, EmotionTier];
}

export const POE2_ANOINT_NOTABLES: AnointNotable[] = [
  {
    id: 'pure-power',
    name: 'Pure Power',
    zhName: '纯粹力量',
    category: '输出',
    effect: '每 10 点智慧提高 2% 闪电伤害（电法/千智流核心涂油）',
    emotions: ['Suffering', 'Suffering', 'Despair'],
  },
  {
    id: 'spaghetti-lightning-rod',
    name: 'Lightning Rod',
    zhName: '避雷针',
    category: '输出',
    effect: '非暴击闪电伤害幸运（Roll 两次取高值），开荒与电弓神技',
    emotions: ['Disgust', 'Paranoia', 'Paranoia'],
  },
  {
    id: 'wild-storm',
    name: 'Wild Storm',
    zhName: '狂野风暴',
    category: '输出',
    effect: '闪电伤害上限提高 15%（乘算倍率）',
    emotions: ['Fear', 'Despair', 'Envy'],
  },
  {
    id: 'heartstopping',
    name: 'Heartstopping',
    zhName: '摄魂夺魄',
    category: '暴击',
    effect: '暴击率提高 25%，+10 智慧',
    emotions: ['Greed', 'Paranoia', 'Envy'],
  },
  {
    id: 'deadly-force',
    name: 'Deadly Force',
    zhName: '致命之力',
    category: '暴击',
    effect: '近期暴击时伤害提高 30%，暴击率提高 12%',
    emotions: ['Suffering', 'Fear', 'Paranoia'],
  },
  {
    id: 'throatseeker',
    name: 'Throatseeker',
    zhName: '割喉者',
    category: '暴击',
    effect: '暴击伤害加成提高 30%',
    emotions: ['Isolation', 'Disgust', 'Paranoia'],
  },
  {
    id: 'patient-barrier',
    name: 'Patient Barrier',
    zhName: '坚韧屏障',
    category: '防御',
    effect: '最大能量护盾提高 60%，护盾充能延迟增加 20%（CI 护盾流必选）',
    emotions: ['Suffering', 'Disgust', 'Envy'],
  },
  {
    id: 'enhanced-barrier',
    name: 'Enhanced Barrier',
    zhName: '强化屏障',
    category: '防御',
    effect: '最大能量护盾提高 25%，+1% 全元素抗性上限',
    emotions: ['Isolation', 'Despair', 'Greed'],
  },
  {
    id: 'subterfuge-mask',
    name: 'Subterfuge Mask',
    zhName: '诡计面具',
    category: '防御',
    effect: '头盔每 1 点能量护盾提供 2 点闪避值（护盾闪避双修神级涂油）',
    emotions: ['Fear', 'Disgust', 'Greed'],
  },
  {
    id: 'spectral-ward',
    name: 'Spectral Ward',
    zhName: '幽灵护卫',
    category: '防御',
    effect: '胸甲每 12 点闪避提供 1 点最大能量护盾',
    emotions: ['Despair', 'Envy', 'Guilt'],
  },
  {
    id: 'blade-catcher',
    name: 'Blade Catcher',
    zhName: '接刃大师',
    category: '防御',
    effect: '受到暴击时护甲翻倍，护甲提高 30%',
    emotions: ['Envy', 'Paranoia', 'Ire'],
  },
  {
    id: 'haste-spaghetti-blur',
    name: 'Blur',
    zhName: '迷影步',
    category: '速度/功能',
    effect: '移动速度提高 4%，闪避值提高 20%',
    emotions: ['Paranoia', 'Greed', 'Guilt'],
  },
  {
    id: 'momentum',
    name: 'Momentum',
    zhName: '势不可挡',
    category: '速度/功能',
    effect: '移动时攻击与施法速度提高，刷图手感拉满',
    emotions: ['Envy', 'Greed', 'Ire'],
  },
  {
    id: 'overcharged',
    name: 'Overcharged',
    zhName: '过载充能',
    category: '速度/功能',
    effect: '感电效果提高 40%，感电持续时间提高 40%',
    emotions: ['Disgust', 'Envy', 'Greed'],
  },
  {
    id: 'spaghetti-spiked-whip',
    name: 'Spiked Whip',
    zhName: '荆棘长鞭',
    category: '输出',
    effect: '攻击伤害提高 25%，近战与投射物穿透增强',
    emotions: ['Greed', 'Guilt', 'Ire'],
  },
  {
    id: 'eldritch-will',
    name: 'Eldritch Will',
    zhName: '异能意志',
    category: '召唤/法术',
    effect: '魔力上限提高 12%，法术伤害随魔力提升（大法师核心）',
    emotions: ['Fear', 'Paranoia', 'Guilt'],
  },
  {
    id: 'raw-mana',
    name: 'Raw Mana',
    zhName: '原始魔力',
    category: '召唤/法术',
    effect: '最大魔力提高 12%，魔力消耗略增',
    emotions: ['Disgust', 'Greed', 'Ire'],
  },
  {
    id: 'lord-of-horrors',
    name: 'Lord of Horrors',
    zhName: '恐惧领主',
    category: '召唤/法术',
    effect: '召唤物精魂保留效率提高 12%（召唤师多招宝宝核心）',
    emotions: ['Isolation', 'Suffering', 'Paranoia'],
  },
  {
    id: 'restless-dead',
    name: 'Restless Dead',
    zhName: '不息亡灵',
    category: '召唤/法术',
    effect: '召唤物复活速度提高 25%',
    emotions: ['Despair', 'Paranoia', 'Guilt'],
  },
  {
    id: 'jack-of-all-trades',
    name: 'Jack of All Trades',
    zhName: '全能奇才',
    category: '输出',
    effect: '每拥有 10 点最低属性提高 2% 全伤害（三属性堆叠流核心）',
    emotions: ['Isolation', 'Fear', 'Suffering'],
  },
];

/**
 * Matches an Emotion tier against live poe.ninja Delirium items
 * (handles both "Distilled Isolation" and "Concentrated Liquid Isolation" / "Liquid Isolation" naming).
 */
export function resolveEmotionPrice(
  tier: EmotionTier,
  items: MarketItem[],
  rates: CurrencyRates,
  baseCurrency: CurrencyUnit
): { unitPrice: number; matchedName: string; fromMarket: boolean } {
  const meta = DISTILLED_EMOTIONS.find((e) => e.key === tier)!;
  const keyLower = tier.toLowerCase();

  // Prefer exact "distilled <tier>" or non-ancient Liquid variant first
  const exact = items.find((i) => i.normalized_name === `distilled ${keyLower}`);
  const standardLiquid = items.find(
    (i) =>
      !i.normalized_name.includes('ancient') &&
      (i.normalized_name.includes('distilled') || i.normalized_name.includes('liquid')) &&
      i.normalized_name.includes(keyLower)
  );
  const liquid =
    exact ??
    standardLiquid ??
    items.find(
      (i) =>
        (i.normalized_name.includes('distilled') || i.normalized_name.includes('liquid')) &&
        i.normalized_name.includes(keyLower)
    );

  if (liquid && liquid.avg_price > 0) {
    return {
      unitPrice: convertPrice(liquid.avg_price, liquid.unit, baseCurrency, rates),
      matchedName: liquid.name,
      fromMarket: true,
    };
  }

  return {
    unitPrice: convertPrice(meta.fallbackEx, 'exalted', baseCurrency, rates),
    matchedName: meta.en,
    fromMarket: false,
  };
}

// ============================================================================
// 2. PoE2 In-Game Ctrl+C Clipboard Parser
// ============================================================================

export interface ParsedPoe2ClipboardItem {
  itemClass: string;
  rarity: string;
  name: string;
  baseType: string;
  itemLevel: number | null;
  quality: number | null;
  corrupted: boolean;
  sockets: number;
  mods: string[];
  rawLines: number;
}

export function parsePoe2ClipboardText(rawText: string): ParsedPoe2ClipboardItem | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const sections = trimmed
    .split(/\r?\n-{4,}\r?\n/)
    .map((sec) =>
      sec
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    )
    .filter((s) => s.length > 0);

  if (sections.length === 0) return null;

  let itemClass = 'Unknown';
  let rarity = 'Normal';
  let name = '';
  let baseType = '';
  let itemLevel: number | null = null;
  let quality: number | null = null;
  let corrupted = false;
  let sockets = 0;
  const mods: string[] = [];

  // Section 0: Header (Item Class, Rarity, Name, Base Type)
  const header = sections[0];
  const nameLines: string[] = [];
  for (const line of header) {
    if (line.startsWith('Item Class:') || line.startsWith('物品类别:')) {
      itemClass = line.replace(/^(?:Item Class:|物品类别:)\s*/i, '').trim();
    } else if (line.startsWith('Rarity:') || line.startsWith('稀 有 度:') || line.startsWith('稀有度:')) {
      rarity = line.replace(/^(?:Rarity:|稀\s*有\s*度:)\s*/i, '').trim();
    } else {
      nameLines.push(line);
    }
  }

  if (nameLines.length >= 2) {
    name = nameLines[0];
    baseType = nameLines[1];
  } else if (nameLines.length === 1) {
    name = nameLines[0];
    baseType = nameLines[0];
  } else {
    return null;
  }

  // Remaining sections
  for (let i = 1; i < sections.length; i++) {
    const sec = sections[i];
    let isMetaSection = false;

    for (const line of sec) {
      const ilvlMatch = line.match(/^(?:Item Level|物品等级):\s*(\d+)/i);
      if (ilvlMatch) {
        itemLevel = Number(ilvlMatch[1]);
        isMetaSection = true;
        continue;
      }
      const qualMatch = line.match(/^(?:Quality|品质):\s*\+?(\d+)%/i);
      if (qualMatch) {
        quality = Number(qualMatch[1]);
        isMetaSection = true;
        continue;
      }
      const sockMatch = line.match(/^(?:Sockets|插槽):\s*(.+)/i);
      if (sockMatch) {
        sockets = (sockMatch[1].match(/[SRGBW]/gi) ?? []).length || 1;
        isMetaSection = true;
        continue;
      }
      if (/^(?:Corrupted|已腐化)$/i.test(line)) {
        corrupted = true;
        isMetaSection = true;
        continue;
      }
      if (
        /^(?:Requirements|需求|Level|等级|Str|Dex|Int|Physical Damage|Elemental Damage|Critical Hit Chance|Attacks per Second|Energy Shield|Armour|Evasion Rating|Stack Size|堆叠数量|Note:)/i.test(
          line
        )
      ) {
        isMetaSection = true;
      }
    }

    if (!isMetaSection) {
      for (const line of sec) {
        if (!line.startsWith('Place into') && !line.startsWith('Right click') && !line.startsWith('Shift click')) {
          mods.push(line);
        }
      }
    }
  }

  return {
    itemClass,
    rarity,
    name,
    baseType,
    itemLevel,
    quality,
    corrupted,
    sockets,
    mods: mods.slice(0, 14),
    rawLines: trimmed.split(/\r?\n/).length,
  };
}

export function matchClipboardMarketItem(
  parsed: ParsedPoe2ClipboardItem,
  items: MarketItem[]
): MarketItem | null {
  const candidates = [
    normalizeItemName(parsed.name),
    normalizeItemName(parsed.baseType),
    normalizeItemName(`${parsed.name} ${parsed.baseType}`),
  ];
  for (const cand of candidates) {
    const exact = items.find((i) => i.normalized_name === cand);
    if (exact) return exact;
  }
  // Substring fallback for ilvl base types
  for (const cand of candidates) {
    if (cand.length < 4) continue;
    const partial = items.find(
      (i) => i.normalized_name.includes(cand) || cand.includes(i.normalized_name)
    );
    if (partial) return partial;
  }
  return null;
}

export type Trade2StatusOption = 'securable' | 'available' | 'online';

export interface Trade2SearchOptions {
  term?: string;
  baseType?: string;
  minIlvl?: number;
  unidentified?: boolean;
  corrupted?: boolean | null;
  rarity?: 'unique' | 'nonunique' | 'rare' | 'normal';
  /** Defaults to 'securable' (Instant Buyout via Merchant's Tab) */
  tradeStatus?: Trade2StatusOption;
}

export interface Trade2QuickPreset {
  id: string;
  label: string;
  category: '做装底材' | '暗金大货' | '未鉴定盲盒' | '终局门票';
  desc: string;
  options: Trade2SearchOptions;
}

export const POE2_TRADE2_QUICK_PRESETS: Trade2QuickPreset[] = [
  {
    id: 'unid-against-darkness',
    label: '未鉴定 · 抵御黑暗 (Against the Darkness)',
    category: '未鉴定盲盒',
    desc: '丝克玛 Boss 核心掉落，直接筛选未鉴定即买挂单',
    options: { term: 'Against the Darkness', unidentified: true, rarity: 'unique' },
  },
  {
    id: 'unid-from-nothing',
    label: '未鉴定 · 虚无菱形 (From Nothing)',
    category: '未鉴定盲盒',
    desc: '尘埃之王核心珠宝，筛选未鉴定即买底价',
    options: { term: 'From Nothing', unidentified: true, rarity: 'unique' },
  },
  {
    id: 'unid-adorned',
    label: '未鉴定 · 华美菱形 (The Adorned)',
    category: '未鉴定盲盒',
    desc: '混沌试炼大师毕业珠宝，未鉴定可避免踩雷',
    options: { term: 'The Adorned', unidentified: true, rarity: 'unique' },
  },
  {
    id: 'unid-controlled-meta',
    label: '未鉴定 · 可控蜕变 (Controlled Metamorphosis)',
    category: '未鉴定盲盒',
    desc: '裂隙之主掉落，鉴定可能出 Massive 环高价',
    options: { term: 'Controlled Metamorphosis', unidentified: true, rarity: 'unique' },
  },
  {
    id: 'unid-ingenuity',
    label: '未鉴定 · 巧思腰带 (Ingenuity)',
    category: '未鉴定盲盒',
    desc: '尘埃之王 T0 腰带，按戒指加成 Roll 值分层定价',
    options: { term: 'Ingenuity', unidentified: true, rarity: 'unique' },
  },
  {
    id: 'chase-prism-belief',
    label: '信仰棱镜 (Prism of Belief)',
    category: '暗金大货',
    desc: 'T4 灰烬仲裁者专属腐化 +1~+3 技能珠宝',
    options: { term: 'Prism of Belief', rarity: 'unique' },
  },
  {
    id: 'chase-morior',
    label: '莫里奥不败战甲 (Morior Invictus)',
    category: '暗金大货',
    desc: '灰烬仲裁者 4 孔底子战甲，词缀组合决定价格',
    options: { term: 'Morior Invictus', rarity: 'unique' },
  },
  {
    id: 'chase-temporalis',
    label: '时空之袍 (Temporalis)',
    category: '暗金大货',
    desc: '丝克玛无伤圣物终极大货，冷却大幅缩减',
    options: { term: 'Temporalis', rarity: 'unique' },
  },
  {
    id: 'base-dualstring-82',
    label: 'ilvl 82+ 双弦弓基底 (Dualstring Bow)',
    category: '做装底材',
    desc: '物理/闪电弓顶级做装底材，筛选非暗金 82+ 物等',
    options: { term: 'Dualstring Bow', minIlvl: 82, rarity: 'nonunique', corrupted: false },
  },
  {
    id: 'base-stellar-amulet',
    label: '普通星辰护身符 (Stellar Amulet)',
    category: '做装底材',
    desc: '机会石冲 Astramentis 专用白底子',
    options: { term: 'Stellar Amulet', rarity: 'normal', corrupted: false },
  },
  {
    id: 'base-heavy-belt',
    label: '普通重革腰带 (Heavy Belt)',
    category: '做装底材',
    desc: '机会石冲猎首 (Headhunter) 专用白底子',
    options: { term: 'Heavy Belt', rarity: 'normal', corrupted: false },
  },
  {
    id: 'base-solar-amulet-82',
    label: 'ilvl 82+ 烈日护身符 (Solar Amulet)',
    category: '做装底材',
    desc: '冲击 +3 技能与高精魂的终局项链底材',
    options: { term: 'Solar Amulet', minIlvl: 82, rarity: 'nonunique', corrupted: false },
  },
  {
    id: 'ticket-last-flame',
    label: '最后之焰圣物 (The Last Flame)',
    category: '终局门票',
    desc: '丝克玛试炼无伤挑战时空之袍专用传奇圣物',
    options: { term: 'The Last Flame', rarity: 'unique' },
  },
  {
    id: 'ticket-desperate-alliance',
    label: '绝望同盟圣物 (The Desperate Alliance)',
    category: '终局门票',
    desc: '装备后通关 Zarokh 保底掉落抵御黑暗珠宝',
    options: { term: 'The Desperate Alliance', rarity: 'unique' },
  },
];

/**
 * Normalizes league identifiers from poe.ninja / poe2scout into official pathofexile.com/trade2 league names
 * (e.g. "HC Forbidden Rites" -> "Hardcore Forbidden Rites").
 */
export function normalizeTrade2LeagueName(league: string): string {
  const cleaned = (league || 'Standard').trim();
  if (!cleaned) return 'Standard';
  if (/^hc\s+/i.test(cleaned)) {
    return cleaned.replace(/^hc\s+/i, 'Hardcore ');
  }
  return cleaned;
}

/**
 * Builds a strictly allowlisted https://www.pathofexile.com/trade2/search/poe2/<league> URL
 * that ALWAYS targets the currently selected league and defaults to Instant Buyout (status: securable).
 */
export function buildTrade2SearchUrl(
  league: string,
  queryOrOptions: string | Trade2SearchOptions
): string {
  const tradeLeague = normalizeTrade2LeagueName(league);
  const safeLeague = encodeURIComponent(tradeLeague);
  const opts: Trade2SearchOptions =
    typeof queryOrOptions === 'string' ? { term: queryOrOptions } : queryOrOptions;

  const cleanTerm = (opts.term ?? '').trim();
  const statusOption: Trade2StatusOption = opts.tradeStatus ?? 'securable';

  const queryObj: Record<string, unknown> = {
    status: { option: statusOption },
  };
  if (cleanTerm) {
    queryObj.term = cleanTerm;
  }
  if (opts.baseType?.trim()) {
    queryObj.type = opts.baseType.trim();
  }

  const filters: Record<string, unknown> = {};
  if (opts.rarity) {
    filters.type_filters = {
      filters: {
        rarity: { option: opts.rarity },
      },
    };
  }

  const miscFilters: Record<string, unknown> = {};
  if (opts.minIlvl && opts.minIlvl > 0) {
    miscFilters.ilvl = { min: Math.round(opts.minIlvl) };
  }
  if (opts.unidentified === true) {
    miscFilters.identified = { option: 'false' };
  }
  if (opts.corrupted === true) {
    miscFilters.corrupted = { option: 'true' };
  } else if (opts.corrupted === false) {
    miscFilters.corrupted = { option: 'false' };
  }
  if (Object.keys(miscFilters).length > 0) {
    filters.misc_filters = { filters: miscFilters };
  }

  if (Object.keys(filters).length > 0) {
    queryObj.filters = filters;
  }

  const payload = JSON.stringify({ query: queryObj, sort: { price: 'asc' } });
  return `https://www.pathofexile.com/trade2/search/poe2/${safeLeague}?q=${encodeURIComponent(payload)}`;
}

// ============================================================================
// 3. Browser Desktop Notification & Subtle Alert Chime
// ============================================================================

export function playAlertChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    [587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0.001, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.12 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.26);
    });
  } catch {
    // Audio playback blocked or unavailable
  }
}

export function sendBrowserAlertNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    new Notification(title, { body });
  }
}
