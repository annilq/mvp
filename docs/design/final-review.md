# themvpis · 四线并行终审报告（2026-12-23）

Method: 4-track parallel (视觉 agent-11 · 交互 agent-12 · 无障碍 agent-13 · 技术 agent-14)

## 评分（各 0–4）

| 审查线 | 分数 | 判词 |
|---|---|---|
| 视觉一致性与设计系统 | 2/4 | 色板正确、系统纪律未锁死；DESIGN.md 自相矛盾，海报/加载材质脱节 |
| 交互与认知负荷 | 2/4 | 场边记分核心扎实，但自选模式报名入口缺失、撤销被面板遮挡、结束后胜负不重算 |
| 无障碍与微信平台规范 | 3/4 | ARIA 与安全区覆盖优秀；橘底白标题 3.22:1、记分链路热区跌破 88rpx |
| 性能、技术实现与业务闭环 | 2/4 | 领域规则集中、渲染精简；结束比赛可变更、测试数据清理无守卫、实时方案与 ADR 冲突 |
| **合计** | **9/16（56%）** | **Acceptable — 上线前仍有 3 个 P0 与若干 P1 需处理** |

> 本表为 2026-12-23 基线评分；P0/P1 修复与验证进展见 [qa-report.md](qa-report.md) 第 3、5 节与 [DESIGN.md](../../DESIGN.md)「验证状态」。

## P0（上线阻断）

1. **自选模式未报名球员无法加入球局**：`session.js:133` `notSignedView` 仅队长模式；分享链接进入的自选模式球员没有任何参加入口。
2. **结束比赛后仍可被改分但胜方不重算**：`cloudfunctions/api/index.js:645-699` 五个动作无 `m.ended` 守卫；`match.js:139` 文案「分数仍可改」与 UI 隐藏记分、后端允许改分三方矛盾；可产生「A 队胜 · 12:20」与错误的赛季统计/海报。
3. **测试数据清理无守卫且不可从仓库复现**：`scripts/test-data.mjs:59-63` `reset` 用空查询删除所有 sessions/matches；`qa-seed` 仅在 `/tmp/mvp-qa-seed`，`qaTag: mvpis-qa-20261223` 清理谓词未入库。
   - **已修复**：`qa-seed` 完整源码与 `cleanup` 谓词已入库（`scripts/qa-seed/index.js`），`test-data.mjs reset` 强制 `--qa-only` 并只删带 `qaTag` 的记录；规范见 [cloud-ops.md](../agents/cloud-ops.md)「Test data tagging」与 [qa-report.md](qa-report.md) 第 5 节。

## P1（按影响排序）

- 撤销胶囊被 8 键记分面板遮住（`match.wxml:54` z-index 1 vs `sheet-root` 90），连续记分时不是「一键撤销」。
- 登录失败时 GOAT loading 永不消失（`session.js:19` `ensureMe` 无 catch）。
- 橘色地板上白色 32rpx 分区标题 3.22:1，32rpx=12pt bold 不构成 WCAG 大字，违反 AA 正文 4.5:1（`app.wxss:102`）。
- 记分链路 76/72/64/80rpx 热区跌破项目 88rpx 契约（WCAG 2.2 24px 仍达标）。
- DESIGN.md 5 组核心参数自相矛盾（线稿 .35/.55、tabBar 橘/深墨、FAB 橙/墨、比分 104/72、触控 88–96/72–76）；surface brief 与 t1 截图滞后于源码。
- 战绩海报与屏幕材质脱节：`tokens.js` `board` 与 `app.wxss --board` 同名反义；白线 100% vs .35；strokeRect 描边；`null 队胜` 风险。
- 比赛页名单阶段 `.row`/`.nm` 未定义，排版失效。
- `realtime.js` watch-first 与 ADR 0008 / cloud-ops.md 冲突且可能 fail-open（watch 静默不触发轮询）。
- 赛季选择器丢失往年、临时加入候选显示 `球员xxxx`、多处 `.get()` 默认 100 条截断、`matchJoin` 未校验 playerId。

## P2/P3 摘要

蛇形路径双 D 高亮与实际轮次脱节；禁用态 `opacity:.45` 对比 1.86–2.20:1 且记分键缺 `aria-disabled`；reduced-motion 漏抽屉与弹层；`wx.getUserInfo` 静默写匿名「微信用户」；GLOSSARY 术语漂移（打分/小组赛/场次/加载球局）；柠檬黄语义外溢到胜方/冠军；FAB 压列表末行；20–26rpx 与 6rpx 圆角漂移；app.json 回退栏位仍为旧 B 色板。

## 优势

语义 token 分层与强光对比度（12.21 / 6.11 / 4.78:1）；橘地板 + 白线 z-index 0 + 白贴纸 + 深墨 dock 的材质统一；122 处 aria/hover-class、全量安全区与原生 open-type；点人→8 键面板连续记分、退出留分、一行一入口+队伍选择面板；`setData` 差异比对、头像批量解析、云函数规则集中。

## 待用户拍板

1. 自选模式未报名者点「参加球局」：直接弹队伍选择面板（一次完成报名+选队），还是先进入创建者待选名单？
2. 结束比赛后：严格冻结名单与分数（改文案），还是提供显式「修正比分/重开比赛」流程并重算胜方？
3. 8 键记分面板：恢复 88rpx 热区（面板增高约 100–120rpx），还是维持 76rpx 紧凑模式并把例外写进 DESIGN.md？
