# DESIGN · themvpis（T · 球衣号码贴纸 / 配色优化版）

> 产品事实见 [PRODUCT.md](PRODUCT.md)，方向契约见 `.impeccable/surfaces/miniprogram-pages-index-index-wxml.md`，审计基线见 [docs/design/audit.md](docs/design/audit.md)，流程验证见 [docs/design/qa-report.md](docs/design/qa-report.md)。
> 平台：微信小程序（WXML/WXSS + 云开发）。用户 2026-12-23 选定 **T1 · 柠檬 GOAT 标准版**并要求优化配色；本文件记录落地后的真实系统。

## 世界与材料

继承 `icon.png` 的 GOAT 吉祥物与橙色 1 号球衣，把界面做成**橘色球场地板 + 白色球场线 + 白色贴纸卡**：地板是 `#e66c1f`、线稿是 `#ffffff`，纯白贴纸卡靠明度与柔和落影浮在地板上，圆形头像磁贴带 ≤1° 轻微倾角，橙色 1 号球衣徽章是首页识别符号。拒绝描边、深色 LED 与玻璃拟态。

## 色彩 token（`miniprogram/app.wxss`）

| 角色 | Token | 值 | 用途与对比度 |
|---|---|---|---|
| 橘色地板 / 暖底栏 / 纸面 | `--outer` / `--board` / `--paper` | `#e66c1f` / `#fff6ee` / `#ffffff` | 橘色球场地板与白色贴纸 |
| 冷色锚点 | `--accent-cool` | `#eaf3ff` | 批注、撤销条，中和暖色 |
| 球场线 | `--court` | `#ffffff` | 白色标线，仅 `z-index: 0` 底层背景（透明度 .55） |
| 主墨 / 次要墨 | `--ink` / `--ink-2` | `#1b2733` / `#5b6b76` | 14.40:1 / 5.23:1 on `--board` |
| **选中态** | `--selected` + `--selected-ink` | `#ffe14d` + `#1a232c` | **12.21:1**；严格保留给「当前选中 / 轮到挑人 / 已投票」，不做装饰性着色 |
| **主行动** | `--marker` + `--on-marker` | `#ff7a29` + `#1a232c` | **6.11:1**；创建球局、结束比赛、FAB、1 号徽章 |
| **轻动作** | `--marker-action` + `--marker-ink` | `#fff4ec` + `#c2410c` | 4.78:1；记分面板 `+1/+2/+3` 与橙色文字 |
| 队伍 A/B/C/D | `--team-a/b/c/d` | `#ff7a29` / `#1d4ed8` / `#146c43` / `#6d28d9` | 首字母磁贴、比分、队标（对各自浅底 ≥5.77:1） |
| 红笔 | `--red-pen` | `#c42419` | 退出划线、犯规与错误态 |

配色优化要点：橘色地板与白线把贴纸墙的材质说清，线稿透明度 .35、边界退至 10rpx、页面留白 32rpx，与卡片和文字保持呼吸距离；浮在橘色地板上的**大号分区标题用白色粗体**（32rpx 大字 3.22:1 达 WCAG AA 大字 3:1），小号说明放进白色贴纸胶囊；底部自定义 tabBar 用橘色底 + 白字白图标，选中态柠檬黄图标。橙色 FAB 改深墨底白字避免融进地板；以 `#eaf3ff` 冷色锚点平衡暖色；把「选中 / 主行动 / 轻动作」拆成三个独立色阶，互不混淆。海报在 `miniprogram/utils/tokens.js` 复用同一套语义值。

## 字体与数字

系统无衬线（`PingFang SC` / `-apple-system`），字重 600–900。字号阶梯 `24 / 28 / 32 / 36rpx`，统计数字 44rpx、比分 104rpx，全部等宽 `tabular-nums`。标题配 8rpx 球衣橙下划线。

## 组件与几何

- `components/court-lines`：纯 WXSS 半场线稿，`z-index: 0` 固定底层；`app.wxss` 的 `.page > view:not(.fab):not(.modal-root):not(.bar):not(.sheet-root)` 规则把所有内容置于 `z-index: 1`，线条只在背景留白可见。
- `components/profile-drawer`：`styleIsolation: apply-shared` 穿透全局类，白板侧页享有橙色主按钮、1 号徽章与 `.avatar-btn::after` 重置。
- `u-jersey`：橙色圆形 1 号 GOAT 徽章，首页「我的战绩」、球友榜「★」与资料抽屉共用识别符号。
- 共享类：`u-card`（无描边 + `0 6rpx 18rpx rgba(27,39,51,.07)` 贴纸落影）、`u-marker-title`、`u-note`、`u-btn*`、`u-chip`、`u-num`、`u-tap-hover`（微抬升 2rpx）、`u-safe-bottom`。
- **头像磁贴**：圆形头像或首字母占位 + 24rpx 紧凑名字，无描边，≥88rpx 热区，`:nth-child` 交替 ±1° 倾角，`prefers-reduced-motion` 下归零；队长以橙点 + 浅桃「★ 队长」标签标记，移除队长为队头右侧小号纯文字动作（88rpx 热区）；**仅当前轮到挑人的队伍**整块亮柠檬黄高亮。
- **黄高亮纪律**：首页统计格为中性纸白、球友榜星级胶囊用浅桃橙字；柠檬黄只出现在选中周期、当前步骤、当前挑人队、已投票标签与勾选框，避免语义稀释。
- **蛇形路径**：`session.js` 生成 `keys + reverse(keys)`，当前轮到队以亮柠檬黄高亮。
- **待选名单一步一按钮**：自选模式下无论有多少支队伍，每位待选球员只显示一个「加进队伍 ›」/「选择队伍 ›」，点击后弹出底部队伍选择面板（4 列网格，显示 `A 4/4 / B 4/4 / C 0/4` 与「已满」禁用态），把 N×M 按钮降为 M 个入口 + 一次聚焦决策；队长选人模式下仍保留其单按钮「选为队长 / 挑进 X 队」。
- **8 键记分面板**：点球员才弹出底部面板，8 个 ≥88rpx 按钮按 3+3+2 排列，带可见「加分 / 减分 / 犯规」分组标签；`+1/+2/+3` 浅桃底橙字、`−1/−2/−3` 浅灰底、`+犯规/−犯规` 浅红底红字；连续记分保持面板打开并显示该球员实时得分/犯规，底部「完成」显式关闭；保留一键撤销条与 220ms 数字微动效。
- **战绩海报**：白板纸面 + 半场线稿 + 双队大比分与倾斜橙线 + 柠檬黄胜方盖章 + 双列阵容。

## 导航与图标

2 项文字+图标 **自定义 tabBar**（`custom-tab-bar/`，「我的战绩」柱形图标 /「球友互评」星形图标），橘色地板 `#e66c1f` 底、白色图标与标签，选中态柠檬黄 `#ffe14d` 图标 + 白色加粗标签；纯几何 CSS 绘制、无描边，避免开发者工具 lite 窗口不绘制原生 tabBar 图标的问题。`app.json` 仍保留 81×81 原生图标作为回退（见 [assets-provenance.md](docs/design/assets-provenance.md)）。

**头部白色贴纸**：首页球员栏与球友榜标题包在白色 `u-card` 贴纸内，使文字对白底达 14.61:1（小号白字直接压在 `#e66c1f` 橘色地板上仅 3.22:1，不达 WCAG AA；大号分区标题则用白色粗体）；比赛页名单说明也用白色贴纸胶囊。球局页与比赛页顶部本就是白色贴纸卡。

**GOAT 拍篮球加载**：`components/goat-loading` 是全屏橘色地板 + 居中白色贴纸卡，卡内放原 `icon.png` 山羊与 112rpx 白色缝线篮球；山羊上下轻弹、篮球带挤压形变在球场白线上拍地并联动地面阴影，4 个页面初始化时居中显示，首屏数据到达或报错后隐藏；`prefers-reduced-motion` 下静止。

**比赛页轻量化**：比分 104→72rpx、步骤条 56→44rpx、撤销条改右侧紧凑胶囊、名单行 88→80rpx；底部操作栏由整屏橙色大按钮改为「战绩图 / 结束比赛」并排 72rpx；8 键面板按钮 88→76rpx、间距 12→16rpx、组间距 12→20rpx，保留「加分 / 减分 / 犯规」可见标签与连续记分。

## 交互与状态

- 触控底线 ≥88rpx、主按钮 ≥96rpx；星级为纯展示，评分唯一入口为 88rpx 的 `−0.5 / +0.5` 按钮（1–5 星、0.5 档），消除 58rpx 半星热区。
- 无障碍：可点 `<view>` 带 `aria-role`/`aria-label`/`aria-selected` 与 `hover-class`；离屏 canvas 标 `aria-hidden`；`prefers-reduced-motion` 关闭动效。
- 性能：`utils/realtime.js` 优先云数据库 `watch`，不可用时活跃 4s / 空闲 15s 退避轮询（用户动作刷新活跃窗口）；`setData` 差异比对跳过无变化轮询；云函数 `listPlayers` 批量查询、`getMatch` 仅读 `_id`；头像批量 `getTempFileURL` + 缓存。
- 错误恢复：`utils/api.js` 将 SDK/云函数错误映射为平实中文；详情页错误态保留「返回球友列表」与单行「重试」。

## T 方案拓展（参考，未落地）

| 拓展 | 变化 | 预览 |
|---|---|---|
| T1 · 柠檬 GOAT 标准版 | 当前落地配色的独立三屏稿 | [HTML](docs/design/demos/bright/t1-goat-lemon.html) · [PNG](docs/design/demos/bright/t1-goat-lemon.png) |
| T2 · 蓝白号码布贴纸 | 钴蓝 `#2563eb` 任主行动，柠檬黄仍为选中，橙仅给比分与 GOAT | [HTML](docs/design/demos/bright/t2-court-blue.html) · [PNG](docs/design/demos/bright/t2-court-blue.png) |
| T3 · 薄荷球衣贴纸 | 记分键改薄荷 `#e3f7ed` + 深绿字，犯规键改珊瑚 `#fff0ec` | [HTML](docs/design/demos/bright/t3-mint-sticker.html) · [PNG](docs/design/demos/bright/t3-mint-sticker.png) |

## 验证状态

静态校验全绿；已在微信开发者工具 iPhone 12 模拟器逐页复核全部 4 个页面与资料抽屉、8 键记分面板，截图见 [docs/design/screenshots/t1/](docs/design/screenshots/t1/)。控制台无业务报错。测试数据批次 `mvpis-qa-20261223` 仍在云端，上线清理命令见 [qa-report.md](docs/design/qa-report.md) 第 5 节。
