import { useCallback, useEffect, useState } from 'react';
import { Database, KeyRound, RefreshCw } from 'lucide-react';
import { ArbitrageRadar } from './components/ArbitrageRadar';
import { BossingROITracker } from './components/BossingROITracker';
import { CraftingEVCalculator } from './components/CraftingEVCalculator';
import { MarketSpikeAlerts } from './components/MarketSpikeAlerts';
import { UserscriptModal } from './components/UserscriptModal';
import { fetchAlerts, fetchConfig, fetchMarket, seedMockMarket } from './lib/api';
import { DEFAULT_LEAGUES } from './shared/types';
import type {
  CurrencyRates,
  CurrencyUnit,
  MarketItem,
  PriceAlert,
  WorkbenchTab,
} from './shared/types';

function readInitialQueryParams(): {
  tab: WorkbenchTab;
  league: string;
  focusItem?: string;
} {
  if (typeof window === 'undefined') {
    return { tab: 'arbitrage', league: DEFAULT_LEAGUES[0] };
  }
  const params = new URLSearchParams(window.location.search);
  const rawTab = params.get('tab');
  const tab: WorkbenchTab =
    rawTab === 'crafting' || rawTab === 'bossing' || rawTab === 'spikes'
      ? rawTab
      : 'arbitrage';
  const league = params.get('league')?.trim() || DEFAULT_LEAGUES[0];
  const focusItem = params.get('item')?.trim() || undefined;
  return { tab, league, focusItem };
}

export default function App() {
  const initial = readInitialQueryParams();

  const [activeTab, setActiveTab] = useState<WorkbenchTab>(initial.tab);
  const [league, setLeague] = useState<string>(initial.league);
  const [leagues, setLeagues] = useState<string[]>([...DEFAULT_LEAGUES]);
  const [baseCurrency, setBaseCurrency] = useState<CurrencyUnit>('exalted');

  const [items, setItems] = useState<MarketItem[]>([]);
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [rates, setRates] = useState<CurrencyRates>({
    divineToExalted: 148.5,
    chaosToExalted: 4.18,
  });

  const [loading, setLoading] = useState<boolean>(true);
  const [seeding, setSeeding] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [tokenRequired, setTokenRequired] = useState<boolean>(false);
  const [sessionToken, setSessionToken] = useState<string>('');
  const [showTokenInput, setShowTokenInput] = useState<boolean>(false);
  const [userscriptOpen, setUserscriptOpen] = useState<boolean>(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const loadWorkspaceData = useCallback(async (targetLeague: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [marketRes, alertList] = await Promise.all([
        fetchMarket(targetLeague),
        fetchAlerts(targetLeague),
      ]);
      setItems(marketRes.items);
      setRates(marketRes.rates);
      if (marketRes.leagues.length > 0) {
        setLeagues(marketRes.leagues);
      }
      setAlerts(alertList);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '加载行情数据失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchConfig()
      .then((cfg) => {
        setTokenRequired(cfg.tokenRequired);
        if (cfg.leagues.length > 0) setLeagues(cfg.leagues);
      })
      .catch(() => {
        // Non-fatal config check
      });
  }, []);

  useEffect(() => {
    loadWorkspaceData(league);
  }, [league, loadWorkspaceData]);

  const handleLoadMockData = async () => {
    setSeeding(true);
    setErrorMsg(null);
    try {
      const res = await seedMockMarket(league, sessionToken);
      await loadWorkspaceData(league);
      showToast(
        `已为 ${league} 载入 ${res.itemsSeeded} 项仿真行情、${res.snapshotsSeeded} 条历史快照`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '载入仿真数据失败';
      setErrorMsg(msg);
      if (msg.includes('X-Atlas-Token')) {
        setShowTokenInput(true);
      }
    } finally {
      setSeeding(false);
    }
  };

  const triggeredAlertCount = alerts.filter((a) => a.triggered).length;

  const navItems: Array<{ id: WorkbenchTab; label: string }> = [
    { id: 'arbitrage', label: '套利雷达' },
    { id: 'crafting', label: '做装期望' },
    { id: 'bossing', label: 'Boss 收益' },
    { id: 'spikes', label: '异动监控' },
  ];

  return (
    <div className="min-h-screen bg-[#0C0E12] text-[#E6EAF2] flex flex-col">
      {/* Top Navigation Bar: Strict 3-Zone Contract */}
      <header className="sticky top-0 z-30 bg-[#0C0E12]/95 backdrop-blur border-b border-[#252A36]">
        <div className="max-w-[1400px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Wordmark */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('arbitrage');
            }}
            className="font-display text-lg font-bold tracking-wide text-[#E4C07A] whitespace-nowrap shrink-0"
          >
            PoE2 Market Atlas
          </a>

          {/* Zone 2: 4 Single-line Navigation Tabs */}
          <nav
            aria-label="主工作台切换"
            className="flex items-center gap-6 overflow-x-auto no-scrollbar"
          >
            {navItems.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative py-5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-[#E4C07A]'
                      : 'text-[#9AA5B8] hover:text-[#E6EAF2]'
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span className="absolute left-0 right-0 bottom-0 h-0.5 bg-[#C89B53]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary CTA */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setUserscriptOpen(true)}
              className="px-4 py-2 text-xs font-semibold rounded-md bg-[#C89B53] text-[#0C0E12] hover:bg-[#D9AF6B] transition-colors whitespace-nowrap shrink-0"
            >
              安装油猴插件
            </button>
          </div>
        </div>
      </header>

      {/* Global Workspace Control Toolbar */}
      <div className="border-b border-[#1D222D] bg-[#101319]">
        <div className="max-w-[1400px] mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          {/* Left: League + Base Currency + Inline Cross Rates */}
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <label htmlFor="atlas-league-select" className="text-xs text-[#8F9AB0] whitespace-nowrap">
                联赛
              </label>
              <select
                id="atlas-league-select"
                value={league}
                onChange={(e) => setLeague(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-medium bg-[#161A22] border border-[#2A3040] rounded-md text-[#E6EAF2] focus:outline-none focus:border-[#C89B53]"
              >
                {leagues.map((lg) => (
                  <option key={lg} value={lg}>
                    {lg}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1 p-0.5 bg-[#161A22] border border-[#2A3040] rounded-md">
              {(
                [
                  { id: 'exalted', label: 'Exalted (ex)' },
                  { id: 'divine', label: 'Divine (div)' },
                  { id: 'chaos', label: 'Chaos (c)' },
                ] as const
              ).map((unit) => (
                <button
                  key={unit.id}
                  type="button"
                  onClick={() => setBaseCurrency(unit.id)}
                  className={`px-2.5 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                    baseCurrency === unit.id
                      ? 'bg-[#252B3B] text-[#E4C07A] font-semibold'
                      : 'text-[#8F9AB0] hover:text-[#E6EAF2]'
                  }`}
                >
                  {unit.label}
                </button>
              ))}
            </div>

            <div className="hidden xl:flex items-center gap-2 text-xs text-[#8F9AB0] font-mono tabular-nums">
              <span>1 Div = {rates.divineToExalted.toFixed(1)} ex</span>
              <span aria-hidden="true">·</span>
              <span>1 Chaos = {rates.chaosToExalted.toFixed(2)} ex</span>
              <span aria-hidden="true">·</span>
              <span>收录 {items.length} 项</span>
              {triggeredAlertCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('spikes')}
                    className="text-[#4ADE80] hover:underline"
                  >
                    已触发 {triggeredAlertCount} 条预警
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Right: Mock Seed + Refresh + Optional Write Token */}
          <div className="flex flex-wrap items-center gap-2.5">
            {(tokenRequired || showTokenInput) && (
              <div className="flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#E4C07A]" />
                <input
                  type="password"
                  value={sessionToken}
                  onChange={(e) => setSessionToken(e.target.value)}
                  placeholder="输入 X-Atlas-Token"
                  aria-label="X-Atlas-Token"
                  className="w-40 px-2.5 py-1.5 text-xs bg-[#0C0E12] border border-[#2E3545] rounded-md text-[#E6EAF2] placeholder:text-[#5B657A] focus:outline-none focus:border-[#C89B53]"
                />
              </div>
            )}

            <button
              type="button"
              onClick={handleLoadMockData}
              disabled={seeding}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#C89B53]/50 bg-[#1B1914] text-[#E4C07A] hover:bg-[#262116] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Database className="w-3.5 h-3.5" />
              {seeding ? '载入中...' : '载入仿真行情'}
            </button>

            <button
              type="button"
              onClick={() => loadWorkspaceData(league)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#2A3040] bg-[#161A22] text-[#CBD3E1] hover:border-[#414B63] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </button>
          </div>
        </div>
      </div>

      {/* Feedback Banners */}
      {(errorMsg || toastMsg) && (
        <div className="max-w-[1400px] w-full mx-auto px-6 pt-4">
          {errorMsg && (
            <div className="px-4 py-2.5 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 text-xs text-[#FCA5A5]">
              {errorMsg}
            </div>
          )}
          {toastMsg && !errorMsg && (
            <div className="px-4 py-2.5 rounded-md border border-[#22C55E]/40 bg-[#22C55E]/10 text-xs text-[#86EFAC]">
              {toastMsg}
            </div>
          )}
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto px-6 py-6">
        {activeTab === 'arbitrage' && (
          <ArbitrageRadar
            items={items}
            rates={rates}
            baseCurrency={baseCurrency}
            onLoadMock={handleLoadMockData}
            loading={loading}
          />
        )}

        {activeTab === 'crafting' && (
          <CraftingEVCalculator
            items={items}
            rates={rates}
            baseCurrency={baseCurrency}
          />
        )}

        {activeTab === 'bossing' && (
          <BossingROITracker
            items={items}
            rates={rates}
            baseCurrency={baseCurrency}
            onLoadMock={handleLoadMockData}
            loading={loading}
          />
        )}

        {activeTab === 'spikes' && (
          <MarketSpikeAlerts
            league={league}
            items={items}
            alerts={alerts}
            rates={rates}
            baseCurrency={baseCurrency}
            token={sessionToken}
            initialFocusItem={initial.focusItem}
            onAlertsChanged={() => loadWorkspaceData(league)}
            onLoadMock={handleLoadMockData}
            loading={loading}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#1C212C] py-4 px-6">
        <div className="max-w-[1400px] mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-[#6F7B91]">
          <span>PoE2 Market Atlas · 本地 SQLite 持久化行情工作台</span>
          <div className="flex items-center gap-4">
            <a
              href="/atlas-helper.user.js"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#E4C07A] transition-colors"
            >
              油猴脚本 (/atlas-helper.user.js)
            </a>
            <button
              type="button"
              onClick={() => setUserscriptOpen(true)}
              className="hover:text-[#E4C07A] transition-colors"
            >
              插件配置与同步测试
            </button>
          </div>
        </div>
      </footer>

      <UserscriptModal
        open={userscriptOpen}
        league={league}
        token={sessionToken}
        tokenRequired={tokenRequired}
        onClose={() => setUserscriptOpen(false)}
        onDataUpdated={() => loadWorkspaceData(league)}
      />
    </div>
  );
}
