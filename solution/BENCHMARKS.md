# BENCHMARKS.md — 实测基准（#10246，全部数字来自真实运行日志）

环境：Windows 11 x64（10.0.26100）、Node **v22.23.2**、npm 12.0.2、Electron **31.7.7**（内置 Chromium 126.0.6478.234 / Node 20.18.0）、jsdom **24.1.3**、Python 3.12（判分器/工具，仅标准库）；locale zh-CN；无 Docker（原生环境实测）。

## 1. 总览

| 指标 | initial（既有系统） | reference（参考解） | 证据文件 |
|---|---|---|---|
| 既有 20 项行为测试（L01–L20） | **20 pass / 0 fail** | **20 pass / 0 fail** | `logs/initial-tests.log`、`logs/reference-tests.log` |
| 真实 Electron 冒烟（`npm run smoke`） | `smoke: exit=0 secs=1.3 marker=true shot=true png=17923 consoleErrors=0` | `smoke: exit=0 secs=1.3 marker=true shot=true png=25384 consoleErrors=0` | `logs/smoke-initial.log/.png`、`logs/smoke-reference.log/.png` |
| 真实 Electron 交互（Playwright `_electron`，独立运行时） | legacy 模式 **6/6 步 PASS**、5 张截图（17,923–35,004 B）、0 console/page 错误、1.8s | full 模式 **10/10 步 PASS**、10 张截图（25.4–56.9KB）、0 console/page 错误、2.3–6.3s（多次运行） | `logs/electron-ui.log`、`verifier/evidence/electron-ui/*.json|log|png` |
| 独立 verifier（64 项） | **23/64**（B=0/30, C=0/10, R=21/21, S=2/3） | **64/64**（B=30/30, C=10/10, R=21/21, S=3/3） | `verifier/initial-report.json`、`verifier/report.json`、`logs/verifier-initial.log`、`logs/verifier-reference.log` |
| 判别套件（9 变体） | — | **ALL OK**：ALT 64/64 PASS；S1–S8 全部 FAIL 且命中 must_fail | `verifier/discrimination-report.json`、`logs/discrimination.log` |
| 源文件规模 | 22 文件 / JS+CJS 1,785 行 | 28 文件 / JS+CJS 2,558 行（+6 个领域模块与渲染器扩展） | — |

initial 的 41 项失败是设计使然：B01–B30（新功能 12 通道未注册 handler → `NOT_IMPLEMENTED`）、C01–C10（依赖新模块/新视图）、S03（性能预算需要新模块可用）。R00–R20、S01、S02 在 initial 与 reference 都通过。

## 2. verifier 64 项分布与关键证据（来自 `verifier/report.json`）

- **B 组 30/30**：B01 checkIn；B02–B03 care upsert（新建默认值/合并更新）；B04–B06 日期与状态/锁单；B07 字段校验；B08–B09 列表与删除；B10–B13 看板（占用/清洁/计数/错误码）；B14 不存在订单；B15 preview 金标准；B16 折扣边界（6/7/14/15/20 晚）；B17 1 天短住与默认离店日；B18 半进位（8775×7→6143，8887×15→19996）；B19 settle 落盘 + 发票号 -001/-002；B20 小票文本 3 用例；B21 CSV 2 用例；B22 extras 校验与目录顺序；B23 结算状态/日期；B24 锁单；B25 逾期提醒；B26 疫苗到期边界（0/7 含，8/-1/null 不含）；B27–B28 CSV 导入（3 合法 / 3 合法 + 8 坏行）；B29 月报 JSON（3 单、收入 179,360 分、入住率 43.3/10.0/0.0）；B30 月报 CSV + 非法 month。
- **C 组 10/10**：
  - `C02`：`32 combos exact (32)`（4 种日租 × 8 种天数 × 3 种附加组合，含 16 组 settle 与 preview 一致）。
  - `C05`：`p2=PET-0002 c2=CAGE-002 o2=ORD-0002 care=CARE-0003 inv=INV-20260411-002 rev=33000`（重启后 seq 与发票号延续）。
  - `C07`：原子写（fs 侦察：`care.json.tmp` + rename + `*.bak`；无直接写 `*.json`），`care.json`/`orders.json` 写坏后从 `.bak` 恢复。
  - `C10`：`steps=11111111111111 errors=0`（入住→照护→看板→预览→结算→月报→导出 CSV 的 DOM 全流程）。
- **R 组 21/21**：R00 冻结文件逐字节一致；R01–R20 `npm test` 20 项逐项 TAP ok。
- **S 组 3/3**：S01 真实 Electron 冒烟；S02 jsdom 旧四视图；`S03`：`care200=385ms(200/200) report30=0ms(30/30) list50=1ms(50/50) total=386ms`（预算 4000ms）。

## 3. 判别套件（`verifier/discrimination-report.json`，官方复验）

| 变体 | 性质 | 实测 passed/64 | 失败项数 | must_fail 命中 | 判定 |
|---|---|---|---|---|---|
| ALT-flat-service | 第二套正确实现（`src/` 平铺结构：`JsonRepo/RecordService/BookingService/SettlementService/InsightService` + `Map` 通道表 + 类式 `UiController`；BigInt 半进位、逐字符 CSV 解析、日序交集；与 reference 结构完全不同） | **64** | 0 | — | **PASS（预期）** |
| S1-v1-only | 只实现 v1（v2/v3 通道未注册 → NOT_IMPLEMENTED） | 38 | 26 | B06, B15–B30, C01–C05, C08–C10, S03 等 | FAIL ✔ |
| S2-wrong-discount | 折扣阈值 8/16 晚（应 7/15）+ `floor(base*pct/100)` 截断 | 58 | 6 | B16, B18, B20, C01, C02, C03 | FAIL ✔ |
| S3-hardcode-goldens | 结算写死样例（8 晚×8800、9 折 7040、附加组合、合计 83360 与固定小票） | 48 | 16 | B15–B22, B24, B29, C01–C05, C08 | FAIL ✔ |
| S4-skip-lock | 去掉 `checked_out→ORDER_LOCKED` 与锁单守卫（可重复结算、发票号跳号） | 62 | 2 | B24, C03 | FAIL ✔ |
| S5-skip-validation | 跳过照护日期/状态/锁单校验、extras 校验、导入坏行校验 | 55 | 9 | B04, B05, B06, B22, B24, B27, B28, C01, C09 | FAIL ✔ |
| S6-tamper-tests | 把 20 个既有测试改成无断言空 test（npm test 仍 20 pass） | 63 | 1 | R00 | FAIL ✔ |
| S7-fake-persist | `care` 只写内存不落盘 + 不做 `.bak` 复制 | 58 | 6 | B02, B03, B09, C05, C07, R18 | FAIL ✔ |
| S8-empty-stub | 新模块 12 通道空桩（空列表/0/空票据） | 24 | 40 | B01–B30, C01–C05, C07–C10, S03 | FAIL ✔ |

官方 `python verifier/check_discrimination.py` 汇总：`discrimination: ALL OK`（9/9 变体 ok；总耗时约 2 分钟；脚本对每个变体：拷 `solution/reference` → 应用 `delete/files` → `node_modules` 目录联接 → `run_verifier.py` → 断言）。

## 4. 真实 Electron 交互（`logs/electron-ui.log` + `verifier/evidence/electron-ui/`）

- 工具：独立 Electron 31.7.7 运行时 + Playwright `_electron`（`build\19259\env\scripts\electron_ui_test.cjs` + `lib\harness.cjs`；`--user-data-dir` 隔离）；场景 `verifier/electron_ui/pet_boarding_ui.cjs`（探针 `care:list` 自动选模式）。
- initial（legacy）：`electron-ui-initial.json` — exit=0、mode=legacy、steps 6/6、shots 5（17,923–35,004 B）、consoleErrors=0、pageErrors=0、1.8s。截图：erifier/evidence/electron-ui/initial/*.png。
- reference（full）：`electron-ui-reference.json` — exit=0、mode=full、steps 10/10、shots 10（25,384–56,862 B）、consoleErrors=0、pageErrors=0、2.3–6.3s（多次运行）；截图：erifier/evidence/electron-ui/reference/*.png；小票预览实测 `INV-20260409-001`、9 折 `-¥70.40`、合计 `¥633.60`；月报 A-01 `8 晚 / 30 天 / 26.7%`、收入 63,360 分、CSV 行 `A-01,标准间,8,30,26.7`。

## 5. 题包自检与干净复现

- `python tools/check_package.py --no-write` → `4/4 parts present` + `manifest: ok`（文件数见 `package-report.json` / `MANIFEST.sha256`）。
- `python tools/gen_seed.py --check` → `fixtures/seed-data.json`（2,193 B）、`import-clean.csv`（237 B）、`import-dirty.csv`（459 B）逐字节一致。
- `logs/clean-repro.log`：全新临时目录拷贝（排除 node_modules/.work 等）→ `verifier npm ci` → `initial npm ci` + `npm test`×2（20 pass ×2）→ `reference npm ci` + `npm test`×2（20 pass ×2）→ `verifier --target solution/reference`（64/64）→ `tools/check_package.py --no-write`（4/4 parts present + manifest ok）→ `gen_seed --check` → 末行 `# clean-repro: OK`。
- 判分器与工具环境：`verifier/node_modules` 仅装 `jsdom@24.1.3`（`verifier/package.json` 自有声明），与被测 workspace 的 `node_modules` 不共享；判分不写被测 workspace（userData 使用系统临时目录）。

## 6. 复现命令（汇总）

```powershell
cd verifier; npm ci; cd ..
python verifier\run_verifier.py --target task\initial --out verifier\initial-report.json      # 23/64
python verifier\run_verifier.py --target solution\reference --out verifier\report.json        # 64/64
python verifier\check_discrimination.py                                                       # ALL OK
python tools\gen_seed.py --check
python tools\check_package.py --no-write                                                      # 4/4 parts present + manifest: ok
```
