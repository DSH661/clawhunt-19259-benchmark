# baseline.md — 初始 workspace（既有系统）说明与基线

## 1. 初始 workspace 是什么

`task/initial/` 是「宠物寄养店台账」的**既有系统**（v1.4.0）：一个已分层的 Electron 31 + Node 22 桌面应用，可独立安装、启动、测试；**「寄养订单与每日照护」新模块尚未开发**（12 个新通道在 `shared/ipc-contract.js` / `preload.js` 已登记，但 `main/ipc/register.js` 未注册 handler → 调用返回 `{ ok:false, error:{ code:'NOT_IMPLEMENTED', message:'通道未实现: …' } }`）。

### 目录结构
```
package.json / package-lock.json / .npmrc / .gitignore / .gitattributes
main.js                     装配入口（store → window → ipc；PETSHOP_SMOKE=1 走真实冒烟）
preload.js                  最小桥：window.petShop = { invoke(24 通道白名单), listChannels() }
shared/ipc-contract.js      通道名 / 错误码 / 常量（冻结，initial 与 reference 相同）
main/storage/store.js       JSON 数据目录存储（pets/cages/orders/care）+ 原子写 + .bak 恢复
main/windows/window-manager.js  BrowserWindow（contextIsolation:true, nodeIntegration:false, preload）
main/ipc/register.js        既有 12 通道 handler（统一信封 ok/fail）
main/domain/common.js       AppError、日期（YYYY-MM-DD 严格合法）、diffDays、校验助手、¥ 格式化
main/domain/pets.js         宠物档案 CRUD（PET-0001 递增）
main/domain/cages.js        笼位管理 CRUD（CAGE-001 递增；code 唯一；active/cleaningOn）
main/domain/orders.js       寄养订单 列表/创建/取消（ORD-0001 递增；日租快照；重叠检测；状态机 reserved/cancelled）
main/domain/summary.js      dashboard:summary 计数
renderer/index.html|styles.css|app.js   4 视图（总览/宠物档案/笼位管理/寄养订单），原生 DOM，只经 window.petShop.invoke
tests/harness/boot.cjs      jsdom 无头启动器（Mock electron + preload + renderer；冻结）
tests/legacy/behaviors.test.js  20 项既有行为测试 L01–L20（冻结）
scripts/smoke.js            真实 Electron 冒烟（spawn node_modules/electron/cli.js，PETSHOP_SMOKE=1，截图+console 统计）
```

### 数据文件（`<userData>/data/`，`schemaVersion: 2`）
| 文件 | 结构 | 初始状态 |
|---|---|---|
| `pets.json` | `{schemaVersion, seq, items:[{id,name,species,breed,weightKg,ownerName,ownerPhone,nextVaccineDate,notes,createdAt,updatedAt}]}` | 读写（既有） |
| `cages.json` | `{schemaVersion, seq, items:[{id,code,type,dailyRateCents,active,cleaningOn,notes,createdAt,updatedAt}]}` | 读写（既有；`cleaningOn` 字段已存在但无写入通道） |
| `orders.json` | `{schemaVersion, seq, items:[{id,petId,cageId,checkInDate,checkOutDate,status,dailyRateCents,nights,createdAt,updatedAt,cancelledAt?,checkedInAt?,settlement?}]}` | 读写（既有：仅 reserved→cancelled） |
| `care.json` | `{schemaVersion, seq, items:[…照护记录…]}` | store 已管理该文件，但初始无业务写入 |

写入协议：`writeFileSync(name.json.tmp)` → `copyFileSync(name.json → name.json.bak)`（已存在时）→ `renameSync(tmp → name.json)`。启动 `prepare()` 读 4 个文件；损坏文件回退 `.bak` 并修复主文件。

## 2. 初始基线（真实实测，2026-12-28 UTC）

| 项目 | 命令 | 结果 |
|---|---|---|
| 既有行为测试 | `node --test tests/legacy/behaviors.test.js`（= `npm test`） | **20 pass / 0 fail**（L01–L20） |
| 真实 Electron 冒烟 | `node scripts/smoke.js`（= `npm run smoke`） | `smoke: exit=0 secs=1.2 marker=true shot=true png=17923 consoleErrors=0` |
| 独立 verifier | `python verifier/run_verifier.py --target task/initial --out verifier/initial-report.json` | **23/64**：R=21/21、S=2/3（S01、S02 过，S03 失败）、B=0/30、C=0/10；失败集 = B01–B30 + C01–C10 + S03（41 项） |

说明：
- 初始 4 个视图 + 既有表单/列表/取消按钮可用；jsdom 启动零 console 错误（S02 通过）；真实 Electron 能开窗、截图、无 console 错误（S01 通过）。
- 新模块 12 个通道全部 `NOT_IMPLEMENTED` → B 组 30 项、C 组 10 项全部失败；S03 性能预算因新通道未实现失败。

## 3. 初始系统缺少什么（待开发清单）

1. **v1**：订单办理入住（`orders:checkIn`）、每日照护记录（`care:upsert/list/delete`）、笼位占用看板（`board:occupancy`）、笼位清洁日（`cages:setCleaning`）及对应 UI（每日照护 / 占用看板视图、订单行「办理入住」按钮）。
2. **v2**：离店结算（`orders:previewSettlement` / `orders:settle`：按天计费、套餐折扣整数分半进位、附加服务、锁单、发票号序列）、文本小票 `receiptText`、CSV `receiptCsv`、结算预览/确认 UI（订单行「结算预览 / 离店结算」+ `#settle-preview`）。
3. **v3**：提醒（`reminders:list`：逾期未离店 + 疫苗 7 日内到期）、批量导入预约 CSV（`orders:importCsv`：坏行跳过 + 报告 + `成功 k 行，失败 m 行`）、月统计报表（`reports:monthly` / `reports:monthlyCsv`）、提醒角标/总览提醒/月报视图。
4. 既有行为零回归（L01–L20 逐字节测试文件不改、全部通过）。

## 4. 种子数据（合成）

`fixtures/seed-data.json`（4 宠物 / 4 笼位 / 3 订单）、`fixtures/import-clean.csv`（4 行合法）、`fixtures/import-dirty.csv`（8 行混合）由 `tools/gen_seed.py --seed 10246` 确定性生成（`--check` 逐字节校验）；`python tools/gen_seed.py --write-userdata <dir>` 可生成 `<dir>/data/*.json` 供真实启动探索。全部为虚构宠物/姓名/电话，无真实数据。
