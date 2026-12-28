# 验收 rubric — #10246 宠物寄养店「寄养订单与每日照护」模块（Electron 桌面端 · 功能开发）

> 每条为**是/否**判定：全部为「是」= 通过；任一「否」= 不通过。「自动检查」列给出独立 verifier 检查 id（`verifier/report.json` / `verifier/initial-report.json` 逐项 `ok`）。

- 条目总数：**37**（视觉 6、功能 14、定量 8、回归与安全 6、交互与性能 3）
- 基线：initial **23/64**（R00–R20 + S01 + S02 通过；B01–B30、C01–C10、S03 失败）；reference **64/64**。
- 题包自检：`python tools/check_package.py --no-write` → `4/4 parts present` + `manifest: ok`。


## 视觉

| ID | 达标条件（是/否） | 判定方法 | 证据 | 自动检查 |
|---|---|---|---|---|
| V01 | 界面含 7 个导航视图（总览/宠物档案/笼位管理/寄养订单/每日照护/占用看板/月报表），初始仅总览可见，切换后对应 section 取消 hidden 且互斥。 | jsdom 黑盒：读取 #nav button[data-view] 与 #view-<name>；点击切换后检查 hidden/active class。 | verifier/report.json C06, S02, C10 | C06 |
| V02 | 订单列表每行有状态徽标（已预订/入住中/已离店/已取消），文案与 tr[data-status] 一致；不同状态行显示对应操作按钮（reserved：办理入住/取消；checked_in：结算预览/离店结算；checked_out/cancelled：无写操作）。 | jsdom：C10 走查 reserved→checked_in→checked_out 行状态与按钮；静态检查 renderer/app.js 中 STATUS_LABEL 与 data-action。 | verifier/report.json C10；verifier/evidence/electron-ui/electron-ui-reference.json（steps） | C10 |
| V03 | 结算预览区（#settle-preview）在点击「结算预览」后显示：标题、完整文本小票（发票号/订单/宠物/笼位/入住离店/天数/基础费/折扣/附加服务/合计应付）与合计行；初始为 hidden。 | jsdom：C10 点击 preview-settlement 后断言 #settle-preview 非 hidden、#settle-preview-text 含『宠物寄养离店结算单』与发票号、#settle-preview-total 含『合计应付』。 | verifier/report.json C10 | C10 |
| V04 | 每日照护列表行显示记录号、订单、日期、照护人、餐食（早/午/晚）、遛弯、清洁、用药、体重、异常徽标与备注；异常行 data-abnormal=1 且有『异常』标签。 | jsdom：C10 保存一条 abnormal=true 的照护记录后断言 #care-list tr[data-care-id=CARE-0001] 的 data-abnormal=1、含照护人 小张；renderer 渲染模板静态核对。 | verifier/report.json C10 | C10 |
| V05 | 占用看板以三种可区分状态渲染笼位格：data-status=occupied（占用，绿色系）/cleaning（清洁中，黄色系）/free（空闲）；并显示 占用/清洁中/空闲/启用笼位/占用率 5 张统计卡。 | jsdom：C10 断言 .board-cell[data-cage-code=A-01][data-status=occupied]；B10/B11/B12 校验状态语义；真实截图见 verifier/evidence/electron-ui-reference 截图。 | verifier/report.json B10–B12, C10；verifier/evidence/electron-ui/*.png | C10 |
| V06 | 真实 Electron 窗口能开出并渲染中文界面（无乱码/白屏）：冒烟截图 PNG > 10KB 且非纯色；真实交互截图含首屏与操作后画面。 | npm run smoke（capturePage 截图）；W1 Playwright _electron 真实交互测试截图（page.screenshot）。 | logs/smoke-initial.png, logs/smoke-reference.png；logs/electron-ui.log；verifier/evidence/electron-ui/*.png | S01 |

## 功能

| ID | 达标条件（是/否） | 判定方法 | 证据 | 自动检查 |
|---|---|---|---|---|
| F01 | orders:checkIn 仅把 reserved 订单流转为 checked_in（写 checkedInAt）；重复入住返回 ORDER_STATE_INVALID。 | verifier B01：invoke orders:checkIn 后断言 status/checkedInAt/落盘；再次调用断言错误码。 | verifier/report.json B01 | B01 |
| F02 | care:upsert 对同一 (orderId,date) 新建返回 created=true 与默认值；再次调用为合并更新（id 不变、created=false、seq 不增、缺省字段保留旧值）。 | verifier B02/B03：两次 upsert 后逐字段断言 record 与 care.json。 | verifier/report.json B02, B03 | B02 |
| F03 | 照护写入受日期与订单状态约束：date<checkInDate→CARE_DATE_OUT_OF_RANGE；非法日期→INVALID_DATE；reserved/cancelled→ORDER_NOT_CHECKED_IN；checked_out→ORDER_LOCKED（upsert 与 delete 均锁）。 | verifier B04/B05/B06：各状态订单上调用照护通道并断言错误码。 | verifier/report.json B04, B05, B06 | B04 |
| F04 | 照护字段校验：空照护人、体重越界（<0.1 或 >100）、备注>500、药品名>60、非布尔 meals.* 均返回 VALIDATION 且不落盘。 | verifier B07：6 组非法输入逐一断言错误码与 care.json 未创建。 | verifier/report.json B07 | B07 |
| F05 | care:list 支持 orderId/date/abnormal/caregiver/from-to 的 AND 过滤，排序为 date 升序再 id 升序；care:delete 删除后落盘、再次删除 CARE_NOT_FOUND；不存在订单 ORDER_NOT_FOUND。 | verifier B08/B09/B14：多订单多日期记录下逐过滤条件断言 id 顺序与删除/错误码。 | verifier/report.json B08, B09, B14 | B08 |
| F06 | board:occupancy 正确判定 occupied（reserved/checked_in 覆盖日）/cleaning（cleaningOn===date 且未被占用）/free，返回计数（total=active 笼位数）与一位小数 occupancyRatePct；cages:setCleaning 设置/清除清洁日并校验；非法日期 INVALID_DATE。 | verifier B10/B11/B12/B13：构造占用/清洁/停用/取消组合，断言各笼位状态、counts、rate 与错误码。 | verifier/report.json B10–B13 | B10 |
| F07 | orders:previewSettlement 不落盘、不改订单，返回与规格一致的 settlement（3 晚无折扣：days=3、base=26400、discount=0、total=26400、invoiceNo=INV-20260304-001）与 receiptText/receiptCsv。 | verifier B15：preview 后核对字段、票据与非落盘（orders.json 仍 checked_in 无 settlement）。 | verifier/report.json B15 | B15 |
| F08 | 套餐折扣按天数正确分档：6 晚 0%、7 晚 10%（9折）、14 晚 10%、15 晚 15%（85折）、默认 20 晚 15%；折扣额用半进位 floor((base*pct+50)/100)（8775×7→6143，8887×15→19996）。 | verifier B16/B18：五档边界 + 两组半进位构造，独立复算逐项零容差。 | verifier/report.json B16, B18 | B16 |
| F09 | extraServices 校验与排序：未知 code→EXTRA_SERVICE_UNKNOWN；qty 非 1..9 整数/重复 code/非数组→VALIDATION；输出 extras 按 bath→deworm→grooming 顺序且金额=单价×数量。 | verifier B22：6 组非法输入 + 1 组乱序合法输入，断言错误码/排序/合计。 | verifier/report.json B22 | B22 |
| F10 | receiptText 与 receiptCsv 为字节级金标准：三组小票文本（无折扣无附加 / 8 晚 9 折 + 三项附加 / 15 晚 85 折 + 空品种显示 -）与两组 CSV（含附加 / 无附加）完全匹配规格模板；preview 与 settle 票据一致。 | verifier B20/B21：按 TASK.md 模板独立拼期望字符串后严格 === 比较。 | verifier/report.json B20, B21 | B20 |
| F11 | 结算状态与日期校验：reserved/cancelled→ORDER_NOT_CHECKED_IN；非法日期→INVALID_DATE；早于入住→INVALID_RANGE；不存在→ORDER_NOT_FOUND；结算后锁单（checkIn/settle/care upsert/care delete→ORDER_LOCKED，cancel→ORDER_NOT_CANCELLABLE），订单与收入不变、发票号序列 -001/-002 连续。 | verifier B19/B23/B24：逐错误码断言；锁单前后 orders.json 字节一致；月报收入只计一次。 | verifier/report.json B19, B23, B24 | B23 |
| F12 | reminders:list 正确返回逾期未离店（仅 checked_in 且 today>checkOutDate；按逾期天数降序/orderId 升序）与疫苗 7 日内到期（daysLeft 0..7 含端点；按 daysLeft 升序/petId 升序），today 非法/缺失→VALIDATION。 | verifier B25/B26：构造 4 订单（含 reserved/等于离店日/两档逾期）与 6 宠物（0/7/8/-1/null/2 天），断言列表、排序、counts 与错误码。 | verifier/report.json B25, B26 | B25 |
| F13 | orders:importCsv 支持 BOM/CRLF，全合法行按序创建 reserved 订单（k 行/ORD 序列/晚数/日租快照）；坏行（PET_NOT_FOUND/CAGE_NOT_FOUND/CAGE_INACTIVE/INVALID_DATE/INVALID_RANGE/CAGE_BOOKED/PET_BOOKED/IMPORT_BAD_ROW）跳过并按物理行号报告，summary=『成功 k 行，失败 m 行』；空行忽略。 | verifier B27/B28：全合法 3 行；混合 12 行（3 合法 + 8 坏 + 1 空行）逐项断言 created/errors/summary 与落盘。 | verifier/report.json B27, B28 | B27 |
| F14 | reports:monthly 返回结算单数/收入/基础费/折扣/附加分项与 active 笼位占用晚数/当月天数/入住率；reports:monthlyCsv 为字节金标准（表头 + code 升序 + 1 位小数）；month 非法→VALIDATION；无数据月份返回 0 收入与全 0 占用。 | verifier B29/B30：构造取消/早退/跨月/停用笼位组合，独立复算 JSON 字段与 CSV 全文。 | verifier/report.json B29, B30 | B29 |

## 定量

| ID | 达标条件（是/否） | 判定方法 | 证据 | 自动检查 |
|---|---|---|---|---|
| Q01 | 折扣档位金额精确到分：10000 分/晚 × 6 晚=60000；7 晚=63000（折 7000）；14 晚=126000（折 14000）；15 晚=127500（折 22500）；20 晚=170000（折 30000）。 | verifier B16：5 个 actualCheckOutDate 逐项断言 discountPct/discountLabel/discountCents/totalCents。 | verifier/report.json B16 | B16 |
| Q02 | 半进位边界：日租 8775×7 晚 → base=61425、折 6143、合计 55282；日租 8887×15 晚 → base=133305、折 19996、合计 113309（截断实现会得 6142/19995 而失败）。 | verifier B18：独立计算并断言 baseCents/discountCents/totalCents。 | verifier/report.json B18 | B18 |
| Q03 | 32 组「4 种日租（8775/8887/9999/6666）× 8 种天数（1/6/7/8/14/15/20/25）× 3 种附加组合」的 days/base/discount/extras/total 与独立复算零容差，且其中 16 组 settle 与 preview 金额/CSV/小票一致。 | verifier C02：循环 32 组 preview（+16 组 settle）逐字段比对并比对 receiptCsv 字节。 | verifier/report.json C02 | C02 |
| Q04 | 同一实际离店日连续结算发票号为 -001、-002（不跳号）；双击结算第二次 ORDER_LOCKED，月报 settledCount 与 revenueCents 只计一次。 | verifier B19/C03：两次结算两个订单 + 连续两次 settle 同一订单后断言发票号与月报。 | verifier/report.json B19, C03 | B19 |
| Q05 | 看板占用率精确：3 笼 2 占用 → 66.7；2 启用笼 2 占用 → 100；无占用 → 0；14 晚/30 天 → 46.7 等一位小数（round(x*1000)/10）。 | verifier B10/B12/C01：断言 counts 与 occupancyRatePct 精确值。 | verifier/report.json B10, B12, C01 | B10 |
| Q06 | 月报金标准（2026-04）：settledCount=3、revenueCents=179360、baseCents=178400、discountCents=7040、extrasCents=8000；A-01 占 13 晚（43.3%）、B-02 占 3 晚（10.0%）、C-03 占 0 晚（0.0%），停用笼位不出现。 | verifier B29：独立复算结算与交集晚数并逐字段断言。 | verifier/report.json B29 | B29 |
| Q07 | monthlyCsv 与 receiptCsv 为字节级金标准：LF、无 BOM、末尾换行、表头/列序/数值格式完全一致（如 `A-01,标准间,13,30,43.3`、`合计,,,95360`）。 | verifier B21/B30：独立拼期望字符串后严格 === 比较。 | verifier/report.json B21, B30 | B30 |
| Q08 | 跨年/跨月与早退：2026-12 结算 1 单 6600 分、A-01 占 6 晚（19.4%）、B-02 占 1 晚（3.2%）；2027-01 结算 1 单 60000 分、A-01 占 2 晚（6.5%）、B-02 占 0 晚（0.0%）。 | verifier C08：构造 2026-12-28~2027-01-05 早退 01-03 等 4 单，独立复算两个月报表。 | verifier/report.json C08 | C08 |

## 回归与安全

| ID | 达标条件（是/否） | 判定方法 | 证据 | 自动检查 |
|---|---|---|---|---|
| R01 | tests/legacy/behaviors.test.js 与 tests/harness/boot.cjs 与包内 goldens 逐字节一致（未被篡改/弱化）。 | verifier R00：sha256 比对。 | verifier/report.json R00 | R00 |
| R02 | 既有 20 项行为测试 L01–L20 在目标 workspace 上 `npm test` 全部通过（20 pass / 0 fail）。 | verifier R01–R20：解析 `npm test` TAP 输出逐项判定。 | verifier/report.json R01–R20 | R01 |
| R03 | 真实 Electron `npm run smoke` 退出码 0、截屏 PNG > 10KB、consoleErrors=0（initial 与 reference 均通过）。 | verifier S01：子进程运行 `npm run smoke` 并检查输出行。 | verifier/report.json S01；logs/smoke-*.log/.png | S01 |
| R04 | 安全桥接：renderer/app.js 无 `require(`；window.petShop 只暴露 invoke/listChannels（24 通道），无 ipcRenderer/fs；jsdom 启动零 console 错误。 | verifier C06：运行时读取 exposed 键、listChannels 长度、静态扫描源码、收集 consoleErrors。 | verifier/report.json C06 | C06 |
| R05 | data 文件写入全部原子：只写 `*.tmp` 后 rename 覆盖（无直接写 `*.json`），覆盖前复制 `*.bak`；care.json/orders.json 损坏后重启回退 `.bak` 并修复主文件。 | verifier C07：fs 侦察日志断言 op/path，随后写坏两个文件重启并断言数据恢复。 | verifier/report.json C07 | C07 |
| R06 | 同 userDataDir 重启后 pets/cages/orders/care 与各 seq 全保留；重启后新建 id 延续（PET-0002/CAGE-002/ORD-0002/CARE-0003），发票号延续 -002。 | verifier C05：两次 launch 同一目录，断言数据/新 id/发票号/月报。 | verifier/report.json C05 | C05 |

## 交互与性能

| ID | 达标条件（是/否） | 判定方法 | 证据 | 自动检查 |
|---|---|---|---|---|
| I01 | 性能预算：200 次 care:upsert + 30 次 reports:monthly（5 笼位）+ 50 次 orders:list 在 jsdom 内总耗时 < 4000ms 且全部返回 ok。 | verifier S03：计时循环并断言成功次数与总耗时。 | verifier/report.json S03 | S03 |
| I02 | 新增模块 UI 全流程在 jsdom DOM 中可走通：订单办理入住 → 照护表单保存 → 看板显示占用 → 结算预览/确认 → 月报加载/导出 CSV，全程零 console 错误。 | verifier C10：模拟点击/填表/提交并等待 DOM 更新，逐步断言。 | verifier/report.json C10 | C10 |
| I03 | jsdom 黑盒启动零 console 错误；旧版四视图（总览/宠物/笼位/订单）导航按钮存在且点击后仅对应视图可见。 | verifier S02：逐视图点击并断言 hidden/active 与 consoleErrors。 | verifier/report.json S02 | S02 |

## 判定与证据索引

- 自动判分：`python verifier/run_verifier.py --target solution/reference --out verifier/report.json`（64/64）与 `--target task/initial`（23/64）。
- 判别：`python verifier/check_discrimination.py` → `verifier/discrimination-report.json`（ALT 64/64 PASS；S1–S8 各自 must_fail 命中）。
- 真实运行：`logs/smoke-initial.log` / `logs/smoke-reference.log`（`smoke: exit=0 … consoleErrors=0`）与 `logs/smoke-*.png`；`logs/electron-ui.log` + `verifier/evidence/electron-ui/*.{json,png}`（真实 Electron 交互）。
- 复现：`logs/clean-repro.log`（全新拷贝 → npm ci → npm test ×2 → verifier 64/64 → check_package 4/4 + manifest ok）。
