# DESIGN · themvpis（T1 · 柠檬 GOAT 标准版 / 橘色球场地板）

> 产品事实见 [PRODUCT.md](PRODUCT.md)，方向契约见 `.impeccable/surfaces/miniprogram-pages-index-index-wxml.md`，终审报告见 [docs/design/final-review.md](docs/design/final-review.md)，上线清理见 [docs/design/qa-report.md](docs/design/qa-report.md)。
> 平台：微信小程序（WXML/WXSS + 云开发）。本文件以**当前源码**为唯一事实来源，记录 2026-12-24 终审修复后的真实系统。

## 世界与材料

继承 `icon.png` 的 GOAT 吉祥物与橙色 1 号球衣，界面是**橘色球场地板 + 白色球场线 + 白色贴纸卡 + 深墨框**：地板 `#e66c1f`、白线 `#ffffff`（透明度 .35、边界 10rpx），纯白贴纸卡靠明度与柔和落影浮在地板上，顶栏与底栏同为深墨 `#1b2733` 框住球场。圆形头像磁贴带 ≤1° 微倾，橙色 1 号球衣徽章是首页识别符号。拒绝描边、深色 LED 与玻璃拟态。

## 色彩 token（`miniprogram/app.wxss`，唯一来源）

| 角色 | Token | 值 | 用途与对比度 |
|---|---|---|---|
| 橘色地板 / 暖底栏 / 纸面 | `--outer` / `--board` / `--paper` | `#e66c1f` / `#fff6ee` / `#ffffff` | 橘色球场地板与白色贴纸 |
| 冷色锚点 | `--accent-cool` | `#eaf3ff` | 批注、撤销，中和暖色 |
| 球场线 | `--court` | `#ffffff` | 仅 `z-index: 0` 底层背景，透明度 .35 |
| 主墨 / 次要墨 | `--ink` / `--ink-2` | `#1b2733` / `#5b6b76` | 14.40:1 / 5.23:1 on `--board` |
| 禁用态 | `--disabled-ink` / `--disabled-bg` | `#5b6b76` / `#f1f4f8` | 5.00:1，替代整体 opacity 折叠 |
| **选中态** | `--selected` + `--selected-ink` | `#ffe14d` + `#1a232c` | **12.21:1**；严格保留给「当前选中 / 轮到挑人 / 已投票 / 勾选框」；胜方盖章为例外并已写入本表下注 |
| **主行动** | `--marker` + `--on-marker` | `#ff7a29` + `#1a232c` | **6.11:1**；创建球局、结束比赛、1 号徽章；**FAB 例外用深墨底白字**避免融进橘地板 |
| **轻动作** | `--marker-action` + `--marker-ink` | `#fff4ec` + `#c2410c` | 4.78:1；记分面板 `+1/+2/+3` 与橙字 |
| 队伍 A/B/C/D | `--team-a/b/c/d` | `#ff7a29` / `#1d4ed8` / `#146c43` / `#6d28d9` | 首字母磁贴、比分、队标（对各自浅底 ≥5.77:1） |
| 红笔 | `--red-pen` | `#c42419` | 退出划线、犯规与错误态 |

配色纪律：橘地板上的分区标题 `.u-sec` 为**白色贴纸胶囊 + `--ink`**（15.17:1），白字直压橘地板仅 3.22:1 不达 AA；小号说明同样进白贴纸。深墨底栏与顶部导航同色；`utils/tokens.js` 的 `courtFloor: '#e66c1f'`、`board: '#fff6ee'` 与海报同源，海报白线设 `globalAlpha=.35`、纸面无描边。胜方/冠军盖章（`session.wxss`/`match.wxss`/`poster.js`）是柠檬黄的唯一允许例外。

## 字体与数字

系统无衬线（`PingFang SC` / `-apple-system`），字重 600–900。主阶梯 `24 / 28 / 32 / 36rpx`，统计数字 44rpx、比赛页比分 72rpx（海报印刷体 104px 为例外），全部等宽 `tabular-nums`。标题配 8rpx 球衣橙下划线；小标签允许 20–26rpx 作为紧凑例外。

## 组件与几何

- `components/court-lines`：纯 WXSS 半场线稿，`z-index: 0` 固定底层；`app.wxss` 的 `.page > view:not(.fab):not(.modal-root):not(.bar):not(.sheet-root)` 规则把所有内容置于 `z-index: 1`。
- `components/profile-drawer`：`styleIsolation: apply-shared` 穿透全局类，含 `.avatar-btn::after` 重置与 reduced-motion。
- `u-jersey`：橙色圆形 1 号 GOAT 徽章，首页「我的战绩」、球友榜「★」与资料抽屉共用。
- 共享类：`u-card`、`u-marker-title`、`u-sec`（白贴纸胶囊）、`u-note`、`u-btn*`、`u-num`、`u-tap-hover`、`u-safe-bottom`。圆角 8/16rpx，无描边 + 柔和落影。
- **头像磁贴**：圆形头像或首字母占位 + 24rpx 紧凑名字，≥88rpx 热区，±1° 微倾；队长以橙点 + 浅桃「★ 队长」标记，移除队长为队头右侧小号纯文字动作（88rpx 热区）；仅当前轮到挑人的队伍整块亮柠檬黄。
- **蛇形路径**：`session.js` 按未满员队伍生成 `activeKeys + reverse(activeKeys)`，只高亮当前轮到的一个节点，与云函数 `currentPicker` 一致。
- **待选名单一步一按钮**：每人一个「加进队伍 ›」/「选择队伍 ›」，点击弹出 4 列队伍选择面板（`4/4 已满` 禁用态）；自选模式未报名者点「参加并选择队伍」直接用同一面板完成报名 + 选队。
- **8 键记分面板**：点球员才弹出，8 个 88rpx 按钮按 3+3+2 排列，带可见「加分 / 减分 / 犯规」分组标签；`+1/+2/+3` 浅桃底橙字、`−1/−2/−3` 浅灰底、`+犯规/−犯规` 浅红底红字；连续记分保持面板打开并显示该球员实时得分/犯规，面板内置「撤销上一笔」，底部「完成」显式关闭。
- **战绩海报**：橘色地板 + .35 白线 + 白色纸面 + 双队大比分与倾斜橙线 + 胜方盖章（未结束时显示「比赛进行中」）+ 双列阵容。

## 导航与图标

2 项文字+图标 **自定义 tabBar**（`custom-tab-bar/`），深墨 dock `#1b2733` 与顶部导航呼应，白图标白标签、选中柠檬黄图标，纯几何 CSS 绘制；`height: 100%` 填满微信原生栏位，`padding-top: 16rpx` + `env(safe-area-inset-bottom)` 垂直居中；`app.json` 回退栏位同步深墨。首页深墨 FAB 位于 `144rpx + safe-area`，与 dock 和列表末行均留呼吸空间。81×81 原生图标见 [assets-provenance.md](docs/design/assets-provenance.md)。

**篮球弹跳加载**：`components/goat-loading` 全屏橘地板 + 居中白色贴纸卡，仅保留一颗 120rpx 白色缝线篮球在地面线上做重力弹跳（加速下落、触地压扁贴地、减速回弹），地面影子同步缩放深浅，共用 1s 周期；文案「正在加载…」；reduced-motion 下静止定格在触地瞬间。品牌 GOAT 形象由 `icon.png` 与 `u-jersey` 承载，不进入加载态。

## 交互契约

- 触控底线 **≥88rpx**（主按钮 ≥96rpx），全部交互控件满足；星级展示、评分唯一入口 88rpx 的 `±0.5` 按钮。
- 结束比赛**严格冻结**：后端拒绝已结束比赛的 `matchJoin`/`matchToggle`/`matchAdjust`/`startMatch`/`endMatch`（`MATCH_ENDED`），确认文案为「结束后名单与分数定格，胜负不可修改」。
- 实时同步：`utils/realtime.js` 在 database_v2 禁用 watch，采用活跃 4s / 空闲 15s 退避轮询（ADR 0008），`setData` 差异比对跳过无变化轮询；头像批量 `getTempFileURL` + 缓存；云函数 `listPlayers`/`playerProfile` 批量查询、`getMatch` 返回完整球员名。
- 错误恢复：`utils/api.js` 将 SDK/云函数错误映射为平实中文；详情页错误态保留「返回球友列表」与单行「重试」；所有弹层与抽屉支持 reduced-motion。

## T 方案拓展（参考，未落地）

| 拓展 | 变化 | 预览 |
|---|---|---|
| T1 · 柠檬 GOAT 标准版 | 当前落地配色的独立三屏稿 | [HTML](docs/design/demos/bright/t1-goat-lemon.html) · [PNG](docs/design/demos/bright/t1-goat-lemon.png) |
| T2 · 蓝白号码布贴纸 | 钴蓝 `#2563eb` 任主行动，柠檬黄仍为选中，橙仅给比分与 GOAT | [HTML](docs/design/demos/bright/t2-court-blue.html) · [PNG](docs/design/demos/bright/t2-court-blue.png) |
| T3 · 薄荷球衣贴纸 | 记分键改薄荷 `#e3f7ed` + 深绿字，犯规键改珊瑚 `#fff0ec` | [HTML](docs/design/demos/bright/t3-mint-sticker.html) · [PNG](docs/design/demos/bright/t3-mint-sticker.png) |

## 验证状态

静态校验全绿；四线并行终审见 [docs/design/final-review.md](docs/design/final-review.md)，P0/P1 已按用户决策修复并部署 `api` 云函数。上线前执行 [qa-report.md](docs/design/qa-report.md) 第 5 节的 `qaTag: mvpis-qa-20261223` 清理命令并删除 `qa-seed` 函数。
