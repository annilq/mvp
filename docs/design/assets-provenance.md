# 视觉资产出处（provenance）

本项目的所有栅格资产均为**程序化原创绘制**，未使用外部图库、生成式图片服务或第三方图标包。

| 文件 | 尺寸 | 制作方式 | 说明 |
|---|---|---|---|
| `miniprogram/assets/tab-stats.png` | 81×81 PNG，1872 B | Pillow 12.3.0，324×324 超采样 → LANCZOS 81×81 | 战术板剪影 + 3 行记分线，描边 `#5d6b64`，4px 等效线宽 |
| `miniprogram/assets/tab-stats-active.png` | 81×81 PNG，2103 B | 同上 | 选中态：描边 `#17212b`，记分线加橙色 `#f26522` 下划线与圆点 |
| `miniprogram/assets/tab-rate.png` | 81×81 PNG，3825 B | 同上 | 已弃用，原五角星描边 + 投票底线 |
| `miniprogram/assets/tab-rate-active.png` | 81×81 PNG，3441 B | 同上 | 已弃用，原选中态橙 `#f26522` 实心星 |
| `miniprogram/assets/tab-rank.png` | 81×81 PNG，2891 B | Pillow 12.3.0，324×324 超采样 → LANCZOS 81×81 | 奖杯剪影，填充 `#9fb0bd`，与自定义 tabBar 的纯几何造型一致 |
| `miniprogram/assets/tab-rank-active.png` | 81×81 PNG，2533 B | 同上 | 选中态：柠檬黄 `#ffe14d` 实心奖杯 |
| `icon.png`（既有） | 144×144 PNG，23468 B | 项目既有资产 | 深蓝底 GOAT 山羊吉祥物、橙色 1 号球衣与金色星光；保留为小程序图标与品牌识别 |

生成参数：透明背景、无自带圆角或底板、单张远低于微信 tabBar 40KB 上限。球场线稿与界面图形均由 WXSS / canvas 几何绘制，无额外栅格文件；加载动画的单颗篮球与地面影子亦为纯 WXSS 关键帧，共用 1s 周期，无视频、Lottie 或逐帧图片。
