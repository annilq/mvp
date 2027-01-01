# DESIGN · themvpis（T1 · 柠檬 GOAT 标准版 / 橘色球场地板）

> 产品事实见 [PRODUCT.md](PRODUCT.md)，方向契约见 `.impeccable/surfaces/miniprogram-pages-index-index-wxml.md`，终审报告见 [docs/design/final-review.md](docs/design/final-review.md)，上线清理见 [docs/design/qa-report.md](docs/design/qa-report.md)。
> 平台：微信小程序（WXML/WXSS + 云开发）。本文件以**当前源码**为唯一事实来源，记录 2026-12-30 全量审核修复后的真实系统。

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
| 状态贴纸 | `--pinned` / `--pending` / `--applied` | `#fff0d9` / `#eaf3ff` / `#e6f6ee` | 配 `--pinned-ink` `#8a4b08`、`--pending-ink` `#1d4ed8`、`--applied-ink` `#146c43`；与柠檬黄分离，避免强光下把状态误当行动 |
| **选中态** | `--selected` + `--selected-ink` | `#ffe14d` + `#1a232c` | **12.21:1**；严格保留给「当前选中 / 轮到挑人 / 已投票 / 勾选框」；胜方盖章为例外并已写入本表下注 |
| **主行动** | `--marker-strong` + `--on-marker-strong` | `#c2410c` + `#ffffff` | **5.18:1**；`.u-btn-primary` 白字主按钮；`--marker` + `--on-marker`（`#ff7a29` + `#1a232c`，6.11:1）保留给 1 号徽章与状态贴纸；**FAB 例外用深墨底白字**避免融进橘地板 |
| **轻动作** | `--marker-action` + `--marker-ink` | `#fff4ec` + `#c2410c` | 4.78:1；记分面板 `+1/+2/+3` 与橙字 |
| 队伍 A/B/C/D | `--team-a/b/c/d` | `#ff7a29` / `#1d4ed8` / `#146c43` / `#6d28d9` | 首字母磁贴、比分、队标（对各自浅底 ≥5.77:1） |
| 红笔 | `--red-pen` | `#c42419` | 退出划线、犯规与错误态 |

配色纪律：橘地板上的分区标题 `.u-sec` 为**白色贴纸胶囊 + `--ink`**（15.17:1），白字直压橘地板仅 3.22:1 不达 AA；小号说明同样进白贴纸。深墨底栏与顶部导航同色；`utils/tokens.js` 的 `courtFloor: '#e66c1f'`、`board: '#fff6ee'` 与海报同源，海报白线设 `globalAlpha=.35`、纸面无描边。`--selected` 柠檬黄严格保留给「当前选中 / 轮到挑人 / 已投票 / 勾选框」；置顶、待审核、已申请/我的时段一律用上面的状态贴纸 token，胜方/冠军盖章（`session.wxss`/`match.wxss`/`poster.js`）是唯一例外。

## 字体与数字

系统无衬线（`PingFang SC` / `-apple-system`），字重 600–900。主阶梯 `24 / 28 / 32 / 36rpx`，统计数字 44rpx、比赛页比分 72rpx（海报印刷体 104px 为例外），全部等宽 `tabular-nums`。标题配 8rpx 球衣橙下划线；小标签允许 20–26rpx 作为紧凑例外。

## 组件与几何

- `components/court-lines`：纯 WXSS 半场线稿，`z-index: 0` 固定底层；`app.wxss` 的 `.page > view:not(.fab):not(.modal-root):not(.bar):not(.sheet-root)` 规则把所有内容置于 `z-index: 1`。
- `components/profile-drawer`：`styleIsolation: apply-shared` 穿透全局类，含 `.avatar-btn::after` 重置与 reduced-motion。
- `u-jersey`：橙色圆形 1 号 GOAT 徽章，首页「我的战绩」、球友榜「★」与资料抽屉共用。
- 共享类：`u-card`、`u-marker-title`、`u-sec`（白贴纸胶囊）、`u-note`、`u-btn*`、`u-num`、`u-tap-hover`、`u-safe-bottom`。圆角 8/16rpx，无描边 + 柔和落影。
- `.page` 基线（`app.wxss`）：全站统一 `padding: var(--s4)` 与 `padding-bottom: calc(140rpx + env(safe-area-inset-bottom))`，任何新页面不得让白贴纸卡贴满屏幕边缘；需要更高底部留白的页面（index/match）只覆写 `padding-bottom`。
- **头像磁贴**：圆形头像或首字母占位 + 24rpx 紧凑名字，≥88rpx 热区，±1° 微倾；队长以橙点 + 浅桃「★ 队长」标记，移除队长为队头右侧小号纯文字动作（88rpx 热区）；仅当前轮到挑人的队伍整块亮柠檬黄。
- **蛇形路径**：`session.js` 按未满员队伍生成 `activeKeys + reverse(activeKeys)`，只高亮当前轮到的一个节点，与云函数 `currentPicker` 一致。
- **待选名单一步一按钮**：每人一个「加进队伍 ›」/「选择队伍 ›」，点击弹出 4 列队伍选择面板（`4/4 已满` 禁用态）；自选模式未报名者点「参加并选择队伍」直接用同一面板完成报名 + 选队。
- **8 键记分面板**：点球员才弹出，8 个 88rpx 按钮按 3+3+2 排列，带可见「加分 / 减分 / 犯规」分组标签；`+1/+2/+3` 浅桃底橙字、`−1/−2/−3` 浅灰底、`+犯规/−犯规` 浅红底红字；连续记分保持面板打开并显示该球员实时得分/犯规，面板内置「撤销上一笔」，底部「完成」显式关闭。减分按命中数组合原子扣减，分项不足时提示「没有可扣减的对应得分，请按实际命中的分值撤销」并回滚乐观更新（ADR 0010）。
- **战绩海报**：橘色地板 + .35 白线 + 白色纸面 + 双队大比分与倾斜橙线 + 胜方盖章（未结束时显示「比赛进行中」）+ 双列阵容。

## 页面与组件清单

**20 个页面**（`app.json` 为唯一清单）：
- 核心约球与战绩（7）：`index`、`session`、`match`、`evaluations`、`session-list`、`feedback`、`feedback-list`。
- 场馆与预约（9）：`venue-explore`（附近的场馆地图 + 全部场馆，名称搜索，右下角提交 FAB）、`venue-detail`、`venue-submit`、`venue-apply`、`reservation-apply`、`reservation-list`、`operator/venue-manage`、`announcement-list`、`announcement-detail`。
- 管理后台（3）：`admin/home`（场馆审核 / 系统公告 / 运营者 / 预约反馈 4 分区）、`admin/venue-edit`、`admin/announcement-edit`。
- 隐私协议（1）：`privacy`（完整协议正文，允许未确认用户从弹窗进入阅读）。

4 个组件：`privacy-gate`（首次启动隐私确认弹窗）、`court-lines`（纯 WXSS 球场线稿）、`goat-loading`（篮球弹跳加载）、`profile-drawer`（昵称与头像编辑、反馈与隐私协议入口）；另有 `custom-tab-bar`。

## 导航与图标

3 项文字+图标 **自定义 tabBar**（`custom-tab-bar/`，「我的战绩」/「排行」/「球场」），深墨 dock `#1b2733` 与顶部导航呼应，白图标白标签、选中柠檬黄图标，纯几何 CSS 绘制；`height: 100%` 填满微信原生栏位，`padding-top: 16rpx` + `env(safe-area-inset-bottom)` 垂直居中；`app.json` 回退栏位同步深墨。首页深墨 FAB 位于 `144rpx + safe-area`，与 dock 和列表末行均留呼吸空间；球场页提交新场馆沿用同一 FAB 样式，位于右下角。首页公告喇叭使用程序化绘制的 `assets/icon-notice.png`；81×81 原生图标见 [assets-provenance.md](docs/design/assets-provenance.md)。

**篮球弹跳加载**：`components/goat-loading` 默认 `center` 模式，`position: fixed` 脱离文档流，球与地面线精确落在视口 50% 的中场线与中圈内（地面积线在场景 168rpx 处，场景 `top: calc(50% - 168rpx)`），不挤压首页个人信息、排行与球场等任何页面结构；橘色地板上白色贴纸球配橙色缝线，保证与地板分离，加载含义由 `aria-label` 提供，无白色卡片与文字。`inline` 模式保留给管理后台分区内的局部加载；`overlay` 模式覆盖最近的定位父容器（列表数据区），保留旧数据与交互入口。只保留一颗 72rpx 篮球在地面线上做重力弹跳（加速下落、触地压扁贴地、减速回弹），地面影子同步缩放深浅，共用 1s 周期；reduced-motion 下静止定格在触地瞬间。品牌 GOAT 形象由 `icon.png` 与 `u-jersey` 承载，不进入加载态。

## 交互契约

- 首次启动隐私确认：所有入口页挂载 `privacy-gate`，未同意时用全屏遮罩展示「隐私保护提示」。左对齐的勾选框未选中前确认按钮禁用，标题右侧「查看协议」进入完整协议页，底部「不同意并退出」与「同意并继续」等宽同排；确认后把协议版本与时间写入本地并隐藏弹窗，拒绝则调用 `wx.exitMiniProgram`，失败时提示从右上角手动关闭。同一会话内跨 tab 通过页面 `show` 生命周期重新读取本地确认状态。`app.js` 给 `wx.cloud.callFunction` 装上等待队列，登录与业务云函数在本地保存同意记录前不发出。
- 触控底线 **≥88rpx**（主按钮 ≥96rpx），全部交互控件满足，含错误条 `.u-err .retry`（`min-height`/`min-width: var(--tap)`）；星级展示、评分唯一入口 88rpx 的 `±0.5` 按钮。
- 结束比赛**严格冻结**：后端拒绝已结束比赛的 `matchJoin`/`matchToggle`/`matchAdjust`/`startMatch`/`endMatch`（`MATCH_ENDED`），确认文案为「结束后名单与分数定格，胜负不可修改」。
- 实时同步：`utils/realtime.js` 在 database_v2 禁用 watch，采用活跃 4s / 空闲 15s 退避轮询（ADR 0008），`setData` 差异比对跳过无变化轮询；`start` 支持 `{ immediate: false }` 避免与 `onLoad` 重复首屏请求；`getMatch` 轮询只返回本场参与球员，候选名单仅在进入名单态/刷新/手动下拉时通过 `includeCandidates` 拉取；头像批量 `getTempFileURL` + 缓存。
- 错误恢复：`utils/api.js` 将 SDK/云函数错误映射为平实中文（含记分分项不足、并发冲突、犯规不足、运营权限等）；详情页错误态保留「返回球友列表」与单行「重试」；所有弹层与抽屉支持 reduced-motion。
- 意见反馈：资料抽屉进入 `feedback`，图片上传至 `avatars/feedback/`，提交失败清理已上传附件；运营人员白名单可从抽屉进入 `feedback-list` 查看最近 100 条并预览图片。
- 数据上限：球局、比赛、评分、标签与反馈的云查询单次上限 1000 条（反馈 100 条），列表与排行页在触顶时显示截断提示。

## T 方案拓展（参考，未落地）

| 拓展 | 变化 | 预览 |
|---|---|---|
| T1 · 柠檬 GOAT 标准版 | 当前落地配色的独立三屏稿 | [HTML](docs/design/demos/bright/t1-goat-lemon.html) · [PNG](docs/design/demos/bright/t1-goat-lemon.png) |
| T2 · 蓝白号码布贴纸 | 钴蓝 `#2563eb` 任主行动，柠檬黄仍为选中，橙仅给比分与 GOAT | [HTML](docs/design/demos/bright/t2-court-blue.html) · [PNG](docs/design/demos/bright/t2-court-blue.png) |
| T3 · 薄荷球衣贴纸 | 记分键改薄荷 `#e3f7ed` + 深绿字，犯规键改珊瑚 `#fff0ec` | [HTML](docs/design/demos/bright/t3-mint-sticker.html) · [PNG](docs/design/demos/bright/t3-mint-sticker.png) |

## 验证状态

静态校验全绿；四线并行终审见 [docs/design/final-review.md](docs/design/final-review.md)，2026-12-30 全量审核快照见 `.impeccable/critique/`，P0/P1 已按用户决策修复。记分分项账本改动经内存模拟云库测试覆盖加减分、分项不足、退出冻结与结束冻结（ADR 0010）；改动 `api` 后需重新部署。上线前执行 [qa-report.md](docs/design/qa-report.md) 第 5 节的 `qaTag: mvpis-qa-20261223` 清理命令并删除 `qa-seed` 函数。
