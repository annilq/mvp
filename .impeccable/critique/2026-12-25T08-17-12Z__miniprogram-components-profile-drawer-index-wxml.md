---
target: profile UI 布局排版
total_score: 18
max_score: 36
na_heuristics: 10
p0_count: 1
p1_count: 1
target_identity: "file:/Users/yunqi/Documents/develop/mvp/miniprogram/components/profile-drawer/index.wxml"
target_fingerprint: "sha256:10876049da06dccbfc97ba80447d3c20b95717e3c0866f78528b7b1dd4700b56"
target_path: /Users/yunqi/Documents/develop/mvp/miniprogram/components/profile-drawer/index.wxml
timestamp: 2026-12-25T08-17-12Z
slug: miniprogram-components-profile-drawer-index-wxml
closed: true
---
# Impeccable critique · miniprogram/components/profile-drawer/index.wxml

Method: dual-agent (A: critique-a · B: critique-b)

## Design Health Score

| # | Heuristic | Score | Key Issue |
|---|---|---|---|
| 1 | Visibility of System Status | 2 | 头像即时保存、昵称需点「保存」，两种模型没有提示；无未保存状态 |
| 2 | Match System / Real World | 3 | 球友、星级、1 号球衣贴合篮球语境；标题位「1」容易误读为球衣号码数据 |
| 3 | User Control and Freedom | 2 | 无放弃昵称编辑的入口；头像替换无确认；保存按钮始终可点 |
| 4 | Consistency and Standards | 2 | 面板内四条对齐轴；两种保存模型；.drawer-footer 重复定义 |
| 5 | Error Prevention | 2 | 空昵称有拦截；无未保存离开提醒；无评分时仍显示「查看全部评价」 |
| 6 | Recognition Rather Than Recall | 2 | 「意见反馈」与「查看意见反馈」命名相近；空评分「—」无 1–5 量尺说明 |
| 7 | Flexibility and Efficiency | 2 | 无从抽屉直达个人战绩的入口；空态仍多一次点击 |
| 8 | Aesthetic and Minimalist Design | 1 | 约 39% 垂直死白；四个视觉重心；字重普遍 700–800；空卡片占满整块 |
| 9 | Error Recovery | 2 | 有中文 toast；无行内字段错误与头像上传重试 |
| 10 | Help and Documentation | n/a | 单用途设置抽屉，无帮助面与文档承诺 |
| **Total** | | **18/36** | **Acceptable（下沿，50%）** |

## Design Specificity Verdict

**LLM assessment**: 材质属于 themvpis，版式属于通用模板。奶油色 `--board`、白纸贴纸卡、无描边、橙色 1 号徽章、≥88rpx 热区与 reduced-motion 都忠实继承 DESIGN.md。但空间语法是标准微信小程序「账号设置抽屉」：居中头像、带标签输入框、居中橙色按钮、白色信息卡、右下角文字链接。没有篮球战术板式的组织逻辑，没利用 39% 空白承载战绩、标签或球场线稿。用户说的「布局排版仍然不理想」正指这一点。

**Deterministic scan**: `impeccable detect --json` 对 `index.wxml`、`profile-drawer` 目录及 `app.wxss` 均返回 `[]`（0 条）。引擎对非 HTML 文件只做正则匹配，WXML/WXSS 无命中反映检测器覆盖限制，不等于无设计问题。

**Visual overlays**: 目标为微信小程序 WXML/WXSS，没有 localhost 浏览器 DOM 可注入，浏览器叠加不可用。改用本会话微信开发者工具模拟器截图 `/tmp/drawer-restored.jpg` 与 `/tmp/drawer-restored-admin.jpg` 作为视觉证据。

## Overall Impression

材料对了，骨架没被设计过。头像偏离网格约 50px，正文左对齐，按钮居中，页脚右对齐，视线在抽屉里来回折返。中间约 175px 死白把「个人资料」和「意见反馈」割成两截。最大的机会不是继续微调间距，而是定一条单一左对齐脊柱，把身份、编辑与声誉压成三个有节奏的区块。

## What's Working

1. 材质忠实：奶油底、白纸卡、柔和落影、无描边、1 号徽章、≥88rpx 热区，与 DESIGN.md 一致。
2. 微信原生细节到位：`open-type="chooseAvatar"`、`type="nickname"`、`wx:if="{{show}}"` 防止原生 input placeholder 透出。
3. 信息分组清楚：身份 → 声誉 → 页脚动作，没有装饰性噪声。

## Priority Issues

### P0 — 四条对齐轴，头像与按钮居中来自 button 默认样式
`index.wxml:5,8-11,18,39-42`；`index.wxss:15-19,24-28,46-51`
- Why it matters: `.avatar-btn` 和 `.cta` 没有显式 `display`/`width`。实测头像圆心 x≈96，抽屉中心 x≈146.5，CTA 中心 x≈146.5，头像左缘 x≈62 又比内容左网格 x≈16 右移 46px，既不对齐左边缘也不居中。按钮默认盒模型还生成整行不可见热区。
- Fix: 定一条 `var(--s4)` 左脊柱，与首页 `.head` 一致。头像与昵称合并为横向身份头部；表单收进白卡，`.avatar-btn { display:flex; width:144rpx; height:144rpx; }` 显式消除整行热区。
- Suggested command: `$impeccable layout`

### P1 — 约 39% 垂直死白，分组间距无层级
`index.wxss:29,44-48`
- Why it matters: 星卡底部 y≈507，页脚文字 y≈682，中间约 175px 空白由 `margin-top:auto` 造成。头像、昵称、保存、星卡全用 32/48rpx，组内与组间无差别，保存按钮显得同时属于表单和评分卡。
- Fix: 改成三段节奏：身份头部、白卡编辑区（label→input 12rpx，input→保存 16rpx）、声誉卡（`.viewall` 加 24rpx 顶分隔并紧贴底部）。页脚改为左对齐列表卡，或在中段放入 3 格赛季统计（比赛数 / 胜率 / 球友评分）让空白有内容支撑。
- Suggested command: `$impeccable distill`

### P2 — 字阶扁平，强调色无角色分工
`index.wxss:18,25,31-45`
- Why it matters: 36/28/24rpx 三档里几乎全是 700–800 字重。`查看全部评价 ›`（28/800 橙）比 `星级评价`（28/800 墨）更响；空态 `—` 用 36rpx 橙色成为全屏视觉峰值。`.avatar.placeholder` 的「点击授权头像」6×24rpx = 144rpx 正好等于圆直径，零内边距会换行或裁切。
- Fix: 身份名 36/800，区块标题 32/800 墨，正文与输入 28/500–600，辅助 24/500 `--ink-2`，动作链接 28/700。`--marker-ink` 只给可点动作，`--gold` 只给实心星；空态分数降到 32rpx 墨色；占位文案改「换头像」。
- Suggested command: `$impeccable typeset`

### P3 — 动作语义含混与空态引导错误
`index.wxml:5,18-22,31,35-42`；`index.js:22-56`
- Why it matters: 「保存」听起来保存整个资料，实际只存 `nickName`（`index.js:49`），头像在 `onChooseAvatar` 里即时落库（`index.js:32`），且保存按钮始终可点。`ratingCount = 0` 时仍显示「查看全部评价 ›」指向空页面。运营态「查看意见反馈」与「意见反馈」两行同名、0 间距，仅靠颜色区分；实测两行中心距 41px 与 42px 热区接近重叠。
- Fix: 按钮改「保存昵称」，且在 `editingName === nickName` 时禁用。空评分隐藏「查看全部评价」，改为「打完球后，球友可以给你评分」。运营入口改「查看球友反馈」，两条放进同一卡片，行间给 `--s2` 分隔。
- Suggested command: `$impeccable clarify`

### P3 — 死 CSS 与抽屉/底栏接缝
`index.wxss:46-48` 的 `.drawer-footer` 定义重复，第一条被第二条完全覆盖。`.name-input` 缺 `maxlength` 与 `placeholder-class="u-placeholder"`。微信原生 tabBar 在抽屉打开时仍高亮未压暗，抽屉像被 dock 压住而非拥有视口。
- Suggested command: `$impeccable polish`

## Persona Red Flags

**Jordan (first-timer)**: 看到「点击授权头像」、昵称 + 保存、「星级评价 —」与「查看全部评价 ›」，无法判断头像是否已存、保存是否包含头像、为什么空评分卡还给查看全部链接。运营态两个「意见反馈」容易点错。

**Casey (distracted mobile user)**: 居中头像、全宽输入、居中保存、右对齐页脚让拇指路径不可预测。右下角页脚紧邻未被遮暗的深色 `+` FAB（x≈300–350），有误触风险；保存始终可点，容易误提交。

**Sam (accessibility)**: 三条对齐轴打断线性扫描；24rpx/600 的 `--ink-2` 页脚虽通过 AA，缺少独立按压反馈；空态 `—` 无 aria-label；空头像占位文字宽度等于圆直径，易裁切。

## Minor Observations

- `.star-slot` 72rpx × 5 + 8rpx 间距 ≈ 392rpx，在 261rpx 内容宽的卡片里有评分时会溢出或压缩，当前无评分截图未暴露。
- `.panel` 右缘直角、无抓手，与 DESIGN.md 的低圆角一致，但配合高亮底栏更像裁切口而非抽屉。
- 标题位硬编码「1」与首页球衣徽章重复，容易被当成用户的球衣号码。

## Questions to Consider

- 如果 82% 宽、全高的抽屉有 39% 是空的，它该继续做抽屉，还是改成有空间放战绩、标签与反馈的个人页？
- 「保存」是否就该叫「保存昵称」？头像即时落库是不是有意为之？
- 空白该由真实内容（赛季三格统计、球友标签）填满，还是让抽屉收缩到内容高度？
- 运营态两条反馈入口是否需要拆成「给球友提意见」与「查看球友反馈」两个明确动作？
