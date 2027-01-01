# 管理后台与场馆场地预约开发需求文档

本文定义 themvpis 小程序管理后台、系统公告与场馆场地预约的开发需求。
面向三类使用者，球员查看空闲场地与联系方式并提交预约申请，场地运营者维护场馆、场地与确认预约，运营人员管理全部内容与审核。
系统只保留两种管理角色，运营人员与场地运营者。
第一阶段实现看空闲、展示联系方式、申请制预约与锁场，不接入支付与核销，也不提供运营者代约。
交付分为四个阶段，每个阶段以可验证结果收尾。

球场列表与球员提交场馆为增量需求。底部 tab 显示「球场」，领域术语统一为「场馆」，与既有场馆共用同一模型。审核采用云函数自动拦截加运营人员审核与修改两层，不引入社区邀请确认。

## 读者与术语约定

本文是参考型文档，描述待实现的行为、数据结构、接口契约与约束。条款中的「必须」表示交付验收条件，「默认」表示可直接实施的业务规则。

层级关系为场馆包含场地，场地持有 1 小时预约时段。场地运营者录入并运营场馆，运营人员审核场馆并管理全站内容。

用户口中的「球场」指场馆，不是场馆下的场地。界面 tab 使用「球场」，需求、字段与接口统一使用「场馆」。

| 术语 | 定义 |
| --- | --- |
| 球员 | 通过微信登录并生成 `players` 档案的用户，基础身份 |
| 运营人员 | 拥有系统全部管理权限的角色，当前 openid 为 `oviRfxixLa2JBTtS1R9NveiM9I0A`，即项目开发者 annilq |
| 场地运营者 | 绑定到若干场馆的管理角色，维护自己场馆的资料、场地与预约时段 |
| 场馆 | 场地运营者录入的一处体育场所，含联系人、联系方式、照片、位置与坐标、运营时间、介绍与注意事项 |
| 场地 | 隶属于一个场馆的可预约单元，例如「1号场」「室内A场」 |
| 场地编号 | 场地在小程序内的系统编号，取数字 1、2、3、4 或字母 A、B、C、D，同一场馆内唯一 |
| 实际场地编号 | 球场上现场悬挂或喷涂的标牌编号，可与系统编号不同 |
| 入口视角 | 从场馆入口面向场地时看到的场地排列顺序，用于生成和核对场地编号 |
| 运营时间 | 场馆或场地按星期配置的开放时段，用于生成可预约时段 |
| 场地预约申请 | 球员对一个场地的一个或多个连续 1 小时时段提交的意向，提交时不改变时段状态 |
| 系统公告 | 运营人员发布并上下架的全站通知 |

`GLOSSARY.md` 将「管理员」列为「运营人员」的避免用词。界面与文档统一使用「运营人员」「场地运营者」，「管理后台」仅作为入口名称。新术语与定义变更见附录 A。

## 角色与权限

### 两种角色

系统只设两种管理角色，不设中间层。运营人员由云函数 `SUPER_ADMIN_OPENIDS` 自举判定，场地运营者由 `roles` 集合判定。

| 能力 | 运营人员 | 场地运营者 | 球员 |
| --- | --- | --- | --- |
| 建球局、记分、互评、提交意见反馈 | 是 | 是 | 是 |
| 查看场馆列表、空闲时段、联系方式 | 是 | 是 | 是 |
| 提交场地预约申请、撤回或取消自己的预约 | 是 | 是 | 是 |
| 提交场地运营者入驻申请 | 是 | 是 | 是 |
| 提交新场馆、查看附近与全部场馆 | 是 | 是 | 是 |
| 认领收费且未认领的场馆 | 是 | 是 | 否 |
| 录入与编辑自己场馆的资料、照片、位置、运营时间、注意事项 | 是，可跨全部场馆 | 是，仅限绑定场馆 | 否 |
| 增删与编辑自己场馆下的场地 | 是，可跨全部场馆 | 是，仅限绑定场馆 | 否 |
| 锁场、解锁、确认或拒绝预约申请、查看本场馆预约名单 | 是，可跨全部场馆 | 是，仅限绑定场馆 | 否 |
| 审核场馆上线、审核已上线场馆的资料变更、审批场地运营者、转交场馆 | 是 | 否 | 否 |
| 发布、编辑、上下架系统公告 | 是 | 否 | 否 |
| 查看全部意见反馈、全部预约 | 是 | 否 | 否 |

### 身份判定与自举

客户端只传业务字段，不传 openid 或角色字段。身份唯一来源是 `cloud.getWXContext().OPENID`。

`SUPER_ADMIN_OPENIDS` 保留在云函数中，值为 `['oviRfxixLa2JBTtS1R9NveiM9I0A']`。角色表为空或重建时，运营人员仍能进入管理后台。

`roles` 集合只保存场地运营者记录与入驻申请。`getDashboard` 在现有 `isOperator` 之外返回 `capabilities`，结构为 `{ isOperator, isVenueOperator, venueIds }`。客户端按能力位渲染入口，云函数在每个管理类 action 中再次校验，不通过时返回 `NOT_OPERATOR` 或 `NOT_VENUE_OPERATOR`。

## 功能需求

### 系统公告

运营人员可以新建、编辑、发布、下架、置顶公告。标题不超过 40 字，正文不超过 1000 字，状态取 `draft`、`published`、`offline`。公告正文支持纯文本与换行，不引入富文本与图片。不设有效期，由运营人员手动上下架。

球员端首页统计上方展示公告模块，由喇叭 icon、滚动公告与「全部」三部分组成。滚动内容取最新 3 条 `published` 公告的 `title`，按发布时间倒序，上下翻动。点击滚动公告进入公告详情，详情页提供「查看全部公告」入口。点击「全部」进入公告列表。没有 `published` 公告时整个模块不显示。公告列表按置顶优先、发布时间倒序展示，最多返回 50 条，超出时返回 `truncated` 标记。

### 场馆入驻与资料维护

### 球场列表与球员提交场馆

底部 tabBar 新增第三项「球场」，页面只保留一套按坐标查询的列表：以查询中心为圆心、按距离升序排列，半径可在 5 / 20 / 50 / 100 公里之间切换，默认 5 公里。此前使用 `wx.getLocation` 获取当前位置并声明 `requiredPrivateInfos` 与 `permission.scope.userLocation`；由于暂无接口权限，暂不启用自动定位和地图选点，仅复用已有的查询中心缓存，没有中心点时提示附近球场暂未开放，不发起查询。`wx.chooseLocation` 仍保留给提交和编辑场馆；恢复附近球场时再重新启用选点入口。云函数先用飞行距离与经纬度包围盒缩小候选，再在内存里按球面距离精确过滤与排序，随场馆增长不会过早触到 1000 条上限。

两个列表都只展示 `status: "active"` 的场馆，卡片只显示名字、地址和缩略图，不显示「待认领」标签。认领状态、联系方式与预约能力统一在场馆详情页查看。

任何已登录球员都能提交场馆。提交表单强制名字、`location`（`wx.chooseLocation` 记录的地址、位置点名称与经纬度，坐标必填）、`isPaid`（是否收费）与 1 张照片，可选填写场馆意向说明。不再要求选择省市区。提交后云函数做防重校验再写入 `venues`，`source` 为 `user_submitted`，`submittedBy` 为提交人 openid，`status` 为 `pending`，`claimStatus` 为 `unclaimed`。

防重在云函数边界执行，客户端可先调用 `checkVenueDuplicate` 做即时提示，最终以写入前校验为准。候选集由提交坐标外扩 3 公里的经纬度包围盒查询得到，单次读取沿用 1000 条上限与 `truncated` 标记，超出时要求运营人员人工核对。以下任一命中即返回 `DUPLICATE_VENUE`，并带回疑似场馆的名字与距离，让提交人改为补充现有场馆。

- 两边都有坐标时计算球面距离，小于或等于 100 米。
- 在 3 公里范围内，名字去掉空格与「篮球场」「球场」等通用后缀后归一化，完全相等或相似度不低于 0.8。

审核只保留两层。第一层为云函数自动拦截，包括防重、必填字段、照片归属、坐标完整性、文本与图片内容安全。第二层为运营人员审核与修改，运营人员可纠正 `isPaid`、位置、名字与照片，通过后置 `active` 并进入两个列表，拒绝置 `disabled` 并记录 `reviewReason`。不引入社区邀请确认、邀请分享或异议机制。

### 收费场馆认领

仅 `status: "active"`、`isPaid: true` 且 `claimStatus: "unclaimed"` 的场馆可被认领。认领人必须是已审批的 `active` 场地运营者。免费场馆不接受认领，由运营人员手动补录运营者。

`claimVenue` 使用条件更新完成原子认领。`where({ _id: venueId, status: "active", isPaid: true, claimStatus: "unclaimed" }).update({ claimStatus: "claimed", claimedBy: openid, operatorOpenid: openid, claimedAt: new Date() })`，更新数为 0 时返回 `VENUE_NOT_CLAIMABLE`。成功后把 `venueId` 加入该场地运营者的 `venueIds`。重复认领收敛到同一结果。

认领后场地运营者可以编辑场馆信息、添加场地、设置运营时间与入口视角，全部复用既有能力。展示类资料编辑继续走 `pendingUpdate` 重审，审核期间球员看到旧资料。预约能力由 `claimedBy` 存在、至少一个启用 `courts` 且有 `openRules` 派生，不新增状态字段。认领后的场馆不提供运营者自行放弃入口，需要交接时由运营人员调用 `transferVenueOwner`。

### 场馆入驻与资料维护

场地运营者入驻只有一条入口。申请人先用微信登录成为球员，再在个人抽屉提交入驻申请。云函数从微信上下文写入申请人的 openid，以及联系人、联系方式与场馆意向，在 `roles` 集合生成 `status: "pending"` 记录。同一 openid 已有 `pending` 或 `active` 记录时返回 `ALREADY_APPLIED`。运营人员在管理后台审批，通过后把状态改为 `active`，`venueIds` 初始为空，拒绝则改为 `disabled` 并记录 `reviewReason`。`disabled` 的申请人可以重新提交，审批通过时复用原 `roles` 记录，清空 `reviewReason`。运营人员可给在岗场地运营者追加 `venueIds`。

场地运营者通过场馆资料表单录入场馆。创建场馆时填写入口视角说明，云函数在一次调用中插入 `venues` 与第一条 `courts`，首个场地固定为数字编号「1号场」，减少一次往返。创建表单不再提供编号风格与首个场地实际编号入口，现场标牌统一在「我的场馆」按场地填写。

场馆资料表单适用于 `source: "operator_created"` 的完整录入。对 `source: "user_submitted"` 的场馆，运营人员审核时按同一份字段表补齐或修改，`pendingUpdate` 机制只在场馆已 `active` 后生效。

| 字段 | 必填 | 校验与说明 |
| --- | --- | --- |
| `name` 场馆名称 | 是 | 不超过 40 字 |
| `operatorContact` 运营者联系人 | 是 | 不超过 20 字 |
| `contactPhone` 联系电话 | 至少填一项 | 11 位手机号格式 |
| `contactWechat` 联系微信 | 至少填一项 | 不超过 40 字 |
| `photoIds` 场馆照片 | 是 | 1 至 5 张 `cloud://` fileID |
| `location.address` 位置地址 | 是 | 不超过 120 字，`wx.chooseLocation` 返回或手工填写 |
| `location.name` 位置点名称 | 否 | 不超过 60 字 |
| `location.latitude` 纬度 | 选择位置时是 | 数值，手工填写地址时可为空 |
| `location.longitude` 经度 | 选择位置时是 | 数值，手工填写地址时可为空 |
| `openRules` 运营时间 | 是 | 按星期配置的时段数组，见运营时间章节 |
| `closedDates` 临时闭馆日期 | 否 | `YYYY-MM-DD` 日期数组 |
| `description` 场馆介绍 | 否 | 不超过 500 字 |
| `notices` 注意事项 | 否 | 不超过 500 字 |
| `priceHint` 参考价 | 否 | 不超过 60 字 |
| `bookingNote` 预约说明 | 否 | 不超过 300 字 |
| `parkingNote` 停车说明 | 否 | 不超过 200 字 |
| `courtLabelStyle` 编号风格 | 是 | `number` 数字 1、2、3、4 或 `letter` 字母 A、B、C、D，默认 `number`；客户端创建表单固定传 `number`，`letter` 仅保留给存量场馆 |
| `entranceNote` 入口视角说明 | 是 | 不超过 200 字，例如「从南门进入，面向球场从左到右依次为 1、2、3、4 号场」 |
| `layoutPhotoId` 入口视角示意图 | 否 | 1 张 `cloud://` fileID，可拍入口视角或场地分布图 |
| `source` 场馆来源 | 是 | `user_submitted` 球员提交，`operator_created` 运营者创建 |
| `submittedBy` 提交人 | 提交时是 | 提交球员 openid，运营者创建时可空 |
| `location` 位置与坐标 | 是 | `{ address, name?, latitude, longitude }`，坐标必填，供附近列表排序与防重计算 |
| `isPaid` 是否收费 | 球员提交时是 | 提交人勾选，运营人员审核时可纠正 |
| `claimStatus` 认领状态 | 是 | `unclaimed`、`claimed`，仅详情页展示 |
| `claimedBy` 认领人 | 认领后是 | 场地运营者 openid |
| `claimedAt` 认领时间 | 认领后是 | Date |
| `firstCourtPhysicalLabel` 首个场地实际编号 | 否 | 云函数仍接受，不超过 30 字；客户端创建表单已不再提供入口，现场标牌改在「我的场馆」填写 |

球员提交时只要求 `name`、`photoIds`（1 张）、`location`、`region`、`isPaid`，其余字段在审核或认领后补齐。运营者完整创建时沿用上表的必填规则。

新场馆状态为 `pending`，运营人员审核为 `active` 后对球员可见。拒绝时置为 `disabled` 并记录 `reviewReason`，运营者修改资料后可调用 `resubmitVenue` 回到 `pending` 重新审核。`disabled` 场馆隐藏且不可预约。

球员提交与运营者创建的场馆共用 `reviewVenue`。运营人员审核球员提交时可以直接修改字段后再通过，不需要先让提交人重填。

已上线场馆的资料变更按字段分流。修改 `photoIds`、`layoutPhotoId`、`operatorContact`、`contactPhone`、`contactWechat`、`description`、`notices`、`entranceNote` 时，云函数把新值写入 `venues.pendingUpdate`，场馆 `status` 保持 `active`，球员端继续读取旧资料。运营人员在管理后台审核 `pendingUpdate`，通过时把新值合并到顶层字段并用 `db.command.remove()` 清除 `pendingUpdate`，拒绝时用 `db.command.remove()` 清除 `pendingUpdate` 并记录 `reviewReason`，不改动已展示资料。修改 `openRules`、`closedDates`、`priceHint`、`bookingNote`、`parkingNote`、`name` 时直接生效，不进入 `pendingUpdate`。

运营人员可以编辑全部场馆，场地运营者只能编辑自己 `venueIds` 内的场馆。`createVenue` 的 `operatorOpenid` 取自调用者 openid，并把新场馆 ID 加入其 `venueIds`。停用场地运营者时不删除场馆与预约，运营人员通过 `transferVenueOwner` 把 `operatorOpenid` 转交给另一名 `active` 场地运营者，或暂时下架场馆。

联系人与联系方式对所有已登录球员可见，展示在场馆列表卡片与详情页，提供拨号与复制微信操作。未登录不请求场馆详情数据。

### 场馆下的场地管理

一个场馆包含 1 至 20 个场地，超出时云函数返回 `TOO_MANY_COURTS`。每个场地包含以下字段。

| 字段 | 必填 | 校验与说明 |
| --- | --- | --- |
| `code` 场地编号 | 是 | 系统编号，数字风格取 `1` 至 `20`，字母风格取 `A` 至 `T`，场馆内唯一 |
| `name` 场地名称 | 是 | 默认由 `code` 生成，数字风格为「1号场」，字母风格为「A场」，不超过 20 字，允许加位置描述 |
| `physicalLabel` 实际场地编号 | 否 | 不超过 30 字，现场标牌文字，留空表示与 `code` 一致 |
| `entranceOrder` 入口视角顺序 | 是 | 从入口面向场地的位置序号，1 起，用于排序和自动编号 |
| `courtType` 场地类型 | 是 | `full` 全场或 `half` 半场 |
| `openRules` 运营时间 | 否 | 留空时继承场馆规则，填写时覆盖场馆规则 |
| `closedDates` 临时闭馆日期 | 否 | 与场馆闭馆日期合并 |
| `priceHint` 参考价 | 否 | 不超过 60 字 |
| `notes` 场地备注 | 否 | 不超过 200 字 |
| `status` 状态 | 是 | `active` 或 `disabled`，禁用后不生成新时段且不展示可约状态 |

场地的新增、编辑、排序、启停直接生效，不进入 `pendingUpdate`。运营时间在「我的场馆」页按场地维护。运营者选择日期与场地后查看当日时段网格，可对开放时段执行锁场，对锁场时段执行解锁，并处理预约申请。

### 场地编号与入口视角

场地编号按场馆的 `courtLabelStyle` 自动生成，新建场馆固定为数字风格，依次为 1、2、3、4；`letter` 风格（A、B、C、D）仅作为存量场馆的兼容分支保留。场馆创建后禁止切换 `courtLabelStyle`。新增场地时，云函数取当前最大 `code` 的后一个值作为建议编号，取当前最大 `entranceOrder` 加 1 作为入口视角位置，运营者可以确认或手动指定未使用的编号。删除场地后编号不自动回收，避免与已发出的预约混淆。

运营者在「我的场馆」页按入口视角从左到右排列场地，使用上移与下移按钮调整 `entranceOrder`，并为每个场地填写 `physicalLabel`。页面提供「预约展示预览」，实时显示球员在预约页看到的文字。当 `physicalLabel` 与 `code` 不同时，预览与预约页都显示「2号场（现场标牌：3号场）」这类配对文案，并展示场馆的 `entranceNote` 与 `layoutPhotoId`。当两者一致时，只显示系统编号，不增加冗余文字。

运营者调整 `code` 前，云函数检查该场地在当日及后续 7 天是否存在 `reserved` 时段或 `confirmed` 预约单。存在时拒绝修改并返回 `COURT_NUMBER_LOCKED`，提示先处理已有预约。调整 `entranceOrder`、`physicalLabel` 或 `name` 不受此限制。同一场馆内 `code` 重复时返回 `DUPLICATE_COURT_CODE`。

`venue_slots` 与 `venue_reservations` 只保存 `courtId`，不冗余保存场地编号或名称。所有预约页、预约申请确认页、我的预约和运营者预约名单都按 `courtId` 实时读取 `courts` 的当前 `code`、`physicalLabel` 与 `name`，保证编号调整后展示一致。

### 运营时间与预约时段

时段粒度固定为 1 小时，按整点划分，例如 `08:00-09:00`。`openRules` 为数组，元素结构为 `{ weekdays: [1,2,3,4,5], start: "08:00", end: "22:00" }`，其中 1 表示周一，7 表示周日。同一天存在多条规则时取并集。

只有当 `[hour, hour+1)` 完全落在一条运营时间内时才生成该时段。例如结束时间为 `21:30` 时，最后一个可约时段为 `20:00-21:00`。

云函数按需生成当日及后续 7 天的时段，已存在的 `reserved` 或 `blocked` 时段不得被重新生成覆盖。每个启用场地每天最多 24 个时段。

时段视图有六种状态。`open` 为可约，`reserved` 为已约，`blocked` 为锁场，`closed` 为未开放或闭馆，`past` 为已过期，`mine` 为当前球员已申请或已确认的时段。数据库只保存 `open`、`reserved`、`blocked` 三态，`closed` 与 `past` 由运营规则和当前时间推导，不落库，避免双重状态不同步。

### 空闲查看与联系方式

球员端场馆列表支持按日期筛选，展示场馆照片、名称、地址、参考价、联系方式与已启用场地数量。点击卡片进入场馆详情。

详情页顶部信息卡展示照片轮播、参考价、认领状态、导航入口、运营时间、联系人、联系电话与联系微信；「场馆信息」卡把注意事项、场馆介绍、入口视角说明与示意图、预约说明、停车说明收成页签切换，只渲染当前一项，没有内容的分类不生成页签。时段区只展示所选日期下运营者已排班的 1 小时时段，不铺开一整天。网格按 `entranceOrder` 升序排列，每个场地标题显示 `code`，当 `physicalLabel` 与 `code` 不同时同时显示现场标牌。点击 `open` 时段进入预约申请确认，可连选同一场地的连续时段。

对当前球员自己 `applied` 的时段，网格显示「已申请，待确认」的派生视图，该状态只来自 `venue_reservations`，不写入 `venue_slots`。其他球员看到的仍是 `open`。对 `reserved` 时段，其他球员只看到「已约」，不展示组织者姓名和电话。

### 预约申请、确认与取消

任意已登录球员可以提交预约申请。申请确认页展示场馆名称、场地系统编号、实际场地编号、入口视角说明、日期与时段，并要求填写组织者姓名与 11 位联系电话，可选填备注。提交后生成 `venue_reservations` 文档，状态为 `applied`，`venue_slots` 状态不变。同一 openid 对同一 `(courtId, date, hour)` 已有 `applied` 申请时返回 `ALREADY_APPLIED_SLOT`。不设申请数量上限。

运营者在「我的场馆」页顶部看到「待确认预约」卡片与数量角标，点击进入后逐条联系申请人，再执行确认或拒绝。确认时云函数按小时升序对每个时段执行 `where({ _id, status: "open" }).update({ data: { status: "reserved", reservationId, updatedAt } })`，并检查 `stats.updated`。任一段更新数为 0 时整笔失败，返回 `SLOT_TAKEN`，已成功占用的时段按 `reservationId` 回滚为 `open`，申请单保持 `applied`，由运营者手动拒绝或等待过期。全部成功后申请单置为 `confirmed` 并记录 `confirmedAt`。拒绝时必填 `rejectReason`，申请单置为 `rejected`，时段状态不变，原因在「我的预约」展示给申请人。

申请单超过所申请时段的开始时间即视为 `expired`，不需要定时任务。读取时可按 `date` 与 `hour` 推导，或在读取时惰性更新状态。

取消规则如下。确认前申请人可撤回 `applied` 申请，申请单置为 `cancelled`，时段未变。确认后开始时间前，申请人可自行取消并释放已确认时段，云函数先校验归属与时间，再把申请单置为 `cancelled`，最后按 `reservationId` 条件释放关联时段，并写入 `admin_logs` 让运营者知晓。该场馆的场地运营者与运营人员也可取消。开始时间已过的时段不可取消，返回 `RESERVATION_PAST`。取消后保留申请单记录，不物理删除。

锁场由场地运营者或运营人员执行，把 `open` 时段置为 `blocked` 并填写原因，不生成申请单。解锁把 `blocked` 恢复 `open`。运营者不提供代约入口，线下电话预约由运营者用锁场处理。

预约列表按能力位过滤。运营人员查看全部申请，场地运营者只看自己绑定场馆的申请，球员只看自己创建的申请。

通知分两层。「我的场馆」的待确认数量角标与「我的预约」的状态角标为必做的站内提醒，沿用 `utils/realtime.js` 的轮询或页面进入刷新。微信服务通知订阅消息为可选增强，需要公众平台配置模板与运营者主动授权额度，且长期订阅仅对政务、医疗、交通、金融、教育等类目开放，本项目不依赖该通道保证送达。

### 创建球局时选择场馆

创建球局时，球局创建者可以在「选择场馆」与「手动输入地点」之间二选一。选择场馆时从 `active` 场馆中选取，云函数校验场馆存在且状态为 `active`，在 `sessions` 写入 `venueId`，并把场馆名字（不超过 40 字）写入既有 `location` 字段，同时清空手动输入。手动输入地点时沿用现有 `location` 校验，云函数用 `db.command.remove()` 清除 `venueId`。历史球局没有 `venueId`，继续按自由文本展示，不迁移。

球局详情页与「我参加的球局」在 `venueId` 存在时展示场馆卡片，包含名字、地址、入口视角说明、联系方式与导航入口，并可点进场馆详情查看空闲时段。场馆被运营人员下架后，已关联球局仍按写入时的 `location` 显示地点，不出现空白。首次建队前修改球局详情时同样可以切换场馆或手填地点。

本需求只做关联展示，不自动占用 `venue_slots`，也不校验球局时间与场馆运营时间是否匹配。选场馆不要求该场馆已被认领或已配置场地，只要状态为 `active`。自动占位与释放属于阶段四球局联动。

### 管理入口与页面清单

个人抽屉 footer 在现有「查看球友反馈」旁新增「管理后台」，仅 `isOperator` 为真时显示。场地运营者登录后显示「我的场馆」。首页统计上方新增公告模块。

底部 tabBar 新增第三项「球场」，指向 `pages/venue-explore`。这要求同步修改 tabBar 页面注册、`custom-tab-bar` 的图标文字与 CSS 几何图形，以及原有两个 tab 页的 `onShow` 选中值（现分别为 0 和 1，新页为 2）。

| 页面路径 | 面向角色 | 职责 |
| --- | --- | --- |
| `pages/announcement-list` | 球员 | 公告列表，置顶优先，支持下拉刷新 |
| `pages/announcement-detail` | 球员 | 公告正文，提供「查看全部公告」入口 |
| `pages/venue-explore` | 球员 | 底部「球场」tab，「附近的场馆」用小程序 map 标注场馆与名称，「全部场馆」列出全部已上线场馆；tab 下方按名称搜索；右下角悬浮 FAB 进入提交新场馆 |
| `pages/venue-submit` | 登录球员 | 提交新场馆，名字、1 张照片、地图选点坐标、是否收费，含防重提示 |
| `pages/venue-detail` | 球员 | 场馆详情、导航、入口视角说明与示意图、各场地时段网格、预约申请入口 |
| `pages/reservation-list` | 球员 | 我的预约，状态与拒绝原因展示，支持撤回与取消 |
| `pages/venue-apply` | 登录球员 | 场地运营者入驻申请 |
| `pages/index/index` 扩展 | 球员 | 创建球局弹窗支持选择场馆或手动输入地点 |
| `pages/session/session` 扩展 | 球员 | 球局详情展示关联场馆卡片与导航入口，首次建队前可切换 |
| `pages/admin/home` | 运营人员 | 公告管理、场馆与新资料审核、场地运营者审批与追加场馆、预约总览、场馆转交、意见反馈入口 |
| `pages/admin/announcement-edit` | 运营人员 | 新建与编辑公告 |
| `pages/admin/venue-edit` | 运营人员、场地运营者 | 场馆资料表单、入口视角说明、审核查看、待审核变更对比 |
| `pages/operator/venue-manage` | 场地运营者、运营人员 | 我的场馆、待确认预约卡片与角标、场地增删编辑、入口视角排序、实际编号维护、预约展示预览、按日时段网格、锁场与解锁、预约名单 |

## 数据模型

六个现有业务集合为 `players`、`sessions`、`matches`、`ratings`、`tags`、`feedbacks`。本次新增七个集合，全部加入 `api` 云函数的 `ensureCollections` 列表。集合均为无模式文档，字段约束在云函数边界执行。

现有 `sessions` 增加可选 `venueId` 字段，用于关联所选场馆。既有 `location` 字段继续保存场馆名字或手动地点，保证历史球局与列表展示不变。清空 `venueId` 使用 `db.command.remove()`，不使用 `null`。

### roles

保存场地运营者绑定与入驻申请。运营人员不写此集合，由 `SUPER_ADMIN_OPENIDS` 判定。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `_id` | string | 文档 ID |
| `openid` | string | 微信 openid，写入前检查唯一 |
| `role` | string | 固定为 `venue_operator` |
| `venueIds` | string[] | 已授权场馆 ID 列表 |
| `contactName` | string | 运营者联系人 |
| `contactPhone` | string | 联系电话 |
| `contactWechat` | string | 联系微信 |
| `status` | string | `pending` 申请中，`active` 已授权，`disabled` 已停用 |
| `reviewReason` | string | 最近一次审批拒绝原因 |
| `grantedBy` | string | 审批人 openid |
| `createdAt` | Date | 创建时间 |
| `updatedAt` | Date | 更新时间 |

### announcements

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `_id` | string | 文档 ID |
| `title` | string | 标题，不超过 40 字 |
| `content` | string | 正文，不超过 1000 字 |
| `pinned` | boolean | 是否置顶 |
| `status` | string | `draft`、`published`、`offline` |
| `publishedAt` | Date | 首次发布时间，首页滚动取该字段倒序前 3 条 |
| `createdBy` | string | 创建人 openid |
| `createdAt` | Date | 创建时间 |
| `updatedAt` | Date | 更新时间 |

### venues

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `_id` | string | 文档 ID |
| `name` | string | 场馆名称 |
| `operatorOpenid` | string | 场馆负责人 openid |
| `operatorContact` | string | 运营者联系人 |
| `contactPhone` | string | 联系电话 |
| `contactWechat` | string | 联系微信 |
| `photoIds` | string[] | 1 至 5 个 `cloud://` fileID |
| `source` | string | `user_submitted` 或 `operator_created` |
| `submittedBy` | string | 提交球员 openid |
| `region` | object | `{ province, city, district, provinceCode, cityCode, districtCode }` |
| `isPaid` | boolean | 是否收费 |
| `claimStatus` | string | `unclaimed` 或 `claimed` |
| `claimedBy` | string | 认领场地运营者 openid |
| `claimedAt` | Date | 认领时间 |
| `location` | object | `{ address, name?, latitude?, longitude? }` |
| `openRules` | array | 默认运营时间规则 |
| `closedDates` | string[] | 临时闭馆日期 |
| `description` | string | 场馆介绍 |
| `notices` | string | 注意事项 |
| `priceHint` | string | 参考价 |
| `bookingNote` | string | 预约说明 |
| `parkingNote` | string | 停车说明 |
| `courtLabelStyle` | string | `number` 或 `letter`，创建后不切换 |
| `entranceNote` | string | 入口视角说明 |
| `layoutPhotoId` | string | 可选入口视角示意图 `cloud://` fileID |
| `pendingUpdate` | object | 已上线场馆待审核的字段变更，审核通过合并后清除 |
| `reviewReason` | string | 最近一次审核拒绝原因 |
| `status` | string | `pending`、`active`、`disabled` |
| `createdAt` | Date | 创建时间 |
| `updatedAt` | Date | 更新时间 |

球员端读取 `listVenues` 与 `getVenueDetail` 忽略 `pendingUpdate`，始终展示顶层已发布字段。运营人员读取时同时返回 `pendingUpdate` 与当前字段，用于对比审核。审核通过时把 `pendingUpdate` 的键合并入顶层，再用 `db.command.remove()` 清除 `pendingUpdate`。拒绝时仅清除 `pendingUpdate` 并写入 `reviewReason`。

### courts

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `_id` | string | 文档 ID |
| `venueId` | string | 所属场馆 ID |
| `code` | string | 系统编号，场馆内唯一，例如 `1` 或 `A` |
| `name` | string | 场地名称 |
| `physicalLabel` | string | 现场实际编号，留空时与 `code` 一致 |
| `entranceOrder` | number | 入口视角顺序，1 起，升序展示 |
| `courtType` | string | `full` 或 `half` |
| `openRules` | array | 可选覆盖场馆运营时间 |
| `closedDates` | string[] | 追加闭馆日期 |
| `priceHint` | string | 参考价 |
| `notes` | string | 场地备注 |
| `status` | string | `active` 或 `disabled` |
| `createdAt` | Date | 创建时间 |
| `updatedAt` | Date | 更新时间 |

### venue_slots

每个 `(courtId, date, hour)` 对应一条文档，由云函数按需生成。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `_id` | string | 文档 ID |
| `venueId` | string | 场馆 ID |
| `courtId` | string | 场地 ID |
| `date` | string | `YYYY-MM-DD` |
| `hour` | number | 开始小时，0 至 23 |
| `start` | string | `HH:mm` |
| `end` | string | `HH:mm`，等于 `hour+1` 的整点 |
| `status` | string | `open`、`reserved`、`blocked` |
| `reservationId` | string | 仅 `reserved` 时有值 |
| `blockReason` | string | 仅 `blocked` 时有值 |
| `blockedBy` | string | 仅 `blocked` 时有值，记录操作人 openid |
| `updatedAt` | Date | 更新时间 |

不变式如下。`(courtId, date, hour)` 唯一。`reserved` 必须有 `reservationId`。`blocked` 必须有 `blockReason` 与 `blockedBy`。`open` 不得保留 `reservationId`、`blockReason`、`blockedBy`，清空时使用 `db.command.remove()`，不使用 `null`。提交预约申请不改变本集合。

### venue_reservations

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `_id` | string | 文档 ID |
| `venueId` | string | 场馆 ID |
| `courtId` | string | 场地 ID |
| `date` | string | `YYYY-MM-DD` |
| `start` | string | 首个时段开始时间 |
| `end` | string | 最后一个时段结束时间 |
| `slotIds` | string[] | 关联的 `venue_slots` ID 列表 |
| `status` | string | `applied`、`confirmed`、`rejected`、`expired`、`cancelled` |
| `creatorOpenid` | string | 申请球员 openid |
| `organizerName` | string | 组织者姓名 |
| `contactPhone` | string | 申请人手填的 11 位联系电话 |
| `note` | string | 申请人备注 |
| `rejectReason` | string | 运营者拒绝原因 |
| `confirmedAt` | Date | 确认时间 |
| `createdAt` | Date | 创建时间 |
| `cancelledAt` | Date | 取消或撤回时间 |
| `cancelReason` | string | 取消原因 |
| `payStatus` | string | 预留字段，第一阶段固定为 `none` |
| `amount` | number | 预留字段，第一阶段固定为 0 |

`payStatus` 与 `amount` 为标量，用于将来接入支付与押金时避免修改集合结构。第一阶段不写入对象或数组占位。

### admin_logs

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `_id` | string | 文档 ID |
| `actorOpenid` | string | 操作人 openid |
| `action` | string | 动作名，例如 `approveVenueOperator`、`confirmReservation`、`reviewVenue` |
| `targetType` | string | 目标类型，例如 `venue`、`reservation` |
| `targetId` | string | 目标文档 ID |
| `detail` | string | 简述，不超过 300 字 |
| `createdAt` | Date | 创建时间 |

## 云函数接口

### 模块划分

保留单一 `api` 云函数与 `handle(action, data, openid)` 分发入口。按域拆分独立模块，沿用 `session-meta.js` 的既有做法。建议拆出 `auth.js`、`announcements.js`、`venues.js`、`courts.js`、`slots.js`、`reservations.js`。不新增云函数，不新增 HTTP 访问服务。

### 动作清单

| 动作 | 调用角色 | 主要输入 | 主要输出 |
| --- | --- | --- | --- |
| `getDashboard` 扩展 | 球员 | 现有参数 | 增加 `capabilities: { isOperator, isVenueOperator, venueIds }` |
| `checkVenueDuplicate` | 登录球员 | `name`、`location` | `duplicates`，含名字与距离 |
| `submitVenue` | 登录球员 | `name`、`photoIds`、`location`、`isPaid`、`note?` | `venueId`，状态 `pending` |
| `listNearbyVenues` | 登录球员 | `latitude`、`longitude`、`radius?` | `venues`，按距离升序，默认 5 公里，最大 100 公里 |
| `claimVenue` | active 场地运营者 | `venueId` | `venue`，认领后 `venueIds` 增加 |
| `getAnnouncementBanner` | 球员 | 无 | 最新 3 条 `published` 的 `_id` 与 `title` |
| `listAnnouncements` | 球员 | `limit?` | `announcements`、`truncated`，置顶优先 |
| `createAnnouncement` | 运营人员 | `title`、`content`、`pinned`、`status` | `announcementId` |
| `updateAnnouncement` | 运营人员 | `announcementId`、待改字段 | `announcement` |
| `setAnnouncementStatus` | 运营人员 | `announcementId`、`status` | `announcement` |
| `applyVenueOperator` | 登录球员 | `contactName`、`contactPhone`、`contactWechat`、`venueIntent` | `applicationId` |
| `listVenueApplications` | 运营人员 | 无 | `applications`、`truncated` |
| `approveVenueOperator` | 运营人员 | `openid` | `role`，`venueIds` 为空或复用原记录 |
| `disableVenueOperator` | 运营人员 | `openid` | `role` |
| `grantVenueAccess` | 运营人员 | `openid`、`venueIds` | `role` |
| `createVenue` | 场地运营者、运营人员 | 场馆字段、`courtLabelStyle`、`entranceNote`、`firstCourtPhysicalLabel?` | `venue`、`court` |
| `updateVenue` | 场馆负责人、运营人员 | `venueId`、待改字段 | `venue`，可能含 `pendingUpdate` |
| `resubmitVenue` | 场馆负责人、运营人员 | `venueId` | `venue`，状态回到 `pending` |
| `reviewVenue` | 运营人员 | `venueId`、`action` 为 `approve` 或 `reject`、`reason?` | `venue` |
| `transferVenueOwner` | 运营人员 | `venueId`、`newOperatorOpenid` | `venue` |
| `listVenues` | 球员 | `date?` | `venues`，仅 `active`，忽略 `pendingUpdate` |
| `getVenueDetail` | 球员 | `venueId`、`date` | `venue`、`courts`、`slots`，忽略 `pendingUpdate` |
| `addCourt` | 场馆负责人、运营人员 | `venueId`、场地字段 | `court` |
| `updateCourt` | 场馆负责人、运营人员 | `courtId`、待改字段 | `court` |
| `reorderCourts` | 场馆负责人、运营人员 | `venueId`、`orders: [{ courtId, entranceOrder }]` | `courts` |
| `deleteCourt` | 场馆负责人、运营人员 | `courtId` | 删除结果 |
| `setCourtStatus` | 场馆负责人、运营人员 | `courtId`、`status` | `court` |
| `getVenueSlots` | 球员、场地运营者、运营人员 | `venueId`、`courtId?`、`date` | `slots`、`truncated` |
| `applyReservation` | 登录球员 | `venueId`、`courtId`、`date`、`hours`、`organizerName`、`contactPhone`、`note?` | `reservation`，状态 `applied` |
| `confirmReservation` | 场馆负责人、运营人员 | `reservationId` | `reservation`，状态 `confirmed` 或 `SLOT_TAKEN` |
| `rejectReservation` | 场馆负责人、运营人员 | `reservationId`、`rejectReason` | `reservation`，状态 `rejected` |
| `cancelReservation` | 申请人、场馆负责人、运营人员 | `reservationId`、`cancelReason?` | `reservation`，状态 `cancelled` |
| `blockVenueSlot` | 场馆负责人、运营人员 | `venueId`、`courtId`、`date`、`hour`、`blockReason` | `slot` |
| `unblockVenueSlot` | 场馆负责人、运营人员 | `venueId`、`courtId`、`date`、`hour` | `slot` |
| `listReservations` | 按能力位过滤 | `scope` 为 `mine`、`venue`、`all`，`date?` | `reservations`、`truncated` |
| `createSession` 扩展 | 球员 | 现有参数与 `venueId?`、`location?` | 球局载荷，含 `venueId` 与 `location` |
| `updateSessionDetails` 扩展 | 球局创建者 | 现有参数与 `venueId?`、`location?` | 球局载荷 |
| `listFeedbacks` 保留 | 运营人员 | 无 | 现有返回 |

`ensureVenueSlots` 作为内部函数由读取与写入动作调用，不直接暴露给客户端。`createVenue` 与 `addCourt` 的调用者必须是 `isOperator` 或目标场馆在 `venueIds` 内。`deleteCourt` 在删除前检查当日及后续 7 天是否存在 `reserved` 时段或 `confirmed` 申请单，存在时返回 `COURT_HAS_RESERVATIONS`。`rejectVenue` 与 `reviewVenue` 的 `reject` 均要求非空的 `reason`。

`submitVenue` 在写入前执行防重校验，返回 `DUPLICATE_VENUE` 并附带疑似场馆列表。球员提交与运营者创建的场馆共用 `reviewVenue`，运营人员审核通过时可直接提交字段修正。`claimVenue` 仅对 `active`、`isPaid: true`、`claimStatus: "unclaimed"` 的场馆生效，认领成功后把 `venueId` 加入调用者 `venueIds`。`listNearbyVenues` 只返回 `status: "active"` 的场馆，且忽略 `pendingUpdate`；坐标非法或半径越界返回 `BAD_LOCATION`。

### 错误码与客户端文案

云函数沿用 `fail('SCREAMING_SNAKE_CASE')` 抛出错误，`exports.main` 统一返回 `{ ok: false, error }`。客户端在 `miniprogram/utils/api.js` 的 `friendlyError` 表中补充以下映射。

| 错误码 | 客户端文案 |
| --- | --- |
| `NOT_OPERATOR` | 只有运营人员可以执行此操作 |
| `NOT_VENUE_OPERATOR` | 只能管理自己负责的场馆 |
| `VENUE_NOT_FOUND` | 场馆不存在或已下线 |
| `COURT_NOT_FOUND` | 场地不存在或已停用 |
| `VENUE_NOT_APPROVED` | 场馆尚未通过审核 |
| `BAD_VENUE_NAME` | 场馆名称需在 1 到 40 字之间 |
| `BAD_COURT_CODE` | 场地编号格式不正确 |
| `DUPLICATE_COURT_CODE` | 同一场馆内场地编号不能重复 |
| `DUPLICATE_VENUE` | 该场馆可能已被添加，请核对已有场馆 |
| `VENUE_NOT_CLAIMABLE` | 该场馆不可认领 |
| `COURT_NUMBER_LOCKED` | 该场地已有预约，暂不能调整编号，请先处理预约 |
| `COURT_HAS_RESERVATIONS` | 该场地已有预约，不能删除 |
| `BAD_CONTACT` | 请填写联系人以及电话或微信号 |
| `BAD_PHOTO` | 请上传 1 到 5 张场馆照片 |
| `BAD_LOCATION` | 位置信息不完整，请重新选择 |
| `BAD_OPEN_RULES` | 运营时间格式不正确 |
| `BAD_DATE` | 日期格式不正确 |
| `BAD_HOURS` | 请选择同一场地的连续 1 小时时段 |
| `BAD_PHONE` | 请填写 11 位联系电话 |
| `SLOT_TAKEN` | 该时段已被占用，请拒绝此申请或联系申请人 |
| `SLOT_CLOSED` | 该时段未开放或已闭馆 |
| `SLOT_PAST` | 该时段已过期 |
| `RESERVATION_NOT_FOUND` | 预约申请不存在 |
| `RESERVATION_PAST` | 时段已开始，不能取消 |
| `ALREADY_APPLIED_SLOT` | 你已申请过该时段，请等待场地确认 |
| `REJECT_REASON_REQUIRED` | 请填写拒绝原因 |
| `TOO_MANY_COURTS` | 每个场馆最多添加 20 个场地 |
| `TOO_MANY_PHOTOS` | 最多上传 5 张场馆照片 |
| `ALREADY_APPLIED` | 已提交入驻申请或已是场地运营者 |
| `BAD_ANNOUNCEMENT` | 标题或正文超出长度限制 |

现有 `utils/api.js:34` 的 `NOT_OPERATOR` 文案指向「查看意见反馈」，新增管理动作后必须改为通用文案，避免在其他场景误导用户。

## 页面与交互

新页面使用 `miniprogram/app.wxss` 中已有的 `.u-*` 类与颜色变量，遵循 `DESIGN.md` 的约束。`--selected` 柠檬黄只用于当前选中态，主操作用 `--marker` 橙色配 `--on-marker` 深色字，不使用描边、暗色 LED 或玻璃拟态。控件点击区域不低于 88rpx，主按钮不低于 96rpx，数字使用 `tabular-nums`。

长表单页的原生 `input` 在关闭时从渲染树移除，沿用 `profile-drawer/index.wxml:22` 的做法。全屏遮罩使用 `.modal-root` 或 `.sheet-root`，避免被 `.page` 的 `z-index: 1` 覆盖。表单组件设置 `styleIsolation: "apply-shared"`。

列表页实现 `onPullDownRefresh`，在成功与失败两条路径都调用 `wx.stopPullDownRefresh`。错误与空状态放在业务数据 `wx:if` 之外，符合 `CODING_STANDARDS.md` 的要求。每个按钮对应的云函数 action 必须允许当前角色调用，不渲染必然失败的入口。

「球场」页顶部为两个 tab：「附近的场馆」与「全部场馆」，选中态沿用柠檬黄。两个 tab 共用下方的名称搜索框，按场馆名称匹配（忽略大小写与首尾空格），空关键词显示全部；搜索无结果时给出空态。tab 下方不再提供 5 / 20 / 50 / 100 公里半径切换。「附近的场馆」展示微信小程序 `map` 组件，按坐标标明所有带坐标、已上线场馆的 marker 并在 marker 上始终显示名称，点击 marker 打开场馆详情；地图下方仍以同一套卡片（名字、地址、距离、缩略图）列出附近场馆，默认查询 50 公里范围。「全部场馆」调用 `listVenues` 列出全部已上线场馆（含暂无坐标的场馆），不依赖定位。优先复用本机缓存的查询中心；没有缓存时调用 `wx.getLocation`，拒绝或失败时在地图位置提示并可「在地图上选择位置」，选点后立即查询。提交新场馆入口改为右下角深墨圆形 FAB，位置、尺寸与阴影沿用首页「创建球局」，与底部 tabBar 和列表留出间距。场馆详情页展示认领状态，收费且未认领时对 `active` 场地运营者显示「认领场馆」按钮。

首页公告模块位于统计卡片上方，左侧喇叭 icon，中间上下翻动显示最新 3 条 `published` 标题，右侧「全部」按钮。翻动使用 WXML 动画或定时切换，无公告时整个模块从渲染树移除。

场馆详情的时段网格按场地分组，同一屏展示日期切换、图例与预约申请按钮。点击 `reserved` 时段只提示「已约」，不请求组织者资料。点击 `open` 时段进入申请确认页，填写组织者姓名与联系电话。

「我的场馆」页的场地列表以入口视角顺序列出场地，每行提供上移、下移、编号输入框、现场标牌输入框与预约展示预览。调整顺序时调用 `reorderCourts` 批量保存，调整编号时调用 `updateCourt` 并触发云函数的预约占用检查。场馆详情的示意图点击后使用 `wx.previewImage` 全屏查看。待确认预约卡片显示 `applied` 且未过开始时间的申请数量，每条提供「联系申请人」「确认」「拒绝」三个操作，拒绝弹窗要求填写原因。

## 平台与后端约束

### 位置选择与坐标

使用 `wx.chooseLocation` 选择场馆位置，返回地址、位置点名称、纬度与经度。`miniprogram/app.json` 必须声明 `requiredPrivateInfos: ["chooseLocation"]` 与 `permission.scope.userLocation`，并在微信公众平台补充位置信息收集说明。提交与运营者录入的场馆坐标必填：没有坐标的场馆不会出现在附近列表，也无法参与距离防重，因此 `validateLocation` 在云函数边界直接返回 `BAD_LOCATION`。球员端用 `wx.openLocation` 打开坐标导航，该接口不需要额外位置授权。

「附近的场馆」在用户同意隐私协议并在没有缓存查询中心时调用 `wx.getLocation` 获取当前位置，`miniprogram/app.json` 同步声明 `"getLocation"` 与 `permission.scope.userLocation`，可在微信公众平台补充位置信息收集说明；拒绝定位则回退到「在地图上选择位置」。存量无坐标场馆不出现在地图 marker 与附近列表中，但会出现在「全部场馆」，需由运营人员在 `admin/venue-edit` 补选点后再上线。

### 照片上传与存储

场馆照片通过 `wx.chooseMedia` 选取，客户端直接上传到现有 `avatars` 存储桶，路径为 `avatars/venues/<openid>-<ts>-<i>.<ext>`。扩展名只保留字母与数字，上传失败或接口失败时删除已上传文件，沿用 `miniprogram/utils/api.js:115-139` 的做法。`layoutPhotoId` 使用独立前缀 `avatars/venue-layout/`，不占用 `photoIds` 的 5 张额度，云函数同样校验调用者 openid 段。

云函数校验每个 fileID 以 `cloud://` 开头、包含对应前缀与调用者 openid 段，运营者完整创建时 `photoIds` 数量在 1 至 5 之间，球员提交时固定 1 张。文档保存稳定的 `cloud://` fileID，客户端用 `api.resolveAvatars` 批量转换为临时 URL。`wx-server-sdk 2.6.3` 在 PG 模式不能调用 `getTempFileURL`，服务端禁止调用该接口。

现有 `avatars` 桶已为 `authenticated` 配置 `storage.objects` 的 `INSERT` 与 `SELECT` 策略，见 ADR 0007。复用该桶可避免新建存储桶与重配 RLS。若后续新增独立照片桶，必须同步配置策略，否则客户端上传返回 `STORAGE_PERMISSION_DENIED`。

### 并发与幂等

预约申请只写 `venue_reservations`，不竞争时段。运营者确认时先构造 `reservationId`，再按小时升序对每个 `venue_slots` 执行 `where({ _id, status: "open" }).update({ data: { status: "reserved", reservationId, updatedAt } })`，并检查 `stats.updated`。更新数为 0 时返回 `SLOT_TAKEN`，已成功占用的时段按 `where({ reservationId, status: "reserved" })` 恢复为 `open` 并用 `db.command.remove()` 清除 `reservationId`，申请单保持 `applied`。重复确认同一申请单时，若已为 `confirmed` 则直接返回同一结果，不重复占位。

取消已确认申请时先校验归属与开始时间，再把申请单置为 `cancelled`，最后释放关联时段。释放条件必须带上本次 `reservationId`，避免误放其他预约。

锁场使用 `where({ _id, status: "open" })` 条件更新为 `blocked`，解锁使用带上 `blockedBy` 与本次操作人的条件更新回 `open`。

时段生成是幂等操作。对指定日期的每个启用场地，云函数按有效运营规则计算应生成的小时集合，逐条查询 `(courtId, date, hour)`，仅插入缺失的 `open` 文档，不覆盖已有文档。重复调用收敛到同一组时段。

### pgdoc 与同步限制

当前环境为 PostgreSQL / database_v2 的 pgdoc 模式，自定义索引不生效，`listIndexes` 只显示 `_id_` 与 `_openid_1`。新查询必须把 `venueId`、`courtId`、`date` 推入 `where`，不依赖组合索引。单场馆 20 个场地、每场地每天 24 个时段，单次日查询上限 480 条，低于云查询 1000 条上限。所有列表读取沿用现有上限与 `truncated` 约定。

清空对象或数组字段使用 `db.command.remove()`，不使用 `null`。删除或状态改坏前先检查当前状态，符合 `CODING_STANDARDS.md`。`watch()` 在 database_v2 不可用，空闲看板与待办角标用 `utils/realtime.js` 的 4 秒活跃、15 秒空闲轮询，或用户手动下拉刷新，不引入 watch。

### 部署与校验

每次修改云函数后执行部署。

```bash
tcb fn deploy api --force --dir miniprogram/cloudfunctions/api \
  --runtime Nodejs24.11 --install-dependency false -e whoismvp-d5gv7x9b78f2ed337
```

依赖在本地函数目录安装后随代码上传。运行时必须是 `Nodejs24.11`。批量测试数据由 `scripts/qa-seed` 云函数通过 `tcb fn invoke` 写入，每条记录带有批次 `qaTag`。`api` 与 `login` 不读写 `qaTag`。新增集合的 QA 数据需要扩展 `qa-seed`，并按同一批次 `qaTag` 打标与清理。

每次改动后运行 `bash scripts/check.sh`，检查 JS 语法、页面四件套与 WXML 标签平衡。小程序开发版通过 `npm run upload` 上传，体验版由管理员在微信公众平台手动选取，见 `docs/agents/cloud-ops.md`。

## 交付阶段与验收

### 阶段一 角色与公告

实现 `roles` 集合、能力位、运营人员管理入口、公告集合与首页公告模块。

验收条件如下。`bash scripts/check.sh` 通过。`tcb fn deploy` 后，annilq 登录可见「管理后台」并成功发布 4 条公告，球员首页统计上方出现喇叭 icon 与最新 3 条标题上下翻动，点击标题进详情，点击「全部」进列表，无公告时模块不显示。非运营人员调用 `createAnnouncement` 返回 `NOT_OPERATOR`。`listFeedbacks` 行为保持不变。

### 阶段二 场馆与场地资料

实现入驻申请与审批、场馆表单、位置与坐标、照片上传、运营时间、首个场地与场地增删编辑、场馆审核与重提、已上线资料变更的 `pendingUpdate` 审核、编号与入口视角、运营者停用与场馆转交。

验收条件如下。场地运营者提交申请并由运营人员审批后，个人抽屉显示「我的场馆」。创建场馆后 `venues` 与首条 `courts` 同时落库，`location.address`、`latitude`、`longitude`、`photoIds`、`openRules`、`notices`、`courtLabelStyle`、`entranceNote` 均有值，新建场馆的 `courtLabelStyle` 为 `number`，首个场地 `code` 为 `1`、`name` 为「1号场」。新增场地按入口视角顺序自动建议下一个编号，`physicalLabel` 与 `code` 不同时预约展示预览显示配对文案。待审核场馆对球员不可见，审核通过后可见。已上线场馆修改照片后，`pendingUpdate` 有值而球员端仍看到旧照片，运营人员通过后新照片生效且 `pendingUpdate` 被清除，拒绝时旧照片不变。场地运营者无法编辑未绑定到自己 `venueIds` 的场馆。

### 阶段二·五 球场列表、球员提交与收费认领

实现第三个底部 tab、附近与所有两个列表、球员提交场馆与防重、运营人员审核与修改、收费场馆认领。

验收条件如下。三个 tab 均正常切换，球场列表按距离升序、默认 5 公里，半径可切到 20 / 50 / 100 公里；拒绝定位授权时页面给出「在地图上选择位置」入口，选点后正常出结果，坐标非法的请求返回 `BAD_LOCATION`。列表只渲染名字、地址、距离与缩略图，不显示「待认领」，认领状态只在详情页可见。球员提交 1 张照片、地图选点坐标与是否收费后防重生效，100 米内或 3 公里内名称相似度不低于 0.8 时返回 `DUPLICATE_VENUE` 并带回疑似场馆。审核通过前不出现在列表，通过后出现；运营人员可直接修改字段后通过。仅 `active`、`isPaid: true`、`unclaimed` 的场馆可被 `active` 场地运营者认领，认领成功后 `venueIds` 增加且并发第二次认领返回 `VENUE_NOT_CLAIMABLE`；免费场馆不可认领。认领后可编辑场馆信息与补场地，复用 `pendingUpdate` 与场地管理。

### 阶段二·六 创建球局选择场馆

实现创建球局弹窗与球局详情的场馆选择、关联展示与切换。

验收条件如下。创建球局时选择 `active` 场馆后，`sessions` 写入 `venueId` 且 `location` 为场馆名字；选择手填地点时 `venueId` 被清除且 `location` 沿用 40 字校验。球局详情展示场馆卡片、地址、入口视角说明、联系方式与导航入口，可点进场馆详情。首次建队前可切换场馆或手填地点。场馆下架后历史球局仍显示写入时的 `location`。本阶段不占用 `venue_slots`，也不校验球局时间与运营时间是否匹配。

### 阶段三 申请制预约

实现时段生成、空闲看板、联系方式展示、预约申请、运营者确认与拒绝、站内角标、到期失效、取消、锁场与解锁、预约列表。

验收条件如下。按 08:00 至 22:00 的运营时间生成 14 个时段，结束时间为 21:30 时只生成到 20:00 至 21:00。球员提交申请后 `venue_slots` 仍为 `open`，「我的场馆」待确认角标加 1。运营者确认后时段变为 `reserved`，此时另一球员申请同一时段并在运营者确认时收到 `SLOT_TAKEN`，已占用时段回滚，申请单仍为 `applied`。拒绝时缺少原因返回 `REJECT_REASON_REQUIRED`，填写后申请单为 `rejected` 且时段未变。确认后开始时间前申请人可取消，时段恢复 `open` 且写入 `admin_logs`。超过开始时间的 `applied` 申请显示为 `expired`。所有已登录球员在场馆详情可见联系人、联系电话与联系微信，对 `reserved` 时段只看到「已约」。已有预约的场地修改 `code` 返回 `COURT_NUMBER_LOCKED`。重复调用时段生成不产生重复文档。

### 阶段四 球局联动，暂缓

本阶段不在首期实施。目标是把 `createSession` 与 `venue_reservations` 打通，建球局时关联 `venueId` 与 `reservationId`，改期或取消球局时自动释放时段。历史球局保留自由文本 `location`，不迁移已有数据。

## 不在本次范围

在线支付、押金、退款、扫码核销、订单二维码、Excel 导出、独立 Web 后台、订阅消息强制送达、运营者代约、社区邀请确认、自定义数据库索引、球局与预约自动绑定。以上能力需要时另立需求文档，支付相关字段已在 `venue_reservations` 中预留标量位置。

## 默认规则

以下规则可直接实施，运营人员可按运营需要调整。

- 新场馆需要运营人员审核后上线，拒绝后可修改重提。
- 已上线场馆修改展示类资料需重新审核，审核期间继续展示旧资料。
- 预约提交后不改变时段状态，由运营者联系申请人后确认或拒绝。
- 不设预约数量上限，同一球员对同一时段不可重复提交 `applied` 申请。
- 拒绝申请必须填写原因，确认后开始时间前申请人可自行取消并释放时段。
- 超过时段开始时间的申请自动失效，不设提交后的固定时限，也不需要定时任务。
- 场地运营者可以取消自己场馆的预约，取消写入 `admin_logs`。
- 场馆照片上限为 5 张，球员提交时固定 1 张，每个场馆场地上限为 20 个。
- 场馆位置只按 GCJ-02 坐标表达，不保存省市区；客户端不再加载行政区划配置。
- 附近范围默认 5 公里、上限 100 公里，防重阈值为坐标 100 米或 3 公里内名称相似度不低于 0.8。
- 是否收费由提交人勾选，运营人员审核时可纠正；仅收费场馆允许场地运营者认领。
- 创建球局时选择场馆只做关联展示，不自动占用时段，不校验运营时间。
- 时段生成范围为当日及后续 7 天。
- 编号风格默认数字 1、2、3、4，首个场地按入口视角顺序自动编号，已有预约的场地不自动回收编号。

## 附录 A. 术语与文档变更

`GLOSSARY.md` 需要把「运营人员」定义从「可查看全部意见反馈的人员」扩展为「拥有系统全部管理权限的人员」，并新增「场馆」「场地」「场地编号」「实际场地编号」「入口视角」「场地运营者」「场地预约申请」「系统公告」「运营时间」九条术语。「管理员」继续保持为避免用词。原「场地预约」改为「场地预约申请」，避免与确认后的占用混淆。

`PRODUCT.md` 需要更新用户列表、能力清单与实现约束，反映两种管理角色、七个新集合、位置与照片能力，并删除「运营人员白名单硬编码」的未决描述，改为说明运营人员自举与场地运营者角色表。

新增四条 ADR。ADR 0011 记录两角色权限模型与自举兜底。ADR 0012 记录场馆与场地层级、1 小时时段三态与条件更新占位规则。ADR 0013 记录申请制预约状态机与已上线场馆资料的 `pendingUpdate` 重审模型。ADR 0014 记录球员提交场馆、防重与收费场馆认领，并说明审核只保留自动拦截与运营审核两层。

`docs/agents/issue-tracker.md` 规定规格与工单发布在 GitHub Issues `annilq/mvp`。本文作为本地开发需求文档，实施前可按该文档的规则拆成规格与实施票发布到仓库。

## 附录 B. 关键设计决定

| 决定 | 原因 | 替代方案 |
| --- | --- | --- |
| 只保留运营人员与场地运营者两种角色 | 审批权限与日常运营权限可以完全分离，无需中间层 | 增加普通运营人员层，导致权限矩阵和审批链路变长 |
| 场馆与场地分成两个集合 | 一个场馆有多个可独立排期的场地，继承与覆盖规则清晰 | 把场地数组嵌在场馆文档内，更新单个场地要覆盖整个数组 |
| 时段粒度固定 1 小时 | 贴合篮球约球整场租场习惯，界面和查询量都更轻 | 沿用 SmartSportV 的 30 分钟粒度，产生更多时段文档 |
| 数据库只存三态，闭馆与过期推导 | 减少状态同步分支，规则变更不留下过期时段 | 把 closed 与 past 落库，需要额外的状态刷新任务 |
| 申请提交不改变时段状态 | 运营者不及时更新场地状态时，空闲表仍准确；去掉 `pending` 锁、超时释放与滥用锁死三处复杂度 | 提交即锁 `pending` 并加超时释放与数量上限 |
| 确认时做原子条件更新 | 协商窗口内仍可能有人申请同一时段，确认即校验真实可用性 | 申请时占位，靠定时器回收未确认占用 |
| 去掉运营者代约 | 线下电话预约用锁场即可处理，不引入第二套写入路径与字段 | 保留 `proxyReserveSlots` 与代约来源字段 |
| 已上线场馆用 `pendingUpdate` 暂存变更 | 重新审核期间球员仍看到旧资料，不出现场馆闪烁下架 | 编辑即回到 `pending`，审核期间对球员不可见 |
| 待审核场馆才对球员可见 | 运营人员可以拦截照片、位置与联系方式不完整的场馆 | 场地运营者创建后立即上线，需要事后下架 |
| 照片复用 `avatars` 桶 | 现有存储 RLS 已就绪，避免新建桶与重配策略 | 新建 `venue-photos` 桶并配置独立 RLS |
| 单一 `api` 云函数内按域拆模块 | 沿用现有调用入口与鉴权壳，降低部署面 | 新增多个云函数，增加部署与鉴权重复代码 |
| 支付字段先写固定标量 | 未来接入支付时无需迁移集合，也不产生 pgdoc 的 null 类型问题 | 预留支付对象占位，违反 pgdoc 的字段类型约束 |
| 系统编号 `code` 与展示名称 `name`、现场标牌 `physicalLabel` 分开 | 运营者能保留「1号场（近南门）」这类描述，同时让预约核对始终对准唯一编号 | 把编号写死在名称里，改名或改编号时容易对不上 |
| 已有预约时锁定编号修改 | 防止球员按旧编号到场后找错场地 | 允许随时重排编号，接受现场标牌与预约不一致的风险 |
| 订阅消息为可选增强 | 长期订阅不对本项目类目开放，一次性订阅需要运营者授权额度 | 把消息送达作为确认流程的硬性前提 |
| 「球场」与「场馆」共用模型和集合 | 同一物理场馆不能存两份，认领与预约只需指向同一 `venueId` | 为附近球场另建集合，再同步认领与预约 |
| 审核只保留自动拦截与运营审核两层 | 社区确认由提交人自邀，openid 无法证明独立，且运营人员仍承担最终责任 | 邀请 3 人确认即自动通过 |
| 收费场馆认领用条件更新原子占位 | 同一场馆可能被多名场地运营者同时认领 | 先读后写并直接更新，接受并发覆盖 |
| 创建球局选场馆只做关联展示 | 不占用时段就不必引入球局改期与取消时的释放联动，也不影响现有建局流程 | 选场馆即自动占位，需同步改造改期、取消与时段冲突处理 |

## 附录 C. 风险

| 风险 | 应对 |
| --- | --- |
| 微信位置接口需要在公众平台声明并审核，用户也可能拒绝授权 | 在 `app.json` 声明 `requiredPrivateInfos`，补充隐私说明，提供手工地址兜底 |
| 联系方式向全部已登录球员公开，可能带来骚扰 | 由运营人员在审核时核对，电话与微信至少填一项，允许只填微信 |
| 协商窗口内时段未锁，两名球员可能申请同一时段 | 确认时条件更新返回 `SLOT_TAKEN` 并回滚，运营者手动拒绝冲突申请 |
| 申请单长期堆积在待办列表 | 超过时段开始时间自动标记 `expired`，不占用时段 |
| `pendingUpdate` 长期待审导致旧资料一直保留 | 管理后台待审核列表展示角标，运营人员处理 |
| pgdoc 无自定义索引，数据量增长后查询变慢 | 用场馆、场地、日期做精确过滤，限制单日 480 条与列表 1000 条上限 |
| 多时段确认与并发抢场产生部分占用 | 条件更新加 `reservationId` 回滚，重复确认收敛到同一状态 |
| 照片上传后接口失败留下孤儿文件 | 客户端在失败路径删除已上传的 fileID |
| 场地运营者下架或改期后旧时段仍显示可约 | 禁用场地时不生成新时段，运营者通过锁场处理已有时段 |
| 实际场地编号与系统编号不一致导致球员找错场地 | 运营者填写 `physicalLabel`、`entranceNote` 与可选示意图，预约页显示配对文案，调整编号前检查已有预约 |
| 球员提交量增长导致运营审核压力大 | 云函数先做防重与字段内容自动拦截，运营人员审核列表只处理通过自动拦截的提交 |
| 改名或坐标偏移绕过防重 | 坐标 100 米与 3 公里内名称相似度 0.8 双阈值取并集，审核时运营人员可核对并拒绝 |
| 定位授权被拒导致附近列表不可用 | 提示用户在地图上选一个查询中心，坐标缓存复用，不阻塞页面 |
| 存量场馆缺坐标而在列表中消失 | 坐标改为必填，运营人员在 `admin/venue-edit` 补选点后再上线 |
