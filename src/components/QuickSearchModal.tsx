import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Check, Copy, ExternalLink, Search, TrendingUp, X } from 'lucide-react';
import { buildTrade2SearchUrl } from '../lib/poe2Tools';
import {
  CATEGORY_LABELS,
  convertPrice,
  formatCurrency,
  formatPriceSource,
  formatSignedPercent,
  normalizeConfidence,
  PRICE_CONFIDENCE_LABELS,
} from '../shared/types';
import type { CurrencyRates, CurrencyUnit, MarketItem } from '../shared/types';

interface QuickSearchModalProps {
  open: boolean;
  league: string;
  items: MarketItem[];
  rates: CurrencyRates;
  baseCurrency: CurrencyUnit;
  onClose: () => void;
  onInspectItem: (itemName: string) => void;
  onQuickAlert: (item: MarketItem) => void;
}

export function QuickSearchModal({
  open,
  league,
  items,
  rates,
  baseCurrency,
  onClose,
  onInspectItem,
  onQuickAlert,
}: QuickSearchModalProps) {
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const t = setTimeout(() => inputRef.current?.focus(), 20);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? items.filter(
          (i) =>
            i.name.toLowerCase().includes(q) ||
            CATEGORY_LABELS[i.category].toLowerCase().includes(q)
        )
      : items;
    return list.slice(0, 18);
  }, [items, query]);

  if (!open) return null;

  const handleCopyPrice = async (item: MarketItem) => {
    const priceBase = convertPrice(item.avg_price, item.unit, baseCurrency, rates);
    try {
      await navigator.clipboard.writeText(`${item.name}: ${formatCurrency(priceBase, baseCurrency)}`);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1400);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 pt-[10vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="全局行情速查"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl border border-[#2D3546] bg-[#13161C] rounded-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[#252A36]">
          <Search className="w-4 h-4 text-[#C89B53] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="输入任意物品名称或分类快速查价（如 Divine、Omen、Essence、Fragment）..."
            className="flex-1 bg-transparent text-sm text-[#E6EAF2] placeholder:text-[#667187] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#8F9AB0] hover:text-[#E6EAF2]"
            aria-label="关闭速查"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[58vh] overflow-y-auto divide-y divide-[#1E232E]">
          {matches.map((item) => {
            const priceBase = convertPrice(item.avg_price, item.unit, baseCurrency, rates);
            const changeCls =
              item.change_24h === null
                ? 'text-[#6F7B91]'
                : item.change_24h >= 15
                  ? 'text-[#EAB308]'
                  : item.change_24h >= 0
                    ? 'text-[#22C55E]'
                    : 'text-[#EF4444]';
            return (
              <div
                key={item.id}
                className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-[#191E28] transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-[#E6EAF2] truncate">{item.name}</div>
                  <div className="text-xs text-[#7A859C] flex flex-wrap items-center gap-x-2 mt-0.5">
                    <span>{CATEGORY_LABELS[item.category]}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        item.price_source === 'dual_api' || item.price_source === 'trade2_live'
                          ? 'text-[#4ADE80]'
                          : 'text-[#9AA5B8]'
                      }
                    >
                      {formatPriceSource(item.price_source)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{PRICE_CONFIDENCE_LABELS[normalizeConfidence(item.confidence)]}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">样本 {item.sample_count}</span>
                    {item.source_divergence_pct !== null &&
                      item.source_divergence_pct !== undefined &&
                      item.source_divergence_pct >= 18 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#F59E0B] font-mono tabular-nums">
                            分歧 {item.source_divergence_pct.toFixed(0)}%
                          </span>
                        </>
                      )}
                  </div>
                </div>

                <div className="text-right font-mono tabular-nums shrink-0">
                  <div className="text-sm font-semibold text-[#E4C07A]">
                    {formatCurrency(priceBase, baseCurrency)}
                  </div>
                  <div className={`text-xs ${changeCls}`}>
                    24h {formatSignedPercent(item.change_24h)}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={buildTrade2SearchUrl(league, item.name)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="在 Trade2 查价"
                    className="p-1.5 rounded border border-[#2A3040] text-[#9AA5B8] hover:border-[#C89B53] hover:text-[#E4C07A]"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() => handleCopyPrice(item)}
                    title="复制价格"
                    className="p-1.5 rounded border border-[#2A3040] text-[#9AA5B8] hover:border-[#C89B53] hover:text-[#E4C07A]"
                  >
                    {copiedId === item.id ? (
                      <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onInspectItem(item.name);
                      onClose();
                    }}
                    title="查看历史快照走势"
                    className="p-1.5 rounded border border-[#2A3040] text-[#9AA5B8] hover:border-[#C89B53] hover:text-[#E4C07A]"
                  >
                    <TrendingUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onQuickAlert(item);
                      onClose();
                    }}
                    title="一键创建抄底预警"
                    className="p-1.5 rounded border border-[#2A3040] text-[#9AA5B8] hover:border-[#C89B53] hover:text-[#E4C07A]"
                  >
                    <Bell className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}

          {matches.length === 0 && (
            <div className="py-10 text-center text-xs text-[#8F9AB0]">
              未找到匹配物品，请尝试更换关键词或先同步实时行情。
            </div>
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-[#252A36] bg-[#101318] flex items-center justify-between text-[11px] text-[#7A859C]">
          <span>快捷键 Ctrl/Cmd + K 随时呼出 · Esc 关闭</span>
          <span>共检索 {items.length} 项物品</span>
        </div>
      </div>
    </div>
  );
}
