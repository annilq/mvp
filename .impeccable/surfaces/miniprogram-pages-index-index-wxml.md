---
version: 1
slug: "miniprogram-pages-index-index-wxml"
primary_target: "miniprogram/pages/index/index.wxml"
related_targets: ["miniprogram/pages/session/session.wxml","miniprogram/pages/match/match.wxml","miniprogram/pages/evaluations/evaluations.wxml"]
---

# Surface brief · themvpis 手机端主流程

> 2026-12-30 校注：下方 OWN-WORLD 白板色板为 2026-12-23 方向稿的历史记录，当前已落地的是 T1「柠檬 GOAT 标准版 / 橘色球场地板」；视觉事实以 [DESIGN.md](../../DESIGN.md) 与 `miniprogram/app.wxss` 为准，页面清单以 `miniprogram/app.json` 的 20 页为准。

## Scope & mode
Scope: `miniprogram/pages/index/index.wxml`（主目标），关联 `session`、`match`、`evaluations`、`components/profile-drawer`、`components/court-lines`。
Mode: Operate（场边记分与报名分队为主），Read（赛季统计与互评）为辅。

## Audience, job, action
微信群内业余篮球球员与组织者；球场边单手记分、群内报名分队、赛后看赛季汇总与球友互评。核心动作：+1/+2/+3/犯规、选队与蛇形挑人、生成战绩图分享到群。

## Constraints
微信小程序 WXML/WXSS + 云开发，无构建链；术语遵循 GLOSSARY.md；不放宽触控热区 ≥88rpx 与正文 ≥28rpx 底线；不引入用户手动明暗切换。

## Chosen direction & memorable moment
B · 球场战术板 / 白板记分（用户 2026-12-23 明确选定，覆盖此前暂记的 A 方向）。记忆点：半场线稿承载信息，A/B/C/D 队员是带首字母徽章的磁贴，蛇形挑人顺序以边线箭头路径呈现，退出球员以划掉但保留分数表达。

## Direction contract

- **THESIS**：themvpis 是一块随身球场战术板——半场线稿是承载层，报名、分队、蛇形挑人、记分都是往板上贴磁贴和写数字，拒绝深色发光 LED 与泛用卡片仪表盘。
- **OWN-WORLD**：白板灰 `#f4f5f2`、纸白 `#ffffff`、外框 `#dce1e6`、球场线 `#c8d0c8`、墨色 `#17212b`、次要墨 `#5d6b64`、记号笔橙 `#f26522`（橙底配墨字 5.17:1，橙字用 `#c2410c`）、队伍笔色 A 橙 / B `#2563eb` / C `#247348` / D `#7c3aed`、红笔 `#c42b1c`；虚线空位、实线队长区、记号笔下划线、2–4rpx 偏移笔影，无渐变与玻璃拟态。
- **STORY**：球员进入即见自己的赛季白板与球局清单；球局页用磁贴队区与边线蛇形路径看懂轮到谁，比赛页在名字旁写分数、划掉退出者但保留得分，战绩图是一张可撕下的白板记分单。
- **FIRST VIEWPORT**：首页顶部球员头像与「我的战绩」记号笔标题，下方「全部 / 赛季 / 按月」小圆角切换与 3×2 虚线格统计，球局列表；底部 2 项带图标 tabBar（我的战绩 / 球友互评）；比赛页白板大比分 + 橙色倾斜下划线、≥88rpx 记号笔工具键、勾选式参与记录单。
- **FORM**：B · 球场战术板 / 白板记分（seed key `0bd6320b`，IMPECCABLE'S PICK，用户显式选定，覆盖 ASSIGNED 的 A）。
- **FINISH**：unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.

## Unresolved decisions
无；明暗双主题不做，待真机强光实测再评估。
