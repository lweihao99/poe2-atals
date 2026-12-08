import { useState } from 'react';
import { Check, Copy, Download, ExternalLink, FlaskConical, X } from 'lucide-react';
import { testHelperIngest } from '../lib/api';
import type { HelperIngestResponse } from '../shared/types';

interface UserscriptModalProps {
  open: boolean;
  league: string;
  token: string;
  tokenRequired: boolean;
  onClose: () => void;
  onDataUpdated: () => Promise<void>;
}

export function UserscriptModal({
  open,
  league,
  token,
  tokenRequired,
  onClose,
  onDataUpdated,
}: UserscriptModalProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [testingIngest, setTestingIngest] = useState(false);
  const [ingestResult, setIngestResult] = useState<HelperIngestResponse | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  if (!open) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const scriptUrl = `${origin}/atlas-helper.user.js`;

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(scriptUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  // Simulates a realistic Trade2 scrape batch containing lowball price-fixers and outlier listings
  const handleRunTrimmedTest = async () => {
    setTestingIngest(true);
    setTestError(null);
    setIngestResult(null);
    try {
      const sampleListings = [
        // 2 fake price-fix lowballs (lowest 20% -> stripped!)
        { name: 'Divine Orb', price: 112, unit: 'exalted', category: 'currency' },
        { name: 'Divine Orb', price: 118, unit: 'exalted', category: 'currency' },
        // Normal market cluster
        { name: 'Divine Orb', price: 147, unit: 'exalted', category: 'currency' },
        { name: 'Divine Orb', price: 148, unit: 'exalted', category: 'currency' },
        { name: 'Divine Orb', price: 149, unit: 'exalted', category: 'currency' },
        { name: 'Divine Orb', price: 150, unit: 'exalted', category: 'currency' },
        { name: 'Divine Orb', price: 151, unit: 'exalted', category: 'currency' },
        { name: 'Divine Orb', price: 152, unit: 'exalted', category: 'currency' },
        { name: 'Divine Orb', price: 153, unit: 'exalted', category: 'currency' },
        // 1 troll high outlier (highest 10% -> stripped!)
        { name: 'Divine Orb', price: 320, unit: 'exalted', category: 'currency' },
      ];
      const res = await testHelperIngest(league, sampleListings, token);
      setIngestResult(res);
      await onDataUpdated();
    } catch (err) {
      setTestError(err instanceof Error ? err.message : '测试调用失败');
    } finally {
      setTestingIngest(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="userscript-modal-title"
    >
      <div className="w-full max-w-2xl border border-[#2A3040] bg-[#13161C] rounded-lg shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#252A36] flex items-center justify-between">
          <div>
            <h2 id="userscript-modal-title" className="text-base font-semibold text-[#E6EAF2]">
              安装 PoE2 Trade2 油猴辅助插件
            </h2>
            <p className="text-xs text-[#8F9AB0] mt-0.5">
              匹配 https://www.pathofexile.com/trade2* · 支持普通搜索页与 Bulk Exchange 通货页
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="p-1.5 text-[#8F9AB0] hover:text-[#E6EAF2]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6 text-sm">
          {/* Direct Install Actions */}
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="/atlas-helper.user.js"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-md bg-[#C89B53] text-[#0C0E12] hover:bg-[#D9AF6B] transition-colors"
            >
              <Download className="w-4 h-4" />
              直接安装脚本 (/atlas-helper.user.js)
              <ExternalLink className="w-3.5 h-3.5" />
            </a>

            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium rounded-md border border-[#2E3545] text-[#CBD3E1] hover:border-[#C89B53] hover:text-[#E4C07A] transition-colors"
            >
              {copiedUrl ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                  已复制脚本链接
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  复制脚本地址
                </>
              )}
            </button>
          </div>

          <div className="p-3 rounded bg-[#0C0E12] border border-[#252A36] font-mono text-xs text-[#9AA5B8] break-all">
            {scriptUrl}
          </div>

          {/* Step-by-step instructions */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-[#E4C07A]">安装与联动步骤</h3>
            <ol className="space-y-2 text-xs text-[#CBD3E1] list-decimal list-inside leading-relaxed">
              <li>在浏览器安装 Tampermonkey（油猴）扩展后，点击上方“直接安装脚本”按钮完成导入。</li>
              <li>打开官方交易站 <span className="font-mono text-[#E6EAF2]">https://www.pathofexile.com/trade2</span> 任意搜索或通货兑换页面，右下角将自动显示悬浮 HUD。</li>
              <li>
                HUD 已自动预填当前部署主站地址；
                {tokenRequired
                  ? ' 当前服务端已启用写入鉴权，请在 HUD 中填写与服务端一致的 ATLAS_INGEST_TOKEN。'
                  : ' 当前处于本地调试模式（未设置 ATLAS_INGEST_TOKEN），可直接测试同步。'}
              </li>
              <li>
                <span className="text-[#E6EAF2] font-medium">自动标价（读主站）</span>：开启后调用 <span className="font-mono">POST /api/helper/lookup</span>，挂单低于均价 12% 自动标绿提示低价，24h 涨幅 ≥ 15% 标黄提示异动，卡片附带“监控”与“主站分析”按钮。
              </li>
              <li>
                <span className="text-[#E6EAF2] font-medium">同步挂单（喂主站）</span>：点击“同步本页挂单”调用 <span className="font-mono">POST /api/helper/ingest</span>，服务端自动剔除最低 20% 钓鱼假单与最高 10% 异常挂单后，计算截尾中位数入库并写入历史快照。
              </li>
            </ol>
          </div>

          {/* Interactive Trimmed-Median API Verification */}
          <div className="pt-4 border-t border-[#252A36] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-[#E6EAF2]">
                  验证去极值截尾中位数入库接口 (/api/helper/ingest)
                </h3>
                <p className="text-xs text-[#8F9AB0] mt-0.5">
                  模拟发送 10 条 Divine Orb 挂单（含 2 条低价钓鱼单 112/118ex 与 1 条高价异常单 320ex）
                </p>
              </div>
              <button
                type="button"
                onClick={handleRunTrimmedTest}
                disabled={testingIngest}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[#2E3545] bg-[#191E28] text-[#E4C07A] hover:border-[#C89B53] disabled:opacity-50 whitespace-nowrap"
              >
                <FlaskConical className="w-3.5 h-3.5" />
                {testingIngest ? '同步测试中...' : '运行模拟同步'}
              </button>
            </div>

            {testError && <div className="text-xs text-[#EF4444]">{testError}</div>}

            {ingestResult && ingestResult.results[0] && (
              <div className="p-3 rounded bg-[#0C0E12] border border-[#22C55E]/40 text-xs font-mono tabular-nums space-y-1 text-[#CBD3E1]">
                <div className="text-[#4ADE80] font-semibold">
                  入库成功 · 联赛 {ingestResult.league}
                </div>
                <div>
                  原始样本: {ingestResult.results[0].raw_count} 条 · 剔除最低 20%: {ingestResult.results[0].dropped_low} 条 · 剔除最高 10%: {ingestResult.results[0].dropped_high} 条
                </div>
                <div>
                  截尾中位数均价: <span className="text-[#E4C07A]">{ingestResult.results[0].avg_price} {ingestResult.results[0].unit}</span>（已同步写入 market_items 与 price_snapshots）
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
