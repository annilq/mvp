# themvpis · 修复记录

> 执行链：`adapt → harden + colorize → typeset → extract → shape → optimize → clarify → polish`
> 基线问题见 [audit.md](audit.md)（8/20，P1×4 / P2×8 / P3×5）。本次为**保留既有视觉世界的精修**，未替换为 A/B/C/D 任何新方向；风格选择仍待拍板。

## 已完成

### adapt · 触控、字号与安全区
- 全部可点元素统一 ≥88rpx（`--tap`），主按钮 ≥96rpx；半星评分扩大为 116×96rpx 槽，并新增 88rpx 高的 `−0.5 / +0.5` 微调条作为可访问的精确路径。
- 正文 28rpx、辅助 24rpx、标题 32/36rpx、比分与统计数字 40–72rpx 且全部 `tabular-nums`。
- 固定底栏、FAB、抽屉统一叠加 `env(safe-area-inset-bottom)` / `env(safe-area-inset-top)`；统计网格改 `grid-template-columns: repeat(3, minmax(0, 1fr))` 防溢出。

### harden · 无障碍与状态韧性
- 可点 `<view>` 补 `aria-role` / `aria-label` / `aria-selected` 与 `hover-class="u-tap-hover"`；离屏海报 canvas 加 `aria-hidden`。
- 移除队员改为整枚 chip 可点（`onMemberTap`），不再依赖内联小 `×`。
- 首页/球局/比赛/互评均补「重试」错误态；修复了球局不存在、比赛读取失败时错误提示被 `wx:if="{{session/match}}"` 一并隐藏的问题。
- 星级改为单枚 `★` 在 `star-ink` 容器内裁切，100% / 50% 精确对应整星与半星，不再依赖 `★★` 字形宽度。

### colorize · 语义色与对比度
- A/B 沿用蓝/橙并加深至 `#1d4ed8` / `#c2410c`（白字 6.70:1 / 5.18:1）；星级与评分改深金 `#b45309`（5.02:1），徽章文字 `#78350f` on `#fef3c7`（8.15:1）。
- 移除 `#f59e0b` 星级前景（2.15:1）、`#94a3b8` 移除图标（2.45:1）等全部低对比组合；所有新配色组合经计算均 ≥4.5:1。

### extract · token 与共享层
- `miniprogram/app.wxss` 建立 42 个语义 token（表面、文字、动作、队伍、状态、间距、圆角、触控、字号）与 `u-card / u-sec / u-hint / u-err / u-empty / u-btn* / u-chip / u-num / u-tap-hover / u-safe-bottom` 共享类。
- `miniprogram/utils/tokens.js` 为 canvas 海报提供同源色值；页面硬编码 hex 由 128 处降至约 12 处（集中在 token 定义）。

### typeset · 字号与数字
- 统一字号阶梯，统计/比分/评分数字等宽；去掉 20/22rpx 的最小字号，关键提示不再小于正文。

### shape · 导航与信息层级
- `app.json` 增加纯文字 tabBar（「我的战绩」/「球友互评」），互评从三步抽屉路径变为一跳可达；首页「查看全部评价」改 `wx.switchTab`。
- 首页周期切换对齐领域术语：「全部 / 赛季 / 按月」，赛季选择器显示 `YYYY 赛季`，并解释赛季为自然年、按月仅用于回看。
- 球局页按「队伍与队员 / 待选名单 / 比赛」分段，队首加 A/B/C/D 队色徽章，主操作实心、次操作描边，角色提示只向对应角色显示。

### optimize · 同步与渲染
- 比赛页取消 3 秒固定轮询：优先尝试云数据库 `watch` 实时推送；不可用时按活跃度退避（活跃 4s / 空闲 15s），比赛结束或离页即停，并支持下拉与手动刷新。
- `utils/api.js` 新增 `resolveAvatars` 批量解析 + 内存缓存，按每批 50 条调用 `getTempFileURL`，一次合并 `setData`，消除头像 N+1。
- 记分后提供一键「撤销上一步」（逆操作调用云函数）与 220ms 数字微动效，并尊重 `prefers-reduced-motion`。

### clarify · 文案与空态
- 空态提供下一步动作（首页「创建球局」、球局页「还没有生成比赛」、互评页引导创建球局）；错误态直接给出恢复按钮。
- 明确「结束比赛」后果、评分范围与 0.5 档说明、标签投票语义；统一 `aria-label` 与可见文案。

### polish · 品牌与一致性
- 对外品牌名统一为 themvpis（`app.json`、首页导航与副标、球局分享标题、海报页眉页脚、`GLOSSARY.md` 标题）；`whoismvp` 云存储桶 ID 作为历史基础设施标识保留。
- 队色、状态色在球局/比赛/海报三处共用同一语义体系；海报文字对比度同步提升。

## 验证

- `node --check` 全部 JS 文件通过；`app.json` JSON 合法；5 个 WXML 标签配对通过；42 个 CSS 自定义属性引用全部有定义；机械 detector 返回 `[]`。
- 新调色板全部前景/背景组合经 WCAG 计算 ≥4.5:1。

## 待人工验证 / 未决

- 本次环境未运行微信开发者工具模拟器或真机，需在 iOS / Android 微信中复核实际渲染、tabBar 纯文字表现、安全区与 `watch` 权限回退。
- 若客户端集合读权限拒绝 `watch`，退避轮询会生效；如需实时多人记分，建议为 `matches` 集合配置读权限以启用 `watch`。
- 半星评分两个半区各 58rpx 宽，未达 88rpx 的单一控件底线；已用 88rpx 的 `±0.5` 微调条补足可达路径，后续可考虑改为独立半星控件。
- 视觉世界仍为既有风格；A/B/C/D 方向未选定，未写 DESIGN.md。
