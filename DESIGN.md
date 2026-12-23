# DESIGN · themvpis（T · 球衣号码贴纸 / 配色优化版）

> 产品事实见 [PRODUCT.md](PRODUCT.md)，方向契约见 `.impeccable/surfaces/miniprogram-pages-index-index-wxml.md`，审计基线见 [docs/design/audit.md](docs/design/audit.md)，流程验证见 [docs/design/qa-report.md](docs/design/qa-report.md)。
> 平台：微信小程序（WXML/WXSS + 云开发）。用户 2026-12-23 选定 T 方案并要求优化配色；本文件记录落地后的真实系统。

## 世界与材料

继承 `icon.png` 的 GOAT 吉祥物与橙色 1 号球衣，把界面做成一面明亮的球衣贴纸墙：纯白贴纸卡靠明度与柔和落影分层，圆形头像磁贴带 ≤1° 轻微倾角，橙色 1 号球衣徽章是首页识别符号。拒绝描边、深色 LED 与玻璃拟态。

## 色彩 token（`miniprogram/app.wxss`）

| 角色 | Token | 值 | 用途与对比度 |
|---|---|---|---|
| 贴纸墙 / 白板 / 纸面 | `--outer` / `--board` / `--paper` | `#eef1f5` / `#f8f9fb` / `#ffffff` | 明亮背景与贴纸 |
| 冷色锚点 | `--accent-cool` | `#eaf3ff` | 批注、撤销条，中和暖色 |
| 球场线 | `--court` | `#c7d1dc` | 仅 `z-index: 0` 底层背景 |
| 主墨 / 次要墨 | `--ink` / `--ink-2` | `#1b2733` / `#5b6b76` | 14.40:1 / 5.23:1 on `--board` |
| **选中态** | `--selected` + `--selected-ink` | `#ffe14d` + `#1a232c` | **12.21:1**；周期、步骤、已投票、蛇形当前队、勾选框 |
| **主行动** | `--marker` + `--on-marker` | `#ff7a29` + `#1a232c` | **6.11:1**；创建球局、结束比赛、FAB、1 号徽章 |
| **轻动作** | `--marker-action` + `--marker-ink` | `#fff4ec` + `#c2410c` | 4.78:1；记分面板 `+1/+2/+3` 与橙色文字 |
| 队伍 A/B/C/D | `--team-a/b/c/d` | `#ff7a29` / `#2f6fed` / `#198754` / `#7d4de8` | 首字母磁贴、比分、队标 |
| 红笔 | `--red-pen` | `#c42419` | 退出划线、犯规与错误态 |

配色优化要点：以 `#eaf3ff` 冷色锚点平衡柠檬黄与球衣橙；把「选中 / 主行动 / 轻动作」拆成三个独立色阶，互不混淆；所有前景/背景对比度 ≥4.5:1。海报在 `miniprogram/utils/tokens.js` 复用同一套语义值。

## 字体与数字

系统无衬线（`PingFang SC` / `-apple-system`），字重 600–900。字号阶梯 `24 / 28 / 32 / 36rpx`，统计数字 44rpx、比分 104rpx，全部等宽 `tabular-nums`。标题配 8rpx 球衣橙下划线。

## 组件与几何

- `components/court-lines`：纯 WXSS 半场线稿，`z-index: 0` 固定底层；`app.wxss` 的 `.page > view:not(.fab):not(.modal-root):not(.bar):not(.sheet-root)` 规则把所有内容置于 `z-index: 1`，线条只在背景留白可见。
- `components/profile-drawer`：白板侧页，浅底星级框与橙色动作按钮。
- `u-jersey`：橙色圆形 1 号 GOAT 徽章，首页「我的战绩」识别符号。
- 共享类：`u-card`（无描边 + `0 6rpx 18rpx rgba(27,39,51,.07)` 贴纸落影）、`u-marker-title`、`u-note`、`u-btn*`、`u-chip`、`u-num`、`u-tap-hover`（微抬升 2rpx）、`u-safe-bottom`。
- **头像磁贴**：圆形头像或首字母占位，无名字、无描边，`:nth-child` 交替 ±1° 倾角，`prefers-reduced-motion` 下归零；队长以橙点标记，移除队长为队头右侧小号纯文字动作（保留 88rpx 热区）。
- **蛇形路径**：`session.js` 生成 `keys + reverse(keys)`，当前轮到队以亮柠檬黄高亮。
- **8 键记分面板**：点球员才弹出底部面板，8 个 ≥88rpx 按钮按 3+3+2 排列；`+1/+2/+3` 浅桃底橙字、`−1/−2/−3` 浅灰底、`+犯规/−犯规` 浅橙底，与白色面板形成明度边界；保留一键撤销条与 220ms 数字微动效。
- **战绩海报**：白板纸面 + 半场线稿 + 双队大比分与倾斜橙线 + 柠檬黄胜方盖章 + 双列阵容。

## 导航与图标

2 项文字+图标 tabBar（「我的战绩」/「球友互评」），81×81 透明 PNG，默认 `#5d6b64`、选中 `#17212b` + 橙色点缀，均 ≤4KB，程序化原创绘制（见 [assets-provenance.md](docs/design/assets-provenance.md)）。

## 交互与状态

- 触控底线 ≥88rpx、主按钮 ≥96rpx；半星评分槽 116×96rpx 并配 `±0.5` 微调条。
- 无障碍：可点 `<view>` 带 `aria-role`/`aria-label`/`aria-selected` 与 `hover-class`；离屏 canvas 标 `aria-hidden`；`prefers-reduced-motion` 关闭动效。
- 性能：比赛页优先云数据库 `watch`，不可用时活跃 4s / 空闲 15s 退避轮询；头像批量 `getTempFileURL` + 缓存。

## T 方案拓展（参考，未落地）

| 拓展 | 变化 | 预览 |
|---|---|---|
| T1 · 柠檬 GOAT 标准版 | 当前落地配色的独立三屏稿 | [HTML](docs/design/demos/bright/t1-goat-lemon.html) · [PNG](docs/design/demos/bright/t1-goat-lemon.png) |
| T2 · 蓝白号码布贴纸 | 钴蓝 `#2563eb` 任主行动，柠檬黄仍为选中，橙仅给比分与 GOAT | [HTML](docs/design/demos/bright/t2-court-blue.html) · [PNG](docs/design/demos/bright/t2-court-blue.png) |
| T3 · 薄荷球衣贴纸 | 记分键改薄荷 `#e3f7ed` + 深绿字，犯规键改珊瑚 `#fff0ec` | [HTML](docs/design/demos/bright/t3-mint-sticker.html) · [PNG](docs/design/demos/bright/t3-mint-sticker.png) |

## 验证状态

静态校验全绿；已在微信开发者工具 iPhone 12 模拟器复核首页、球局战术板与比赛记分单，贴纸落影、柠檬黄选中态、橙色主行动、浅桃记分动作键、纯背景球场线均正常，控制台无业务报错。测试数据批次 `mvpis-qa-20261223` 仍在云端，上线清理命令见 [qa-report.md](docs/design/qa-report.md) 第 5 节。
