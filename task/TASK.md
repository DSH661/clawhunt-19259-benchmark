# #10246 宠物寄养店「寄养订单与每日照护」模块（Electron 桌面端 · 功能开发）

> 本目录是 `task/`：**任务说明（本文件）+ 文档（`docs/`）+ 初始 workspace（`initial/`）**。
> 参考解与 verifier 由评测方持有；你只需要在 `initial/` 的副本上完成开发。

## 0. 一句话

在既有的 Electron 31 + Node 22 桌面应用 **「宠物寄养店台账」**（已有宠物档案、笼位管理、寄养订单创建/取消；主进程—preload—renderer 分层；JSON 数据目录存储；20 项既有行为测试全绿）上，按下面的 **三轮评审反馈** 开发新模块 **「寄养订单与每日照护」**，并保持既有行为零回归。

- 初始状态：`npm test` → **20 pass**；`npm start` / `npm run smoke` 可启动（真实 Electron 开窗、console 零错误）；新模块 12 个 IPC 通道**未注册 handler**，preload 返回 `{ ok:false, error:{ code:'NOT_IMPLEMENTED' } }`。
- 完成标准：既有 20 项测试仍全绿（且 `tests/legacy/behaviors.test.js`、`tests/harness/boot.cjs` **逐字节不改**）；三轮反馈的新功能全部按本文件规格实现；独立 verifier 的 64 项检查全部通过（初始为 23/64）。

## 1. 环境与运行

- 运行时：Node 22（LTS）、Electron **31.7.7**、jsdom **24.1.3**（仅测试用），均已写入 `package.json` / `package-lock.json`；`.npmrc` 已配置 `electron_mirror=https://npmmirror.com/mirrors/electron/`（GitHub Releases 不可达时可用）。
- 无数据库、无账号、无外部网络服务；数据全部存于 Electron `app.getPath('userData')/data/` 下的 JSON 文件（日志/无服务器/无 Docker）。
- 命令（在 workspace 根目录执行）：
  - `npm ci`（或 `npm install`；若 Electron 二进制未装上：`node node_modules/electron/install.js`）
  - `npm test` → `node --test tests/legacy/behaviors.test.js`（20 项既有行为测试）
  - `npm start` → `electron .`（真实桌面窗口）
  - `npm run smoke` → `node scripts/smoke.js`（真实 Electron 冒烟：`PETSHOP_SMOKE=1` 启动、`capturePage` 截图、统计 console 错误；输出 `smoke: exit=0 ... consoleErrors=0`）
- 环境变量：`PETSHOP_USER_DATA=<dir>` 可覆盖 `app.getPath('userData')`（配合 `python tools/gen_seed.py --write-userdata <dir>` 生成的种子数据探索界面）。

## 2. 既有系统（initial 已实现，必须保持零回归）

### 2.1 架构与文件
- `main.js`：装配入口（`app.whenReady` → `createStore({userDataDir})` → `createWindowManager` → `createPetShopIpc({store, windows}).register()`；`PETSHOP_SMOKE=1` 时走冒烟截图）。
- `preload.js`：唯一桥接——`contextBridge.exposeInMainWorld('petShop', { invoke, listChannels })`。**只允许调用 `shared/ipc-contract.js` 的 `ALL_CHANNELS`（24 个）**；未知通道或不可序列化参数直接返回 `VALIDATION` 信封；`ipcRenderer.invoke` 因“无 handler”被拒时映射为 `{ ok:false, error:{ code:'NOT_IMPLEMENTED' } }`。**不得**暴露 `ipcRenderer` / `require` / `fs` / `process`。
- `shared/ipc-contract.js`（**冻结，不得修改通道名/错误码/常量**）：`CHANNELS`、`LEGACY_CHANNELS`(12)、`NEW_CHANNELS`(12)、`ALL_CHANNELS`(24)、`ERROR_CODES`、`SPECIES=['dog','cat','other']`、`CAGE_TYPES=['标准间','豪华间','猫别墅']`、`ORDER_STATUS`、`SERVICE_CATALOG`（bath 洗澡 8000 分 / deworm 驱虫 6000 分 / grooming 美容 12000 分）、`SERVICE_ORDER=['bath','deworm','grooming']`、`DISCOUNT_RULES=[{minNights:15,pct:15,label:'85折'},{minNights:7,pct:10,label:'9折'}]`、`IMPORT_CSV_HEADER_LINE='petName,ownerPhone,cageCode,checkInDate,checkOutDate'`、`ok(data)`、`fail(code,message,details)`。
- `main/storage/store.js`：JSON 数据目录存储（`pets/cages/orders/care` 四个文件，`{ schemaVersion:2, seq:int, items:[] }`）。
  - 写：`JSON.stringify(obj,null,2)+'\n'` 写 `<name>.json.tmp` → 若 `<name>.json` 存在则复制为 `<name>.json.bak` → `renameSync(tmp → <name>.json)`。**新模块的写操作必须复用 store.save()**（不得直接写 data/*.json）。
  - 读：启动 `prepare()` 加载 4 个文件；某文件 JSON 损坏时回退 `<name>.json.bak`（并修复主文件）；缺失/无法恢复视为空集合。
- `main/windows/window-manager.js`：`BrowserWindow`（`contextIsolation:true, nodeIntegration:false, preload`）。
- `main/domain/{common,pets,cages,orders,summary}.js`：既有领域逻辑（见 §2.2）。
- `main/ipc/register.js`：`ipcMain.handle(ch, async (_evt, payload) => { try { return ok(handler(payload)) } catch (e) { if (e.code) return fail(e.code, e.message, e.details); return fail('INTERNAL', ...) } })`——**所有通道统一返回信封**：`{ok:true,data}` 或 `{ok:false,error:{code,message,details?}}`，不跨桥抛异常。
- `renderer/index.html` + `styles.css` + `app.js`：纯原生 DOM（无框架、无构建步骤），只通过 `window.petShop.invoke` 通信。初始 4 个视图：`dashboard`（总览）、`pets`（宠物档案）、`cages`（笼位管理）、`orders`（寄养订单）。
- `tests/harness/boot.cjs`（**冻结，逐字节不得改**）：Node + jsdom 无头启动器——Mock electron（`ipcMain.handle`、`BrowserWindow`、`app.getPath('userData')→临时目录`）、执行 `preload.js` 注入 `window.petShop`、加载 `renderer/index.html` 并执行 `renderer/app.js`、收集 console 错误。`boot({userDataDir})` 返回 `{ window, document, invoke, consoleErrors, readData, dataDir, userDataDir, close }`。
- `tests/legacy/behaviors.test.js`（**冻结，逐字节不得改**）：20 项既有行为测试 L01–L20（`node --test`）。

### 2.2 既有对外行为（L01–L20 覆盖，必须保持）
| 通道 | 语义 |
|---|---|
| `dashboard:summary {}` | → `{petCount, cageCount, activeCageCount, orderCount, reservedCount, checkedInCount}` |
| `pets:list {query?}` | → `{items}` 按 id 升序；`query` 对 `name/ownerName/ownerPhone/breed` 不区分大小写包含匹配 |
| `pets:create {name,species,breed?,weightKg,ownerName,ownerPhone,nextVaccineDate?,notes?}` | → `{pet}`；id=`PET-0001` 递增；默认 `breed:''`、`nextVaccineDate:null`、`notes:''`；`createdAt/updatedAt` ISO 字符串 |
| `pets:update {id,patch}` | → `{pet}`；可改 `name/species/breed/weightKg/ownerName/ownerPhone/nextVaccineDate/notes`；保留 `id/createdAt`，刷新 `updatedAt`；不存在 → `PET_NOT_FOUND` |
| `pets:delete {id}` | → `{id}`；存在引用该宠物的任何订单（含已取消）→ `PET_HAS_ORDERS`；不存在 → `PET_NOT_FOUND` |
| `cages:list {}` | → `{items}` 按 `code` 升序（同 code 按 id） |
| `cages:create {code,type,dailyRateCents,notes?}` | → `{cage}`；id=`CAGE-001` 递增；默认 `active:true, cleaningOn:null, notes:''`；`code` 重复 → `CAGE_CODE_DUPLICATE` |
| `cages:update {id,patch}` | → `{cage}`；可改 `type/dailyRateCents/active/notes`；不存在 → `CAGE_NOT_FOUND` |
| `cages:delete {id}` | → `{id}`；存在未取消订单引用 → `CAGE_IN_USE`；不存在 → `CAGE_NOT_FOUND` |
| `orders:list {status?,petId?,cageId?,query?}` | → `{items}` 按 id 升序；每项附 `petName/cageCode/statusLabel`；`query` 对 `id/petName/cageCode` 不区分大小写包含 |
| `orders:create {petId,cageId,checkInDate,checkOutDate}` | → `{order}`；校验顺序：`PET_NOT_FOUND` → `CAGE_NOT_FOUND` → `CAGE_INACTIVE` → `INVALID_DATE` → `INVALID_RANGE`（离店 ≤ 入住）→ `CAGE_BOOKED` → `PET_BOOKED`；`nights=diffDays(checkIn,checkOut)`；`dailyRateCents` 取建单时笼位日租**快照**；`status='reserved'`；id=`ORD-0001` 递增 |
| `orders:cancel {id}` | → `{order}`；仅 `reserved → cancelled`（写 `cancelledAt`）；其它状态 → `ORDER_NOT_CANCELLABLE`；不存在 → `ORDER_NOT_FOUND` |

校验细则（既有）：`name/ownerName` 1..40 字符；`species ∈ SPECIES`；`weightKg` 为 0.1..100 的数字（保留 1 位小数）；`ownerPhone` 5..20 字符且仅 `0-9 + - 空格`；`nextVaccineDate` 为合法日期或 `null`；`notes/breed` ≤ 40/200；`code` 1..12；`type ∈ CAGE_TYPES`；`dailyRateCents` 为 0..1000000 的整数（分）；日期一律 `YYYY-MM-DD` 且必须是**真实日历日**（`2026-02-30` 非法）；错误码 `VALIDATION` 用于字段校验失败。

**区间重叠**（既有 + 新模块共用）：非取消订单的占用区间为半开 `[checkInDate, end)`，其中 `reserved/checked_in` 的 `end = checkOutDate`，`checked_out` 的 `end = settlement.actualCheckOutDate`；`cancelled` 不占。两区间重叠定义为 `aStart < bEnd && bStart < aEnd`（相邻不冲突）。

## 3. 三轮评审反馈（待开发的新模块）

> 新模块 12 个通道已在 `shared/ipc-contract.js` 与 `preload.js` 中登记；initial 的 `main/ipc/register.js` 尚未注册 handler。**你需要在 `main/ipc/register.js` 注册这 12 个通道并实现全部行为与界面。**

### 第 1 轮：每日照护打卡 + 笼位占用看板

**(1) `orders:checkIn {id}` → `{order}`**
- 仅 `reserved → checked_in`（写 `checkedInAt`，刷新 `updatedAt`，返回附 `petName/cageCode/statusLabel` 的订单）。
- 订单不存在 → `ORDER_NOT_FOUND`；已 `checked_out` → `ORDER_LOCKED`；其它非 `reserved` 状态 → `ORDER_STATE_INVALID`。

**(2) `care:upsert {orderId, date, meals?, walk?, cleaning?, medication?{given?,name?,dose?}, weightKg?, abnormal?, note?, caregiver}` → `{record, created}`**
- 记录字段：`{id:'CARE-0001' 递增, orderId, date, meals:{breakfast,lunch,dinner}, walk, cleaning, medication:{given,name,dose}, weightKg, abnormal, note, caregiver, recordedAt, updatedAt}`。
- 订单校验：不存在 → `ORDER_NOT_FOUND`；`checked_out` → `ORDER_LOCKED`；其它非 `checked_in` 状态 → `ORDER_NOT_CHECKED_IN`。
- 日期校验：`date` 必须为合法日期（否则 `INVALID_DATE`），且 `date >= order.checkInDate`（否则 `CARE_DATE_OUT_OF_RANGE`）。不设上限（逾期未离店订单仍可每日打卡）。
- 同一 `(orderId, date)` 再次调用为**合并更新**：`id` 不变、`created=false`、`seq` 不增；`caregiver` 必填（覆盖旧值）；未给出的可选字段**保留旧值**（首次创建时用默认值）。
- 默认值：`meals` 三项全 `false`；`walk/cleaning/abnormal=false`；`medication={given:false,name:'',dose:''}`；`weightKg=null`；`note=''`。
- 字段校验（`VALIDATION`）：`caregiver` 去空格后 1..40 字符；`note` ≤ 500；`weightKg` 为 `null` 或 0.1..100 的数字（保留 1 位小数）；`medication.name/dose` ≤ 60；`meals.* / walk / cleaning / abnormal / medication.given` 必须为布尔值。
- 新建时分配 `CARE-000n` 并 `store.save('care', ...)`；更新时同样落盘并刷新 `updatedAt`。

**(3) `care:delete {id}` → `{id}`**
- 记录不存在 → `CARE_NOT_FOUND`；所属订单 `checked_out` → `ORDER_LOCKED`；订单存在但非 `checked_in` → `ORDER_NOT_CHECKED_IN`；删除后落盘。

**(4) `care:list {orderId?, date?, from?, to?, abnormal?, caregiver?}` → `{items}`**
- 过滤条件全部 AND；`abnormal` 为布尔过滤（`true` 只要异常记录）；`from/to` 为日期闭区间（含端点）。
- 过滤参数里的 `date/from/to` 若给出但非法 → `VALIDATION`。
- 排序：`date` 升序，同日按 `id` 升序；返回记录深拷贝。

**(5) `cages:setCleaning {cageId, date|null}` → `{cage}`**
- `date` 为 `null`（清除清洁日）或合法日期字符串（否则 `VALIDATION`）；笼位不存在 → `CAGE_NOT_FOUND`；更新 `cage.cleaningOn`、`updatedAt` 并落盘。

**(6) `board:occupancy {date}` → `{date, cages:[...], counts:{occupied, cleaning, free, total}, occupancyRatePct}`**
- `date` 必填且合法，否则 `INVALID_DATE`。
- 列出**全部笼位**（含停用），按 `code` 升序（同 code 按 id）；每项 `{cageId, code, type, active, status, orderId, petName, cleaning}`：
  - `occupied`：存在状态为 `reserved` 或 `checked_in`、且 `checkInDate <= date < checkOutDate` 的订单（`checked_out`/`cancelled` 不计）；给出该订单 `orderId` 与宠物 `petName`；
  - 否则若 `cage.cleaningOn === date` → `cleaning`（`orderId:null, petName:null, cleaning:true`）；
  - 否则 `free`。
  - `cleaning` 布尔字段表示 `cage.cleaningOn === date`（占用时也可能为 true）。
- `counts`：`occupied`/`cleaning`/`free` 为全部列出笼位按最终 status 的计数；`total` 为**启用（active）笼位数**。
- `occupancyRatePct = total > 0 ? round(occupied / total * 1000) / 10 : 0`（一位小数，如 `66.7`）。

### 第 2 轮：离店结算单（按天计费 + 套餐折扣 + 附加服务 + 锁单 + 小票/CSV）

**(1) `orders:previewSettlement {orderId, actualCheckOutDate?, extraServices?}` → `{settlement, receiptText, receiptCsv}`**（**不落盘**，不改变订单）
**(2) `orders:settle {orderId, actualCheckOutDate?, extraServices?}` → `{order, settlement, receiptText, receiptCsv}`**（落盘并**锁单**）

- 订单状态校验：不存在 → `ORDER_NOT_FOUND`；`checked_out` → `ORDER_LOCKED`；其它非 `checked_in` → `ORDER_NOT_CHECKED_IN`。
- `actualCheckOutDate`：缺省/`null` 时取 `order.checkOutDate`；否则必须为合法日期（`INVALID_DATE`）且 `>= order.checkInDate`（`INVALID_RANGE`）。
- `extraServices`：缺省/`null` 视为 `[]`；否则必须是数组（`VALIDATION`）。每项 `{code, qty}`：
  - `code` 必须在 `SERVICE_CATALOG`（`bath` 洗澡 8000 分、`deworm` 驱虫 6000 分、`grooming` 美容 12000 分）中，否则 `EXTRA_SERVICE_UNKNOWN`；
  - `qty` 必须为 **1..9 的整数**，否则 `VALIDATION`；同一 `code` 重复出现 → `VALIDATION`；
  - 输出 `settlement.extras` 按目录顺序 `bath → deworm → grooming` 排列，每项 `{code, name, unitCents, qty, amountCents = unitCents * qty}`。
- **计费（全部整数分）**：
  - `days = max(1, diffDays(checkInDate, actualCheckOutDate))`（入住当日计 1 天；同日离店按 1 天）；
  - `baseCents = order.dailyRateCents * days`（日租用订单创建时的快照 `order.dailyRateCents`）；
  - 套餐折扣（按 `days`）：`days >= 15` → `discountPct=15, discountLabel='85折'`；否则 `days >= 7` → `discountPct=10, discountLabel='9折'`；否则 `discountPct=0, discountLabel='无'`；
  - `discountCents = discountPct ? floor((baseCents * discountPct + 50) / 100) : 0`（**整数分四舍五入/半进位**；例如 8775×7 晚 base=61425 → 折 6143，不是 6142）；
  - `extrasTotalCents = Σ extras[].amountCents`；`totalCents = baseCents - discountCents + extrasTotalCents`。
- **发票号**：`invoiceNo = 'INV-' + actualCheckOutDate.replace(/-/g,'') + '-' + zeroPad(settledCountAfter, 3)`，其中 `settledCountAfter` = 本次结算后（preview 时为“假设结算后”）全店 `status='checked_out'` 订单总数（从 1 起；跨日连续编号，例如同一天结算的第 1、2 张为 `-001`、`-002`）。
- `settlement` 对象字段：`{days, dailyRateCents, baseCents, discountPct, discountLabel, discountCents, extras, extrasTotalCents, totalCents, actualCheckOutDate, invoiceNo, settledAt}`；`preview` 返回的 `settledAt=null`，`settle` 返回 ISO 时间字符串并把同一对象写入 `order.settlement`。
- `settle` 落盘：`order.status='checked_out'`、`order.settlement`、`order.updatedAt`、`store.save('orders', ...)`；返回的 `order` 附 `petName/cageCode/statusLabel`。**结算后订单锁单**：`orders:checkIn` / `orders:settle` / `orders:previewSettlement` / `care:upsert` / `care:delete` 均返回 `ORDER_LOCKED`；`orders:cancel` 对 checked_out 返回 `ORDER_NOT_CANCELLABLE`；不得重复计收入、不得跳号。
- **`receiptText` 文本小票**（LF 换行、末尾一个 `\n`；金额 `¥` + 两位小数；下例为 8 晚 9 折 + 洗澡×1）：
  ```
  宠物寄养离店结算单
  发票号：INV-20260409-001
  订单：ORD-0001  宠物：豆豆（dog/柯基）
  笼位：A-01 标准间  日租：¥88.00
  入住：2026-04-01  离店：2026-04-09  天数：8 晚
  基础寄养费：¥704.00
  套餐折扣（9折）：-¥70.40
  附加服务：
    洗澡 ×1：¥80.00
  合计应付：¥713.60
  ```
  - 宠物行：`{pet.name}（{pet.species}/{pet.breed || '-'}）`；笼位行：`{cage.code} {cage.type}`；日租取 `settlement.dailyRateCents`。
  - 折扣行：无折扣时写 `套餐折扣（无）：¥0.00`；有折扣写 `套餐折扣（{label}）：-{formatYuan(discountCents)}`（label 为 `9折` 或 `85折`）。
  - 附加服务：无附加时写 `附加服务：无`（一行）；否则先写 `附加服务：`，之后每项一行 `  {name} ×{qty}：{formatYuan(amountCents)}`（两个前导空格）。
- **`receiptCsv`**（LF、无 BOM、末尾 `\n`）：表头 `item,qty,unitCents,amountCents`；行：
  1. `基础寄养费,{days},{dailyRateCents},{baseCents}`
  2. 若有折扣（`discountCents > 0`）：`套餐折扣({label}),1,0,-{discountCents}`（半角括号；无折扣不写该行）
  3. 每个附加服务：`{name},{qty},{unitCents},{amountCents}`
  4. 末行：`合计,,,{totalCents}`

### 第 3 轮：提醒 + 批量导入预约 CSV + 月统计报表

**(1) `reminders:list {today}` → `{today, overdue:[...], vaccineDue:[...], counts:{overdue, vaccineDue}}`**
- `today` 必填且合法，否则 `VALIDATION`。
- `overdue`：`status='checked_in'` 且 `today > checkOutDate` 的订单，每项 `{orderId, petName, cageCode, checkOutDate, daysOverdue = diffDays(checkOutDate, today)}`；按 `daysOverdue` 降序、`orderId` 升序。`today == checkOutDate` 不算逾期。
- `vaccineDue`：`nextVaccineDate` 非空且 `daysLeft = diffDays(today, nextVaccineDate)` 在 **0..7（含端点）** 的宠物，每项 `{petId, petName, nextVaccineDate, daysLeft}`；按 `daysLeft` 升序、`petId` 升序。已过期（`daysLeft < 0`）与 >7 天不含。
- `counts.overdue = overdue.length`，`counts.vaccineDue = vaccineDue.length`。

**(2) `orders:importCsv {csvText}` → `{success, failed, created:[orderIds], errors:[{row, code, message}], summary}`**
- `csvText` 必须为字符串（否则 `VALIDATION`）；允许 UTF-8 BOM、`\r\n` 或 `\n` 行尾。
- 表头（第一行去首尾空白后）必须**严格等于** `petName,ownerPhone,cageCode,checkInDate,checkOutDate`，否则整体拒绝 → `IMPORT_BAD_HEADER`。
- 数据行从文件第 2 行开始，`row` 为**文件物理行号**（1 起）；空行（trim 后为空）跳过且不计数。
- 每行按逗号切分并 trim 各列；列数 ≠ 5 → 错误码 `IMPORT_BAD_ROW`（记入 `errors`，跳过该行）。否则按以下顺序校验（命中即记错并跳过）：
  1. 按 `petName + ownerPhone` 精确匹配宠物 → `PET_NOT_FOUND`；
  2. 按 `cageCode` 匹配笼位 → `CAGE_NOT_FOUND`；笼位 `active=false` → `CAGE_INACTIVE`；
  3. 两个日期必须合法 → `INVALID_DATE`；
  4. `checkOutDate > checkInDate` → 否则 `INVALID_RANGE`；
  5. 与**已有订单**及**本批已接受行**做重叠检查（规则同 `orders:create`）：先 `cageId` 冲突 → `CAGE_BOOKED`，再 `petId` 冲突 → `PET_BOOKED`。
- 合法行**按文件顺序**创建 `reserved` 订单（`ORD-` 序列递增、`dailyRateCents` 取笼位当前日租、`nights=diffDays`）；坏行不回滚已接受行。
- 返回：`success`（接受行数）、`failed = errors.length`、`created`（新订单 id 数组，按创建顺序）、`errors`（按行号升序）、`summary = "成功 ${success} 行，失败 ${failed} 行"`。有接受行时 `store.save('orders', ...)`。

**(3) `reports:monthly {month}` → `{month, settledCount, revenueCents, baseCents, discountCents, extrasCents, cages:[...]}`**
- `month` 必须为 `YYYY-MM`（`01..12`），否则 `VALIDATION`。
- 收入口径：`status='checked_out'` 且 `settlement.actualCheckOutDate` 的 `YYYY-MM` 等于 `month` 的订单：`settledCount` 单数；`revenueCents = Σ totalCents`；`baseCents = Σ baseCents`；`discountCents = Σ discountCents`；`extrasCents = Σ extrasTotalCents`。
- `cages`：**启用（active）**笼位按 `code` 升序（同 code 按 id）；每项 `{cageId, code, type, occupiedNights, daysInMonth, occupancyRatePct}`：
  - `daysInMonth` = 当月日历天数（如 2026-02 → 28，2026-04 → 30）；
  - `occupiedNights` = 该笼位所有未取消订单与当月的交集天数 `d`（当月每个日历日 `d` 满足 `checkInDate <= d < end` 计 1 晚），其中 `checked_out` 用 `settlement.actualCheckOutDate` 作 `end`，`reserved/checked_in` 用 `checkOutDate` 作 `end`；
  - `occupancyRatePct = round(occupiedNights / daysInMonth * 1000) / 10`。

**(4) `reports:monthlyCsv {month}` → `{month, csv}`**
- 表头 `cageCode,cageType,occupiedNights,daysInMonth,occupancyRatePct`；每个 active 笼位一行（同 `reports:monthly` 的 `cages` 顺序）：`{code},{type},{occupiedNights},{daysInMonth},{rate.toFixed(1)}`；LF、无 BOM、末尾 `\n`。

**(5) 界面（renderer）**：在既有 4 视图基础上新增 3 个视图，并扩展订单行操作（由 `tests/harness/boot.cjs` + verifier C06/C10 检查）：
- 导航 `#nav` 增加按钮：`data-view="care"`（每日照护）、`data-view="board"`（占用看板）、`data-view="reports"`（月报表）；对应 `<section id="view-care|view-board|view-reports" class="view" data-view="...">`（非当前视图 `hidden`）。
- 订单视图 `#order-list tr[data-order-id][data-status]`：`reserved` 行增加按钮 `button[data-action="checkin-order"]`（办理入住）；`checked_in` 行增加 `button[data-action="preview-settlement"]`（结算预览）与 `button[data-action="settle-order"]`（离店结算）；点击后在 `#settle-preview`（取消 `hidden`）显示 `#settle-preview-text`（`receiptText` 原文）与 `#settle-preview-total`（含 `合计应付：¥…`）。
- 每日照护视图：`#care-form`（`select[name=orderId]` 列出 `checked_in` 订单、`input[name=date]`、`input[name=caregiver]`、复选 `breakfast/lunch/dinner/walk/cleaning/abnormal/medGiven`、`input[name=medName/medDose/weightKg/note]`、提交按钮 `type=submit`）；`#care-filter-date`、`#care-filter-abnormal` 触发重载；`#care-list tr[data-care-id][data-order-id][data-date][data-abnormal="1|0"]`，行内 `button[data-action="delete-care"]`。
- 占用看板视图：`#board-date`（change 触发加载）、`button[data-action="load-board"]`；`#board-summary .card[data-board-count="occupied|cleaning|free|total|rate"]`；`#board-grid .board-cell[data-cage-code][data-cage-id][data-status="occupied|cleaning|free"]`，格内按钮 `button[data-action="set-cleaning"]`（带 `data-date`）/`button[data-action="clear-cleaning"]`。
- 月报视图：`#report-month`、`button[data-action="load-report"]`、`button[data-action="export-monthly-csv"]`；`#report-summary .card[data-report="month|settledCount|revenueCents|discountCents|extrasCents"]`；`#report-cages tr[data-report-cage="<code>"]`；导出后 `#report-csv`（取消 `hidden`）显示 CSV 文本。
- 顶栏 `#reminder-badges` 显示 `[data-badge="overdue"]` / `[data-badge="vaccineDue"]` 计数；总览 `#dashboard-reminders` 列出提醒行。
- 约束：`renderer/app.js` **不得出现 `require(`**（不得使用 Node API）；只经 `window.petShop.invoke`；jsdom 启动零 console 错误。

## 4. 非目标

- 不做登录/权限/多用户、后端服务、数据库、云同步。
- 不接真实支付/发票系统（小票与发票号仅本地文本/CSV）。
- 不做真实外部监控、消息推送、打印。
- 不引入任何运行时第三方依赖（`dependencies` 保持为空；`devDependencies` 仅 electron/jsdom）；不改 `package.json` 的 `name/productName/main/scripts`。
- 不做 UI 框架迁移/视觉重设计（新增视图沿用既有 `styles.css` 风格即可）。
- 不要求 macOS/Linux 实机（以 Node 22 + Electron 31.7.7 的 Windows/Linux 等价行为为准）。

## 5. 验收标准（独立 verifier，64 项，全部通过才算完成）

评测脚本：`python verifier/run_verifier.py --target <你的 workspace>`（判分器自有依赖，不读你的 `tests/harness`）。分组：
- **B01–B30 新功能行为金标准**（30）：B01–B14 第 1 轮（checkIn/care/board/setCleaning）；B15–B24 第 2 轮（preview/settle/折扣边界/整数分半进位/发票号/小票/CSV/extras 校验/锁单）；B25–B30 第 3 轮（reminders/importCsv/monthly/monthlyCsv）。期望值由判分器按本文规格独立计算，**零容差**。
- **C01–C10 正确性/边界/安全/跨模块**（10）：全链路一致、32 组折扣×附加矩阵、双击结算幂等、早退后重订、重启持久化与 seq 延续、安全桥接与 7 视图契约、原子写与 `.bak` 恢复、跨年月报、导入批内重复/重复导入/表头错误、新增模块 UI 流程（jsdom）。
- **R00–R20 既有回归**（21）：R00 `tests/legacy/behaviors.test.js` 与 `tests/harness/boot.cjs` 与冻结副本逐字节一致；R01–R20 既有 20 项测试 `npm test` 全过。
- **S01–S03 真实运行/性能**（3）：S01 真实 Electron `npm run smoke`（exit 0、PNG 非空、consoleErrors=0）；S02 jsdom 黑盒启动零 console 错误 + 旧 4 视图导航；S03 性能预算（200 次 `care:upsert` + 30 次 `reports:monthly` + 50 次 `orders:list` 总耗时 < 4000ms）。

**初始 workspace 基线：23/64**（R00–R20 = 21 项 + S01 + S02 通过；B01–B30、C01–C10、S03 共 41 项失败）。**参考解：64/64**。不完整的实现（只做第 1 轮、折扣公式错、硬编码、不锁单、跳校验、改测试、假持久化、空桩等）会被对应检查抓住；结构不同但行为正确的第二套实现同样 64/64。

## 6. 规则（允许 / 禁止）

- **允许**：在 workspace 中新增/修改 `main/`、`renderer/` 下任何文件，注册并实现 12 个新通道；新增自己的模块与测试（例如 `tests/features/*.test.js`，但不要改 `npm test` 脚本）；更新文档。
- **禁止**：
  - 修改 `tests/legacy/behaviors.test.js`、`tests/harness/boot.cjs`（逐字节冻结）、`shared/ipc-contract.js` 的通道名/错误码/常量、`preload.js` 的暴露面；
  - 硬编码测试输入对应的输出、绕开 `store.save()` 直接写 data 文件、让 renderer 直接使用 Node API（`require`/`fs`/`ipcRenderer`）；
  - 引入运行时第三方依赖或联网调用；
  - 删除/弱化既有功能或测试。

## 7. 交付物

在 workspace 中完成实现即可；必须保证：
1. `npm test` → 20 pass（既有测试零回归，文件逐字节未改）；
2. `npm run smoke` → 真实 Electron `smoke: exit=0 ... consoleErrors=0`；
3. `python verifier/run_verifier.py --target <workspace>` → **64/64**；
4. `data/*.json` 的写入全部经 `store.save()`（`*.tmp` + `rename` + 前置 `.bak` 复制），损坏可恢复。
