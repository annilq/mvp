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
| `miniprogram/assets/tab-venue.png` | 81×81 PNG，577 B | 程序化几何绘制 | tabBar「球场」未选中：篮球缝线剪影 `#9fb0bd` |
| `miniprogram/assets/tab-venue-active.png` | 81×81 PNG，571 B | 同上 | tabBar「球场」选中：柠檬黄 `#ffe14d` 实心篮球 |
| `miniprogram/assets/icon-notice.png` | 48×48 PNG，1536 B | Pillow 12.3.0，384×384 超采样 → LANCZOS 48×48 | 首页公告喇叭：填充 `#c2410c` 号角 + `#1b2733` 后盖与握柄，纯几何无描边，替代易变形的 CSS 伪元素 |
| `miniprogram/assets/icon-upload.png` | 96×96 PNG，2093 B | Pillow 12.3.0，384×384 超采样 → LANCZOS 96×96 | 提交场馆上传入口：`#c2410c` 上传箭头与托盘，圆头等宽线，置于与照片预览同为 200×200rpx 的浅桃色贴纸块内 |
| `miniprogram/assets/icon-location.png` | 48×48 PNG，1754 B | Pillow 12.3.0，384×384 超采样 → LANCZOS 48×48 | 提交场馆地址输入框内定位按钮：`#c2410c` 实心水滴定位针 + 透明圆孔，点击调起 `wx.chooseLocation` |
| `icon.png`（既有） | 144×144 PNG，23468 B | 项目既有资产 | 深蓝底 GOAT 山羊吉祥物、橙色 1 号球衣与金色星光；保留为小程序图标与品牌识别 |
| `miniprogram/assets/goat.png` | 144×144 PNG，23468 B | 与 `icon.png` 同内容 | 未被 WXML/JSON 引用，可随死资产一并清理 |

生成参数：透明背景、无自带圆角或底板、单张远低于微信 tabBar 40KB 上限。除 tabBar 图标与 `icon-notice.png`、`icon-upload.png`、`icon-location.png` 外，球场线稿与界面图形均由 WXSS / canvas 几何绘制，无额外栅格文件；加载动画的单颗篮球与地面影子亦为纯 WXSS 关键帧，共用 1s 周期，无视频、Lottie 或逐帧图片。
