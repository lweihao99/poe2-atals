# PoE2 Market Atlas

> **[中文](./README.md) | [English](./README_EN.md)**

面向 **Path of Exile 2 (PoE2)** 的全栈行情分析、通货套利与 Trade2 油猴同步工作台。基于 **Node.js 22 原生 SQLite (`node:sqlite`) + Express + React 19 + Tailwind CSS v4** 构建，支持开箱即用本地部署、Docker 独立容器部署以及跨站油猴实时采数联动。

---

## 核心功能

### 1. 跨通货套利雷达（Arbitrage Radar）
- 自动扫描通货间的 **双向做市（Bid/Ask）** 与 **三角套利路径**（如 `Divine → Exalted → Chaos → Divine` 等）。
- 支持自定义投入本金、Faustus 市集金币税系数与最低流动性门槛，输出净收益、ROI 及核心指标 **每万金币净收益**。
- 选中路径可查看分步兑换拆解，并支持 **一键复制最优挂单比例**。

### 2. 终局做装期望模拟器（Crafting EV Calculator）
- 内置多套 PoE2 终局做装模板（双弦弓、专家术士法袍、+3 全技能护身符），支持自定义增删阶段、材料与命中率。
- 支持区分 **失败原地重试** 与 **失败炸胚重头来（Brick Reset）**，通过 2,000 次确定性蒙特卡洛模拟计算 **期望总成本 (EV)**、**P50** 与 **90% 分位预算 (P90)**。
- 自动联动实时市价，输入成品市价即可给出 **自制 vs 直购** 盈亏结论与累计成装概率曲线。

### 3. 巅峰 Boss 门票与收益 ROI 追踪器（Bossing ROI）
- 覆盖尘埃之王、裂隙之主 Xesht、灰烬仲裁者、迷雾幻象、远征之王 Olroth 与混沌试炼大师 6 大巅峰首领。
- 自动汇总门票碎片成本与专属掉落池期望产出，计算单把期望净利、回本出货门槛与预估时薪。
- 当门票成本暴涨导致单把期望转负时，自动标红触发 **亏损预警 · 门票倒挂** 提示。

### 4. 实时物价异动与抄底监控（Market Spike & Alert）
- 基于历史快照表 `price_snapshots` 计算 **1h / 4h / 24h** 涨跌幅异动榜，支持按涨跌幅、样本数与物品分类多维筛选，点击可查看历史价格走势折线图。
- 完整支持自定义价格预警规则（`below` 低于抄底 / `above` 高于出货）的增删改启停，并实时比对最新市价自动高亮触发项。
- 顶部工具栏内置 **「载入仿真行情」** 一键按钮，空库时即可快速生成完整 PoE2 仿真行情、历史快照与示例监控规则。

### 5. 托管式 Trade2 油猴辅助插件（`/atlas-helper.user.js`）
- 匹配官方交易站 `https://www.pathofexile.com/trade2*`，兼容 **普通搜索页** 与 **Bulk Exchange 通货兑换页**。
- **自动标价（读主站）**：批量查询 `POST /api/helper/lookup`，低于均价 12% 标绿提示低价、24h 涨幅 ≥ 15% 标黄提示异动，每条挂单附带「监控」与「主站分析」快捷按钮。
- **一键喂数（写主站）**：右下角悬浮 HUD 点击「同步本页挂单」提交至 `POST /api/helper/ingest`，服务端先执行 **去极值截尾中位数算法（剔除最低 20% 钓鱼低价单与最高 10% 异常高价单）** 再入库并记录历史快照。
- **安全 DOM 渲染**：油猴脚本全程使用 `document.createElement` 与 `textContent` 构建界面，零 `innerHTML` 拼接。

---

## 环境要求与快速开始

### 前置依赖
- **Node.js `>= 22.18.0`**（利用内置 `node:sqlite` 与原生 TypeScript 支持，无需编译原生 SQLite 扩展）

### 本地开发运行

```bash
# 1. 克隆仓库并安装依赖
git clone <your-repo-url>
cd poe2-market-atlas
npm install

# 2. 复制环境变量模板（可选）
cp .env.example .env

# 3. 启动开发服务器（默认监听 3000 端口）
npm run dev
```

打开浏览器访问 `http://localhost:3000`，点击工具栏 **「载入仿真行情」** 即可体验全部四个工作台。

### 生产构建与启动

```bash
npm run lint
npm run build
NODE_ENV=production npm start
```

---

## 环境变量说明

在 `.env` 或部署平台 Secrets 中配置：

| 变量名 | 是否必填 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `PORT` | 否 | `3000` | HTTP 服务监听端口 |
| `ATLAS_INGEST_TOKEN` | 否 | 空（本地调试模式） | 写接口鉴权令牌。留空允许本地调试；配置后所有写接口必须携带请求头 `X-Atlas-Token` |
| `ATLAS_DB_PATH` | 否 | `./data/market-atlas.db` | 本地 SQLite 数据库文件路径 |
| `APP_URL` | 否 | — | 外部部署域名（用于 CORS 源校验） |

---

## Docker 容器化部署

仓库内置多阶段 `Dockerfile`（基于 `node:22-alpine`，非 root 用户运行并暴露 `/api/config` 健康检查）：

```bash
# 构建镜像
docker build -t poe2-market-atlas .

# 启动容器并挂载 SQLite 持久化数据卷
docker run -d \
  --name poe2-market-atlas \
  -p 3000:3000 \
  -e ATLAS_INGEST_TOKEN="change-me-to-a-strong-token" \
  -v poe2_atlas_data:/app/data \
  poe2-market-atlas
```

---

## 油猴插件安装指南

1. 在浏览器安装 [Tampermonkey](https://www.tampermonkey.net/) 扩展。
2. 访问你部署的主站，点击顶部导航栏 **「安装油猴插件」**，或直接打开 `https://<your-domain>/atlas-helper.user.js` 完成安装。
3. 打开 `https://www.pathofexile.com/trade2`，在页面右下角悬浮 HUD 中确认主站地址；若服务端配置了 `ATLAS_INGEST_TOKEN`，请同步填入 HUD 的 Token 输入框。
4. 开启「自动标价」或点击「同步本页挂单」即可与主站双向联动。

---

## 服务端核心接口概览

| 方法与路径 | 鉴权 | 说明 |
| :--- | :--- | :--- |
| `GET /atlas-helper.user.js` | 公开 | 获取自动注入当前站点地址的油猴脚本 |
| `GET /api/external/leagues` | 公开 | 从 `poe.ninja` 拉取当前活跃的 PoE2 实时联赛列表 |
| `POST /api/market/sync-live` | 写令牌 | 从 `poe.ninja` PoE2 Economy API 拉取通货、预兆、精华、碎片与灵魂核心实时行情及快照入库 |
| `GET /api/market?league=...` | 公开 | 获取指定联赛最新聚合行情、汇率、数据来源与统计 |
| `GET /api/market/history?league=...&item=...` | 公开 | 获取单个物品的历史快照时间序列 |
| `POST /api/market/seed-mock` | 写令牌 | 一键载入 PoE2 仿真行情、历史快照与示例预警 |
| `GET / POST / PATCH / DELETE /api/alerts` | 写操作需令牌 | 价格预警规则管理（自动计算实时触发状态） |
| `POST /api/helper/lookup` | 公开 (CORS) | Trade2 油猴批量查均价、24h 涨跌幅与监控状态 |
| `POST /api/helper/ingest` | 写令牌 (CORS) | Trade2 挂单同步入库（剔除最低 20% + 最高 10% 截尾中位数） |
| `POST /api/helper/alerts` | 写令牌 (CORS) | 从 Trade2 挂单卡片一键创建主站价格预警 |

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。
