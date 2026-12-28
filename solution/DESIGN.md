# DESIGN.md — 参考解设计说明（#10246 宠物寄养店「寄养订单与每日照护」模块）

## 1. 目标与边界

在既有「宠物寄养店台账」（宠物档案 / 笼位管理 / 寄养订单创建与取消）上，按三轮评审反馈实现新模块，并保持既有 20 项行为测试零回归：
- 第 1 轮：办理入住 + 每日照护打卡 + 笼位占用看板 + 清洁日；
- 第 2 轮：离店结算（按天计费、套餐折扣整数分半进位、附加服务、锁单、发票号）+ 文本小票 / CSV 小票；
- 第 3 轮：提醒（逾期未离店 + 疫苗 7 日内到期）+ 批量导入预约 CSV（坏行跳过 + 明细 + 中文汇总）+ 月统计报表（JSON + CSV）+ 新增界面。

设计原则：**对外契约零改动**（`shared/ipc-contract.js`、`preload.js` 与 initial 逐字节相同；`tests/legacy/behaviors.test.js`、`tests/harness/boot.cjs` 逐字节冻结）；全部状态变更走同一 `store.save()` 原子写路径；所有金额/计数用整数分与纯函数计算，保证判分器可独立复算。

## 2. 代码结构（reference 相对 initial 的增量）

| 文件 | 类型 | 职责 |
|---|---|---|
| `main/domain/care.js` | 新增 | `upsertCare`（(orderId,date) 合并 upsert：默认值/校验/锁单/状态机）、`deleteCare`、`listCare`（AND 过滤 + 排序） |
| `main/domain/board.js` | 新增 | `occupancy`：按日期判定 occupied/cleaning/free、计数（total=active 数）、占用率 `round(occupied/total*1000)/10` |
| `main/domain/billing.js` | 新增 | `normalizeExtras`（code/qty/重复/目录顺序）、`computeSettlement`（天数/基础费/折扣/附加/合计/发票号）、`buildReceiptText`、`buildReceiptCsv`、`previewSettlement`、`settleOrder`（落盘+锁单） |
| `main/domain/reminders.js` | 新增 | `listReminders`：overdue（checked_in 且 today>checkOutDate，按逾期天数降序/orderId 升序）、vaccineDue（0..7 天，按 daysLeft 升序/petId 升序） |
| `main/domain/importCsv.js` | 新增 | `importOrdersCsv`：BOM/CRLF、表头严格校验、空行忽略、物理行号、按序校验、批内+既有重叠、逐行创建 reserved 订单、错误汇总与 `成功 k 行，失败 m 行` |
| `main/domain/reports.js` | 新增 | `monthly`（`YYYY-MM` 校验、按 `actualCheckOutDate` 归属收入、active 笼位按 code、交集晚数、一位小数占用率）、`monthlyCsv`（表头 + `toFixed(1)`） |
| `main/domain/cages.js` | 修改 | `setCleaning`（null/合法日期校验；更新 cleaningOn/updatedAt；落盘） |
| `main/domain/orders.js` | 修改 | `checkInOrder`（reserved→checked_in；checked_out→ORDER_LOCKED；其它→ORDER_STATE_INVALID） |
| `main/ipc/register.js` | 修改 | 注册表从 12 通道扩到 24 通道（统一 try/catch → `ok`/`fail` 信封） |
| `renderer/index.html` / `renderer/app.js` | 修改 | 新增 `care`/`board`/`reports` 三视图与导航、订单行「办理入住 / 结算预览 / 离店结算」按钮、`#settle-preview`、提醒角标 `#reminder-badges` 与总览提醒；仍只经 `window.petShop.invoke`，无 `require(` |
| `package.json` | 修改 | 版本 1.4.0 → 1.0.0（参考解）、description 更新；依赖/脚本/main 不变 |

`store.js`、`window-manager.js`、`main.js`、`preload.js`、`shared/ipc-contract.js`、`tests/**`、`scripts/smoke.js` 未改动（`preload/contract/tests` 逐字节相同）。

## 3. 关键实现说明

### 3.1 统一信封与错误
- 每个 handler：`try { return ok(fn(payload)) } catch (e) { if (e.code) return fail(e.code, e.message, e.details); return fail('INTERNAL', ...) }`；跨桥永不抛异常。
- `AppError(code, message, details)`（`main/domain/common.js`）携带契约错误码。
- 校验顺序严格按 TASK.md：例如 `orders:create` 为 PET→CAGE→INACTIVE→DATE→RANGE→CAGE_BOOKED→PET_BOOKED；`orders:settle` 为 ORDER_NOT_FOUND→ORDER_LOCKED/ORDER_NOT_CHECKED_IN→日期→extras→计算。

### 3.2 照护 upsert 的合并语义
`care:upsert` 对同一 `(orderId,date)` 是“合并更新”：`caregiver` 必填并覆盖；`meals` 按子键合并（未给出保留旧值）；`medication` 按子键合并；`walk/cleaning/abnormal/weightKg/note` 未给出（`undefined`）时保留旧值、首次创建用默认值（`false/null/''`）；`note: ''` 显式给出可清空。`id/orderId/date/recordedAt` 不变，`updatedAt` 刷新；`seq` 仅在新建时 +1。

### 3.3 结算与折扣（整数分）
```js
days = Math.max(1, diffDays(order.checkInDate, actualCheckOutDate));
baseCents = order.dailyRateCents * days;
rule = DISCOUNT_RULES.find(r => days >= r.minNights);      // 15→15%('85折')，7→10%('9折')，降序匹配
discountCents = rule ? Math.floor((baseCents * rule.pct + 50) / 100) : 0;   // 半进位：1234.5 → 1235
extras[i] = { code, name, unitCents, qty, amountCents: unitCents * qty }     // 输出按 SERVICE_ORDER 排序
totalCents = baseCents - discountCents + extrasTotalCents;
invoiceNo = 'INV-' + actualCheckOutDate.replace(/-/g,'') + '-' + String(settledCountAfter).padStart(3,'0');
```
- 日租用订单快照 `order.dailyRateCents`（建单后改笼位价不影响）。`previewSettlement` 与 `settleOrder` 共用 `prepare()`（同样的校验/计算/发票号预测），`preview` 不落盘且 `settledAt=null`；`settle` 写入 `order.settlement`、`status='checked_out'`、`settledAt=nowIso()` 并 `store.save('orders')`。
- **锁单**：`checked_out` 后 `checkIn/settle/preview/care:upsert/care:delete → ORDER_LOCKED`；`cancel → ORDER_NOT_CANCELLABLE`；重复 `settle` 直接失败，因此收入只计一次、`invoiceNo` 不跳号（序列按结算后 `checked_out` 总数）。
- `receiptText` / `receiptCsv` 均为纯函数（输入 `order/pet/cage/settlement`），格式见 TASK.md；金额格式化 `formatYuan(c) = '¥' + (c/100).toFixed(2)`。

### 3.4 看板与提醒
- 看板占用：`status ∈ {reserved, checked_in}` 且 `checkInDate <= date < checkOutDate`（半开区间）；`checked_out` 释放看板占用（不再计入），`cancelled` 不计；占用优先于 `cleaningOn` 清洁日；`counts.total` 为 active 笼位数，`free/cleaning/occupied` 为全部列出笼位的最终状态计数。
- 提醒纯查询、不落盘：`overdue` 仅 `checked_in`（`reserved` 未入住不算；`today == checkOutDate` 不算）；`vaccineDue` 天数为闭区间 `[0,7]`。

### 3.5 CSV 导入
- 不引入 CSV 库：按行 `split(/\r?\n/)`、按逗号 `split(',')` 并 trim；表头严格等于 `IMPORT_CSV_HEADER_LINE`（先剥离 BOM）；数据行 `row = 物理行号（1 起）`；空行跳过不计数。
- 逐行校验按 TASK.md 顺序，错误码写入 `errors[{row, code, message}]`；已接受行以“临时订单对象”参与本批后续行的重叠判断（`occupiedRange` 复用 `orders.js`），同时 `orders.seq` 递增并最终 `store.save('orders')`。

### 3.6 月报
- 收入按 `settlement.actualCheckOutDate.slice(0,7) === month`（早退归属实际离店月；跨月订单只进实际离店月）。
- 笼位占用：对每个 active 笼位、每个未取消订单取 `[checkInDate, end)`（`checked_out` 用 `actualCheckOutDate`，其它用 `checkOutDate`），遍历当月每一天计数；`occupancyRatePct = Math.round(occupiedNights / daysInMonth * 1000) / 10`；CSV 用 `toFixed(1)`。
- `daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate()`（含闰年/跨年）。

### 3.7 渲染器
- 纯原生 DOM + 事件委托；`refreshAll()` 并行加载 `dashboard:summary/pets:list/cages:list/orders:list/reminders:list` 后渲染；`refreshers` 按当前视图加载 `care:list`/`board:occupancy`/`reports:monthly`。
- 结算预览点击调用 `orders:previewSettlement` 渲染 `#settle-preview-text`（原文）与 `#settle-preview-total`；确认结算调用 `orders:settle` 后刷新订单列表并保留预览。
- 新增视图 DOM 结构完全按 TASK.md §3 第 3 轮 (5)（`data-*` 钩子供 C06/C10 的 DOM 断言）。

## 4. 安全与健壮性

- `contextIsolation:true / nodeIntegration:false / preload`；`preload.js` 仅暴露 `{invoke, listChannels}`，通道白名单来自冻结契约；renderer 源码无 `require(`（C06 静态+运行时断言）。
- 所有写路径经 `store.save()`：`*.tmp` → 覆盖前复制 `*.bak` → `rename`；`prepare()` 读坏 JSON 时回退 `.bak` 并修复主文件（C07 用 fs 侦察日志与真实损坏文件双向验证）。

## 5. verifier 与判别设计（配套 `verifier/`）

- **B01–B30** 新功能金标准：期望值在 `verifier/harness/checks.cjs` 内按 TASK.md 规格独立实现（`specSettlement`/`specReceipt`/`specCsv`/交集天数循环等），不 import 被测代码。
- **C01–C10** 正确性/边界/安全/跨模块：全链路、32 组费率×天数×附加矩阵、双击结算幂等、早退重订、重启 seq 延续、安全/7 视图契约、原子写与 `.bak`、跨年月报、批内重复与重复导入、新增 UI 流程。
- **R00–R20** 既有回归：golden 字节比对 + `npm test` TAP 逐项解析。
- **S01–S03** 真实 Electron 冒烟、jsdom 旧视图、性能预算（200 次 `care:upsert` + 30 次 `reports:monthly` + 50 次 `orders:list` < 4000ms）。
- **判别**：`verifier/variants/` 放 `ALT-flat-service`（第二套正确实现：单文件服务 + 不同 CSV/舍入/事件绑定，必须 64/64）与 `S1..S8` 八类偷懒变体（各带 `must_fail`/`must_pass`），由 `check_discrimination.py` 实测判定。
