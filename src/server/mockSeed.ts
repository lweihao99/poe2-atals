import { normalizeItemName } from '../shared/types.ts';
import type { AtlasDatabase } from './db.ts';
import type { CurrencyUnit, ItemCategory } from '../shared/types.ts';

interface SeedItemSpec {
  name: string;
  category: ItemCategory;
  price: number;
  unit: CurrencyUnit;
  samples: number;
  // Relative multipliers for -24h, -12h, -4h, -1h (current is 1.0)
  historyFactors: [number, number, number, number];
}

const POE2_MOCK_CATALOG: SeedItemSpec[] = [
  // Currencies (powers Arbitrage Radar + global exchange rates)
  { name: 'Divine Orb', category: 'currency', price: 148.5, unit: 'exalted', samples: 612, historyFactors: [0.91, 0.94, 0.97, 0.99] },
  { name: 'Exalted Orb', category: 'currency', price: 1, unit: 'exalted', samples: 1200, historyFactors: [1, 1, 1, 1] },
  { name: 'Chaos Orb', category: 'currency', price: 4.18, unit: 'exalted', samples: 485, historyFactors: [0.97, 0.96, 0.98, 1.01] },
  { name: 'Orb of Annulment', category: 'currency', price: 24.6, unit: 'exalted', samples: 230, historyFactors: [0.81, 0.85, 0.92, 0.97] },
  { name: 'Orb of Chance', category: 'currency', price: 6.4, unit: 'exalted', samples: 342, historyFactors: [1.14, 1.09, 1.04, 1.01] },
  { name: 'Vaal Orb', category: 'currency', price: 2.35, unit: 'exalted', samples: 510, historyFactors: [0.96, 0.98, 0.99, 1.0] },
  { name: 'Regal Orb', category: 'currency', price: 0.72, unit: 'exalted', samples: 410, historyFactors: [1.05, 1.03, 1.01, 1.0] },
  { name: "Greater Jeweller's Orb", category: 'currency', price: 18.5, unit: 'exalted', samples: 295, historyFactors: [1.18, 1.12, 1.06, 1.02] },
  { name: "Perfect Jeweller's Orb", category: 'currency', price: 3.15, unit: 'divine', samples: 164, historyFactors: [0.86, 0.9, 0.95, 0.98] },
  { name: 'Mirror Shard', category: 'currency', price: 46.0, unit: 'divine', samples: 38, historyFactors: [0.95, 0.96, 0.98, 0.99] },
  { name: 'Fracturing Orb', category: 'currency', price: 5.4, unit: 'divine', samples: 118, historyFactors: [0.76, 0.82, 0.89, 0.95] },

  // Omens (Endgame crafting powerhouses)
  { name: 'Omen of Whittling', category: 'omen', price: 4.85, unit: 'divine', samples: 92, historyFactors: [0.79, 0.84, 0.91, 0.96] },
  { name: 'Omen of Sinistral Erasure', category: 'omen', price: 6.2, unit: 'divine', samples: 74, historyFactors: [0.88, 0.92, 0.96, 0.98] },
  { name: 'Omen of Dextral Erasure', category: 'omen', price: 5.9, unit: 'divine', samples: 68, historyFactors: [0.94, 0.95, 0.97, 0.99] },
  { name: 'Omen of Sinistral Annulment', category: 'omen', price: 1.9, unit: 'divine', samples: 114, historyFactors: [1.15, 1.1, 1.05, 1.02] },
  { name: 'Omen of Greater Exaltation', category: 'omen', price: 42.0, unit: 'exalted', samples: 186, historyFactors: [0.92, 0.95, 0.98, 1.0] },
  { name: 'Omen of Corruption', category: 'omen', price: 28.5, unit: 'exalted', samples: 260, historyFactors: [0.83, 0.87, 0.93, 0.98] },

  // Essences & Soul Cores & Bases
  { name: 'Greater Essence of Torment', category: 'essence', price: 68.0, unit: 'exalted', samples: 145, historyFactors: [0.82, 0.88, 0.94, 0.98] },
  { name: 'Greater Essence of Electricity', category: 'essence', price: 52.0, unit: 'exalted', samples: 162, historyFactors: [1.19, 1.13, 1.06, 1.02] },
  { name: 'Greater Essence of Speed', category: 'essence', price: 115.0, unit: 'exalted', samples: 98, historyFactors: [0.74, 0.81, 0.89, 0.94] },
  { name: 'Soul Core of Azcapa', category: 'soul_core', price: 2.35, unit: 'divine', samples: 132, historyFactors: [0.91, 0.94, 0.97, 0.99] },
  { name: 'Soul Core of Citaqualotl', category: 'soul_core', price: 34.0, unit: 'exalted', samples: 175, historyFactors: [1.11, 1.07, 1.04, 1.01] },
  { name: 'Expert Dualstring Bow (ilvl 82)', category: 'base', price: 45.0, unit: 'exalted', samples: 84, historyFactors: [0.95, 0.97, 0.99, 1.0] },
  { name: "Expert Hexer's Robe (ilvl 82)", category: 'base', price: 32.0, unit: 'exalted', samples: 91, historyFactors: [1.08, 1.04, 1.02, 1.0] },
  { name: 'Solar Amulet (ilvl 82)', category: 'base', price: 26.0, unit: 'exalted', samples: 112, historyFactors: [0.98, 0.99, 1.0, 1.0] },

  // Pinnacle Boss Tickets / Fragments (Note: Audience with the King spiked hard to trigger Bossing negative-EV warning!)
  { name: 'Audience with the King', category: 'fragment', price: 9.8, unit: 'divine', samples: 215, historyFactors: [0.73, 0.81, 0.91, 0.96] },
  { name: 'Breachstone', category: 'fragment', price: 1.45, unit: 'divine', samples: 340, historyFactors: [1.14, 1.09, 1.04, 1.01] },
  { name: 'Simulacrum', category: 'fragment', price: 1.85, unit: 'divine', samples: 224, historyFactors: [0.94, 0.96, 0.98, 0.99] },
  { name: 'Expedition Logbook (Area 80+)', category: 'fragment', price: 58.0, unit: 'exalted', samples: 190, historyFactors: [1.06, 1.04, 1.02, 1.0] },
  { name: 'Faded Crisis Fragment', category: 'fragment', price: 1.65, unit: 'divine', samples: 178, historyFactors: [0.84, 0.89, 0.94, 0.98] },
  { name: 'Ancient Crisis Fragment', category: 'fragment', price: 1.9, unit: 'divine', samples: 162, historyFactors: [0.86, 0.9, 0.95, 0.98] },
  { name: 'Weathered Crisis Fragment', category: 'fragment', price: 1.55, unit: 'divine', samples: 170, historyFactors: [0.9, 0.93, 0.97, 0.99] },
  { name: 'Deadly Fate', category: 'fragment', price: 1.15, unit: 'divine', samples: 148, historyFactors: [1.05, 1.03, 1.01, 1.0] },
  { name: 'Victorious Fate', category: 'fragment', price: 1.25, unit: 'divine', samples: 141, historyFactors: [0.98, 0.99, 1.0, 1.0] },
  { name: 'Cowardly Fate', category: 'fragment', price: 1.05, unit: 'divine', samples: 152, historyFactors: [1.04, 1.02, 1.01, 1.0] },

  // Pinnacle Boss Drops & High-Value Uniques
  { name: 'Ingenuity Utility Belt', category: 'unique', price: 19.5, unit: 'divine', samples: 165, historyFactors: [1.16, 1.1, 1.05, 1.02] },
  { name: 'From Nothing Diamond', category: 'unique', price: 6.4, unit: 'divine', samples: 94, historyFactors: [0.97, 0.98, 0.99, 1.0] },
  { name: 'Beetlebite Velour Shoes', category: 'unique', price: 14.0, unit: 'exalted', samples: 210, historyFactors: [1.05, 1.02, 1.0, 1.0] },
  { name: 'Hand of Wisdom and Action', category: 'unique', price: 5.8, unit: 'divine', samples: 235, historyFactors: [0.82, 0.88, 0.94, 0.97] },
  { name: 'Controlled Metamorphosis', category: 'unique', price: 4.1, unit: 'divine', samples: 128, historyFactors: [0.92, 0.95, 0.97, 0.99] },
  { name: 'Xophs Blood Amber Amulet', category: 'unique', price: 48.0, unit: 'exalted', samples: 184, historyFactors: [1.08, 1.05, 1.02, 1.0] },
  { name: 'Melting Maelstrom', category: 'unique', price: 6.5, unit: 'divine', samples: 86, historyFactors: [0.85, 0.9, 0.94, 0.98] },
  { name: 'Megalomaniac Diamond', category: 'unique', price: 2.9, unit: 'divine', samples: 112, historyFactors: [1.12, 1.07, 1.03, 1.0] },
  { name: 'Morior Invictus Grand Regalia', category: 'unique', price: 12.8, unit: 'divine', samples: 109, historyFactors: [0.78, 0.84, 0.92, 0.97] },
  { name: 'Sine Aequo Grand Manchettes', category: 'unique', price: 3.4, unit: 'divine', samples: 95, historyFactors: [0.95, 0.97, 0.99, 1.0] },
  { name: 'Sacred Flame Shrine Sceptre', category: 'unique', price: 24.0, unit: 'divine', samples: 44, historyFactors: [0.89, 0.92, 0.96, 0.99] },
  { name: "Olroth's Resolve Ultimate Life Flask", category: 'unique', price: 3.8, unit: 'divine', samples: 82, historyFactors: [0.87, 0.91, 0.96, 0.98] },
  { name: 'Heroic Tragedy Timeless Jewel', category: 'unique', price: 1.95, unit: 'divine', samples: 105, historyFactors: [1.04, 1.02, 1.01, 1.0] },
  { name: 'Adorned Diamond', category: 'unique', price: 29.0, unit: 'divine', samples: 51, historyFactors: [0.81, 0.86, 0.92, 0.97] },
  { name: "Mahuxotl's Machination", category: 'unique', price: 4.9, unit: 'divine', samples: 98, historyFactors: [0.95, 0.97, 0.99, 1.0] },
];

export function seedPoE2MockData(db: AtlasDatabase, league: string): {
  itemsSeeded: number;
  snapshotsSeeded: number;
  alertsSeeded: number;
} {
  const now = Date.now();
  // Slight deterministic variance per league so switching leagues shows distinct market regimes
  const leagueMultiplier =
    league === 'Standard'
      ? 1.14
      : league === 'Hardcore'
        ? 0.86
        : league === 'Dawn of the Hunt HC'
          ? 0.91
          : 1.0;

  let itemsSeeded = 0;
  let snapshotsSeeded = 0;

  const offsetsHours = [24, 12, 4, 1];

  for (const spec of POE2_MOCK_CATALOG) {
    const normalized = normalizeItemName(spec.name);
    const currentPrice =
      spec.name === 'Exalted Orb'
        ? 1
        : Number((spec.price * leagueMultiplier).toFixed(spec.unit === 'divine' ? 2 : 2));

    // Clear old snapshots for clean repeatable seeding
    db.clearSnapshotsForItem(normalized, league);

    // Insert historical snapshots
    for (let i = 0; i < offsetsHours.length; i++) {
      const ts = new Date(now - offsetsHours[i] * 3600 * 1000).toISOString();
      const historicalPrice =
        spec.name === 'Exalted Orb'
          ? 1
          : Number((currentPrice * spec.historyFactors[i]).toFixed(2));
      db.insertSnapshot({
        item_name: spec.name,
        normalized_name: normalized,
        league,
        price: historicalPrice,
        unit: spec.unit,
        sample_count: Math.max(10, Math.round(spec.samples * (0.85 + i * 0.04))),
        captured_at: ts,
      });
      snapshotsSeeded++;
    }

    // Upsert latest price + current snapshot
    db.upsertMarketItem({
      name: spec.name,
      category: spec.category,
      league,
      avg_price: currentPrice,
      unit: spec.unit,
      sample_count: spec.samples,
      updated_at: new Date(now).toISOString(),
      record_snapshot: true,
    });
    itemsSeeded++;
    snapshotsSeeded++;
  }

  // Seed starter alerts only if none exist for this league
  let alertsSeeded = 0;
  const existingAlerts = db.getAlerts(league);
  if (existingAlerts.length === 0) {
    const starterAlerts = [
      {
        item_name: 'Ingenuity Utility Belt',
        condition: 'below' as const,
        target_price: Number((21.0 * leagueMultiplier).toFixed(1)),
        unit: 'divine' as const,
        notes: '低于 21D 抄底腰带，高 Roll 可翻倍转手',
      },
      {
        item_name: 'Omen of Whittling',
        condition: 'above' as const,
        target_price: Number((4.5 * leagueMultiplier).toFixed(1)),
        unit: 'divine' as const,
        notes: '做装预兆突破 4.5D 及时分批出货',
      },
      {
        item_name: 'Breachstone',
        condition: 'below' as const,
        target_price: Number((1.5 * leagueMultiplier).toFixed(2)),
        unit: 'divine' as const,
        notes: '裂隙门票回调抄底，单把期望正收益极高',
      },
      {
        item_name: 'Divine Orb',
        condition: 'above' as const,
        target_price: Number((155 * leagueMultiplier).toFixed(0)),
        unit: 'exalted' as const,
        notes: '神圣石突破 155ex 启动跨通货抛售',
      },
    ];

    for (const alert of starterAlerts) {
      db.createAlert({
        ...alert,
        league,
        enabled: true,
      });
      alertsSeeded++;
    }
  }

  db.recordSyncMetadata(league, 'mock', itemsSeeded, new Date(now).toISOString());

  return { itemsSeeded, snapshotsSeeded, alertsSeeded };
}
