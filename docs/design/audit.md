# themvpis · 设计审计（当前实现）

> 范围：`miniprogram/` 全部 WXML / WXSS / JS、`miniprogram/utils/poster.js`、`miniprogram/app.json`。
> 平台：微信小程序（iOS / Android 微信内同一套 WXML/WXSS）。审计基于源码测量，未运行真机截图；不修改代码，仅记录问题。
> 颜色对比度按 WCAG 2.1 计算；rpx 按 750rpx = 375pt 折算（1rpx ≈ 0.5pt）。

## 平台符合性判词

**Fail（不是不合格的网页移植，而是「功能完整、视觉未设计」的 MVP）**：微信原生能力用得对（`open-type="share"`、`chooseAvatar`、`type="nickname"`、canvas 2d、`showShareImageMenu`），但缺少全局导航、无障碍语义、按压反馈、安全区适配与任何设计 token；自定义 `<view>` 承担了几乎所有按钮职责却没有按钮语义。

## 健康分

| # | 维度 | 分数 | 关键发现 |
|---|---|---|---|
| 1 | Accessibility（无障碍与可读性） | 1/4 | 22rpx≈11pt 正文、48–52rpx≈24–26pt 按钮、半星 16pt 热区、多处对比度 <4.5:1、无 aria 与按压态 |
| 2 | Performance（性能） | 2/4 | 比赛页 3s 轮询云函数、头像 N+1 解析与逐条 setData；依赖精简、key 基本正确 |
| 3 | Appearance & Theming（外观与主题） | 1/4 | 24 种硬编码色共 128 处、无 token、无深色模式，深导航栏与浅页面割裂 |
| 4 | Platform Conformance（微信平台规范） | 2/4 | 无 tabBar、无安全区、无 hover-class/aria；原生 open-type 与云开发集成正确 |
| 5 | Adaptivity（设备适配） | 2/4 | rpx + flex-wrap 应付宽度变化，但固定 30% 三列、固定底栏/FAB 无 safe-area |
| **Total** | | **8/20** | **Poor（需系统性重做视觉层）** |

评级带：18–20 Excellent / 14–17 Good / 10–13 Acceptable / 6–9 Poor / 0–5 Critical。

## 执行摘要

- **无 P0 阻断项**：约球—分队—记分—统计—互评的功能闭环完整。
- 共 **17 项**：P1 ×4，P2 ×8，P3 ×5。
- 最关键的 5 项：触控热区过小、正文字号过小、多处对比度不达标、无障碍与按压反馈缺失、无设计 token 与全局导航。
- 结论：这不是「修几个样式」的问题，而是需要先用 `$impeccable adapt` + `$impeccable typeset` + `$impeccable extract` 建立最低可读/可点/token 底座，再进入风格落地。

---

## 详细发现

### [P1] 触控热区普遍低于移动端底线
- **Location**：`miniprogram/pages/session/session.wxss:21`（`.mini` height 52rpx≈26pt）、`:36-38`（`.x` 纯内联文本无 padding）；`miniprogram/pages/match/match.wxss:26`（`.mini` 48rpx≈24pt）；`miniprogram/pages/evaluations/evaluations.wxml:36-37` + `evaluations.wxss:16-21`（`.star-slot` 64rpx，`.half` 32rpx≈16pt 宽）；`miniprogram/components/profile-drawer/index.wxss:23`（`.star-slot` 44rpx≈22pt）；`miniprogram/pages/index/index.wxss:12,15`（`.p`/`.picker` ≈17–20pt）。
- **Category**：Accessibility / Platform Conformance
- **Impact**：场边手汗、握球、单手操作时极易误触；0.5 星评分几乎不可控，页面不得不写「点星星左半边为 0.5 分」的使用说明（`evaluations.wxml:40`）。
- **Standard**：微信小程序触控区域建议 ≥ 44pt（≈88rpx）；WCAG 2.5.5 Target Size。
- **Recommendation**：所有可点元素设 `min-width: 88rpx; min-height: 88rpx`，`.mini` 升到 88rpx，半星槽拆成两个 88rpx 热区，`.x` 用带 padding 的容器包裹。
- **Suggested command**：`$impeccable adapt`

### [P1] 正文字号系统性过小
- **Location**：`index.wxss:6,12,19,23`；`session.wxss:10,11,20,21,29,30,31`；`match.wxss:4,13,21,24,26`；`evaluations.wxss:3,12,23,32`；`profile-drawer/index.wxss:12,19,21,27`——全部为 20–22rpx（10–11pt）。
- **Category**：Accessibility / Read
- **Impact**：户外强光与球场距离下难以扫读；队长轮次、犯规数、评分说明等任务关键信息被压成最小字号，且无行高控制。
- **Recommendation**：建立字号阶梯：正文 ≥28rpx、关键状态/数值 ≥32rpx、辅助说明 ≥24rpx；行高 ≥1.45，比分与统计数字使用等宽数字。
- **Suggested command**：`$impeccable typeset`

### [P1] 多处文本对比度低于 WCAG AA
- **Location 与实测**：
  - `#f59e0b` on `#fff` = **2.15:1**：`evaluations.wxss:18`、`profile-drawer/index.wxss:25`（星级前景，承载核心评分信息）
  - `#d97706` on `#fff` = **3.19:1**：`evaluations.wxss:14,31`、`profile-drawer/index.wxss:20`（我的分数 / 评分值）
  - `#94a3b8` on `#f8fafc` = **2.45:1**：`session.wxss:14`（移除队员的 `×`）
  - `#64748b` on `#f1f5f9` = **4.34:1**：`index.wxss:6`（首页昵称副标）
  - `#fff` on `#ea580c` = **3.56:1**：`match.wxss:12,22`（B 队比分标题与队标签）
- **Category**：Accessibility
- **Impact**：星级、自己给出的分数、移除控件与 B 队身份在强光下丢失。
- **Standard**：WCAG 1.4.3（正文 ≥4.5:1，大字 ≥3:1）。
- **Recommendation**：星与分值改深金 `#B45309`（对白 5.02:1）；`×` 改 `#64748b` 并扩大热区；B 队底改 `#C2410C`（白字 ≥4.8:1）；副标改 `#475569`。
- **Suggested command**：`$impeccable colorize`

### [P1] 无障碍语义与按压反馈缺失
- **Location**：`index.wxml:2,16-18,42,48,57-68`；`session.wxml:31,36-38,48-61,91-106`；`match.wxml:5-9,43-59`；`evaluations.wxml:6,20,33-50`；`profile-drawer/index.wxml:6,29`——所有可点 `<view>` 均无 `aria-label` / `aria-role` / `hover-class`；`match.wxml:67` 离屏 canvas 未设 `aria-hidden`。
- **Category**：Accessibility / Platform Conformance
- **Impact**：微信读屏无法播报「A 队 / 加进 A / 选为队长」等控件的角色与当前选中态；点击任何自定义 view 都没有即时按压反馈，用户不确定是否点中。
- **Recommendation**：给可点 view 补 `aria-role="button"`、`aria-label` 与 `aria-selected`（选项），全局定义 `.tap { opacity: .72; }` 并加 `hover-class="tap" hover-stay-time="80"`；海报 canvas 加 `aria-hidden="true"`。
- **Suggested command**：`$impeccable harden`

### [P2] 无设计 token 与主题体系
- **Location**：`app.wxss:1-5` 仅 2 个基础值；6 个页面/组件 wxss + `utils/poster.js` 共 128 处硬编码 hex，涉及 24 种颜色。
- **Category**：Theming / Implementation Integrity
- **Impact**：无法统一换肤或调整品牌色；海报与界面各写一套队色；深导航栏 `#0f172a` 与浅页面 `#f1f5f9` 割裂且无深色模式。
- **Recommendation**：在 `app.wxss` 定义语义 token（`--bg`、`--surface`、`--ink`、`--muted`、`--team-a/b/c/d`、`--gold`、`--danger`、`--radius-*`），`poster.js` 从同一份常量取值；按微信 `prefers-color-scheme` 提供深色变体。
- **Suggested command**：`$impeccable extract`

### [P2] 全局导航缺失，互评入口埋得太深
- **Location**：`app.json:2-7`（无 `tabBar`）；`index.wxml:72-74` → `components/profile-drawer/index.wxml:29` → `pages/evaluations/evaluations`。
- **Category**：Platform Conformance / Information Architecture
- **Impact**：星级评分与标签是产品定位的核心（themvpis），却要点「头像 → 抽屉 → 查看全部评价」三步才到达；4 个页面纯靠 `navigateTo` 串联，缺少统一返回策略。
- **Recommendation**：加入 4 项 tabBar（首页 / 球局 / 球友榜 / 我的），或至少在首页放一级「球友互评」入口。
- **Suggested command**：`$impeccable shape`

### [P2] 球局页信息层级失控
- **Location**：`session.wxml:3-15`（连续 4–5 条提示后才出现分享按钮）、`:45-63`（每位待选球员重复渲染多个同款 `.mini`）、`:65-88`（比赛列表、半区排名、冠军、底部 4 个 CTA 全量平铺）。
- **Category**：Implementation Integrity / Layout
- **Impact**：8 队球局需要极长滚动；主按钮与次按钮同款（`.mini` 全部白底描边），创建者难以快速定位「按人数建队 / 生成比赛」；角色提示对所有人都展示，噪声高。
- **Recommendation**：按「报名与分队 / 赛程与结果 / 组织操作」分段；提示只向对应角色显示；区分主操作（实心）与次操作（描边）。
- **Suggested command**：`$impeccable distill`

### [P2] 记分操作链路过长且缺即时反馈
- **Location**：`match.wxml:42-52`、`match.js:70-72`（先 4 选 1 动作，再 3 选 1 分值，再点球员，至少 3 次点击/1 分）；`match.wxss` 无点击动效。
- **Category**：Operate / Motion
- **Impact**：一场球几十次得分需要上百次精确点按，赛后改分还要重新切换「减分」模式；数字跳变无反馈，难以确认是否记上。
- **Recommendation**：默认「+1」直点球员即加分，+2/+3 作为快捷条并列；提供轻量撤销条；加分时行内数字做 ≤150ms 微动效，并尊重 `prefers-reduced-motion`。
- **Suggested command**：`$impeccable animate`

### [P2] 比赛页 3 秒轮询云函数
- **Location**：`match.js:18-23`（`setInterval(() => this.refresh(), 3000)`）、`:32-56`（每次刷新全量重算 rowsView 并 `setData`）。
- **Category**：Performance
- **Impact**：一场 2 小时球局约 2400 次云函数调用，耗电、耗流量并产生云开发费用；弱网下与记分写请求竞争。
- **Recommendation**：改用云数据库实时推送 `watch` 或仅写后刷新 + 下拉刷新；合并 `setData` 字段，避免整表重设。
- **Suggested command**：`$impeccable optimize`

### [P2] 头像解析 N+1 请求与逐条 setData
- **Location**：`evaluations.js:24-27`（循环 `resolveAvatar` + 逐个 `setData`）；`index.js:68`、`utils/api.js:16-21`（每次仅解析单个 fileID）。
- **Category**：Performance
- **Impact**：球员列表加载时头像陆续跳出，频繁 JS↔视图层通信；人数多时首屏闪烁明显。
- **Recommendation**：批量调用 `wx.cloud.getTempFileURL({ fileList: [...] })`，一次合并 `setData`；对已解析 fileID 做内存缓存。
- **Suggested command**：`$impeccable optimize`

### [P2] 固定底栏与悬浮按钮未避让安全区
- **Location**：`match.wxss:27`（`.bar` 固定底部，`padding: 16rpx 24rpx`）；`index.wxss:24`（`.fab` bottom 48rpx）；`profile-drawer/index.wxss:5`（`.panel` padding 48rpx 顶部）。
- **Category**：Adaptivity
- **Impact**：全面屏 iPhone 上「结束比赛 / 生成战绩图」主 CTA 与 Home Indicator 重叠，FAB 贴近手势区。
- **Recommendation**：`padding-bottom: calc(16rpx + env(safe-area-inset-bottom))`（附 `constant()` 兼容），FAB 同步上移安全区高度。
- **Suggested command**：`$impeccable adapt`

### [P2] 界面术语与领域词汇不一致
- **Location**：`GLOSSARY.md:55-56`（赛季 = 自然年，汇总按赛季切换）vs `index.wxml:16-18`（「全部 / 按年 / 按月」）；`session.wxml:11` 将蛇形顺序 `A→B→C→D→D→C→B→A` 直接写入提示；`evaluations.wxml:40` 用文字解释半星点法。
- **Category**：Implementation Integrity / UX Writing
- **Impact**：「按月」不是领域概念，赛季汇总被稀释成普通筛选器；规则靠长句解释而非状态可视化。
- **Recommendation**：把周期切换改为「全部赛季 / 本赛季（2026）」+ 可选月视图并注明非赛季口径；蛇形顺序改为板边路径指示，半星改为独立可点槽。
- **Suggested command**：`$impeccable clarify`

### [P3] 品牌名仍显示「篮球约球」
- **Location**：`miniprogram/app.json:9`、`pages/index/index.wxml:7`、`utils/poster.js:47,101`、`GLOSSARY.md:1`。
- **Impact**：与已确认的新品牌名 themvpis 不一致；`whoismvp` 仅存于云存储桶 ID，属历史基础设施标识，无需改。
- **Recommendation**：统一替换为 themvpis，并让 `icon.png` 的橙色 1 号球衣与金色星光在至少一个页面和海报中延续。
- **Suggested command**：`$impeccable polish`

### [P3] 队色跨页面不连续
- **Location**：`match.wxss:12,22`（`#2563eb` / `#ea580c`）、`utils/poster.js:77`（`#60a5fa` / `#fb923c`，顶部 `#f97316`）、`session.wxml:27-42`（队伍卡片无队色）。
- **Impact**：A/B/C/D 队在球局页无身份色，进入比赛与战绩图时颜色又变浅，无法形成一眼识别。
- **Recommendation**：定义 4 个语义队色 token，球局卡片、比赛标签、海报三处共用。
- **Suggested command**：`$impeccable colorize`

### [P3] 状态色语义混用
- **Location**：`match.wxml:79-80`（未结束与获胜共用琥珀色 `.win`）；`match.wxss:28-30`（默认深黑、结束红、分享蓝三种 CTA 色无层级规则）。
- **Impact**：无法凭颜色区分「进行中」与「冠军/胜方」；主次按钮权重混乱。
- **Recommendation**：用一套状态色（未开始=中性描边、进行中=队色、已结束=盖章金/灰）+ 单一主 CTA 色，危险操作才用红。
- **Suggested command**：`$impeccable normalize`

### [P3] 星级裁切实现脆弱
- **Location**：`evaluations.wxml:35`、`profile-drawer/index.wxml:22`：用 `width: 50%/100%` 裁切两个 `★`（56rpx 字号、64rpx 槽宽）。
- **Impact**：依赖字形宽度近似，更换字体或系统字体缩放时半星与整星会错位，评分读数失真。
- **Recommendation**：改为两枚独立星形图层或 SVG/iconfont 半星遮罩，热区与视觉星槽解耦。
- **Suggested command**：`$impeccable harden`

### [P3] 空状态与加载反馈单薄
- **Location**：`index.wxml:10,41`、`session.wxml:41`、`evaluations.wxml:47,56,65`（仅一行灰字）；`index.js:25-53` 登录与微信资料补全无加载/失败重试入口；`app.json` 未开 `enablePullDownRefresh`。
- **Impact**：首次使用或云函数失败时用户不知道是空数据还是没加载出来，缺少恢复路径。
- **Recommendation**：提供带下一步动作的引导空状态、骨架屏与下拉刷新，错误提示附「重试」。
- **Suggested command**：`$impeccable onboard`

---

## 系统性问题

1. **无 token 底座**：24 色 / 128 处硬编码，页面与海报各自维护一套配色。
2. **可读与可点底线集体失守**：22rpx 正文 + 48–52rpx 按钮是全项目默认约定，不是个别疏漏。
3. **用文字提示代替状态可视化**：蛇形顺序、轮次、退出留分、半星操作全靠句子说明。
4. **无全局信息架构**：4 页纯 navigateTo，核心互评功能藏在抽屉里。
5. **品牌资产未延展**：`icon.png` 的 GOAT 吉祥物、橙色 1 号球衣与金色星光没有进入任何页面或战绩海报。

## 正面发现（应当保留）

- **领域与后端权威**：`GLOSSARY.md` + 7 条 ADR 定义了清晰的实体与不变量；业务规则在云函数校验，支持多人同时记分的原子更新，退出只标不在场（ADR 0002）。
- **结束比赛有确认**：`match.js:78-84` 的 `wx.showModal` 明确告知「结束后名单定格并显示胜负，分数仍可改」，避免误结束。
- **战绩图海报已有视觉立场**：`utils/poster.js` 的深色渐变 + 橙顶条 + 双队大比分 + 双列阵容，与深导航栏呼应，可作为风格演进的锚点。
- **细节工程意识**：列表 `wx:key` 基本齐备；`evaluations.js:35` 异步头像有 `targetId` 守卫；`match.js:94-109` 分享图片有预览降级；`chooseAvatar`、`type="nickname"`、`showShareImageMenu` 均使用微信正确 API。

## 建议执行顺序

1. **[P1] `$impeccable adapt`**：热区 ≥88rpx、字号与安全区底线。
2. **[P1] `$impeccable harden`**：补 aria/hover-class、替换星级裁切、消除低对比度控件（配合 `$impeccable colorize`）。
3. **[P1] `$impeccable typeset`**：统一字号阶梯与等宽数字。
4. **[P2] `$impeccable extract`**：建立 `app.wxss` 语义 token 与海报共享色板。
5. **[P2] `$impeccable shape`**：tabBar 导航、球局页分段与记分快捷操作。
6. **[P2] `$impeccable optimize`**：去除 3s 轮询与头像 N+1。
7. **[P2] `$impeccable clarify`**：「赛季」术语对齐、提示转状态。
8. **[P3] `$impeccable polish`**：品牌名 themvpis、队色一致性、空状态收口。

你可以让我一次跑一个、一次全跑，或按任意顺序挑着跑。修完后重跑 `$impeccable audit` 看分数变化。
