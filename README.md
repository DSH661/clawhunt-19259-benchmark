# #10246 宠物寄养店「寄养订单与每日照护」模块 — Electron 桌面端 · 功能开发 · 中等（基准题包）

ClawHunt 订单 **#19259** 的交付题包：题号 **#10246**（`[客户代发] B5 功能开发·Electron 桌面端·中等·#10246`）。一单交一题：在既有 Electron 31 + Node 22 桌面应用「宠物寄养店台账」上，按三轮评审反馈开发「寄养订单与每日照护」模块（每日照护打卡/占用看板 → 离店结算与锁单/小票与 CSV → 提醒/预约 CSV 导入/月统计报表），保持既有 20 项行为测试零回归。

> **V2 修订（rework）**：在授权隔离沙箱中完成一次**真实独立模型试做**（新会话 `ses_d3365ec54ffejxBUiadraCzqn2`，`opencode-go/deepseek-v4.1-flash#max`，48 消息 / 71 次工具调用，tokens 实测 input 245,173 / output 53,333）；模型离场后官方判分器判分 **64/64 PASS**（9.8 s）。完整原始过程/反作弊扫描见 `trial/model-trial/`、`audit/ANTI_CHEAT.md`、`records/`。

## 1. 包结构与四部分

```
task/                        ① 题目
  TASK.md                      任务说明（既有系统契约 + 三轮评审反馈 + 非目标 + 验收 + 规则 + 交付物）
  docs/baseline.md             初始 workspace 说明与基线（真实实测数字）
  docs/repro.md                环境/启动/复现/判分/判别/clean-repro 步骤
  initial/                     初始 workspace（既有系统：宠物/笼位/订单创建与取消；新模块缺失；20 项既有测试）
solution/                    ② 参考解
  reference/                   完整参考解（新增 main/domain/{care,board,billing,reminders,importCsv,reports}.js + register/renderer 扩展）
  reference-solution.patch     initial → reference 统一 diff（git apply 可直接打）
  DESIGN.md                    参考解设计说明（契约/计费/锁单/小票/导入/月报/安全/verifier 设计）
  BENCHMARKS.md                实测基准（测试/冒烟/verifier/判别/性能/文件统计，均来自真实日志）
verifier/                    ③ 独立验收
  run_verifier.py              独立判分器入口（R 组回归 + 调 checks.cjs + 真实 Electron 冒烟），输出 report.json
  harness/lib.cjs              判分器自有无头启动库（Mock electron + preload + jsdom + fs 侦察）
  harness/checks.cjs           B01–B30 + C01–C10 + S02/S03 共 42 项检查（期望值按 TASK.md 规格独立计算）
  check_discrimination.py      判别套件（ALT 必过；S1–S8 必失败且命中各自 must_fail）
  goldens/tests/               冻结的 tests/legacy/behaviors.test.js 与 tests/harness/boot.cjs（R00 字节比对基准）
  variants/                    9 个判别变体（ALT 第二套正确实现 + S1–S8 偷懒/错误实现）
  report.json                  参考解 64/64 报告（逐项 id/group/title/ok/evidence）
  initial-report.json          初始 workspace 23/64 报告（失败集 = B01–B30、C01–C10、S03）
  discrimination-report.json   判别报告（ALT 64/64 PASS；S1–S8 命中 must_fail）
  evidence/                    判分/真实 Electron 交互证据（checks 摘录、electron-ui-*.json/png）
tools/                        自检与生成
  check_package.py             四部分自检（4/4 parts present + MANIFEST 校验 + package-report.json）
  gen_seed.py                  固定种子合成数据（fixtures/；--check 逐字节校验；--write-userdata 生成可探索种子）
  make_manifest.py             生成/校验 MANIFEST.sha256
fixtures/                     合成种子（seed-data.json、import-clean.csv、import-dirty.csv）
logs/                         真实原始输出（tests、smoke 日志+PNG、verifier、discrimination、clean-repro、electron-ui、bench）
rubric.md / rubric.json       验收 rubric（37 条，视觉/功能/定量/回归与安全/交互与性能，是/否判定）
LICENSE                       MIT + 中英双语 AI 训练/评测/改写授权
SOURCES.md / THIRD-PARTY.md / UNIQUENESS.md   来源授权、第三方清单、不重复声明
MANIFEST.sha256 / package-report.json         文件清单与自检报告
```

## 2. 一分钟验证（真实命令）

```powershell
# 判分器自有依赖（新环境）
cd verifier; npm ci; cd ..

# 初始基线：23/64（R=21/21, S=2/3, B=0/30, C=0/10；失败集 B01–B30、C01–C10、S03）
python verifier\run_verifier.py --target task\initial --out verifier\initial-report.json

# 参考解：64/64（B=30/30, C=10/10, R=21/21, S=3/3）
python verifier\run_verifier.py --target solution\reference --out verifier\report.json

# 判别：ALT 64/64 PASS；S1–S8 各自 FAIL 且命中 must_fail
python verifier\check_discrimination.py

# 题包自检
python tools\gen_seed.py --check
python tools\check_package.py --no-write     # → 4/4 parts present + manifest: ok (N files, 0 missing, 0 extra, 0 mismatched)
```

（见 `task/docs/repro.md` 了解初始 workspace 的 `npm ci / npm test / npm start / npm run smoke` 与干净目录全链路复现。）

## 3. 验收标准 → 证据对照（客户 5 条）

| 客户验收标准 | 交付物 | 验证与证据 |
|---|---|---|
| 1. 一道完整的「Electron 桌面端·功能开发」题：任务说明、初始 workspace、参考解、verifier 齐全 | `task/`（TASK.md 三轮反馈+非目标+验收、docs、initial 既有系统）、`solution/`（reference + patch + DESIGN + BENCHMARKS）、`verifier/`、`rubric.md/json` | `python tools/check_package.py --no-write` → `4/4 parts present` + `manifest: ok`；`verifier/report.json` 64/64、`verifier/initial-report.json` 23/64 |
| 2. 环境能独立启动并稳定复现 | Node 22 + Electron 31.7.7 + jsdom 24.1.3（package-lock 固定，npm ci；.npmrc 镜像）；无数据库/账号/外部服务；固定种子 `tools/gen_seed.py` | `logs/initial-tests.log`、`logs/reference-tests.log`（各 20 pass）；`logs/smoke-initial.log/.png`（png 17,923B）、`logs/smoke-reference.log/.png`（png 25,384B）——真实 Electron `smoke: exit=0 … consoleErrors=0`；`logs/electron-ui.log`（真实 Electron 交互 6+ 步）；`logs/clean-repro.log`（全新拷贝 → npm ci → 20 pass ×2 → verifier 64/64 → 4/4 + manifest ok） |
| 3. verifier 由工程师独立设计复核，覆盖功能与回归，含正确性检查，适用时含性能/交互 | `verifier/`（自有启动库 + 42 项检查 + R 组 + S 组；期望值独立计算，不 import 被测实现） | 64 项：B01–B30 新功能金标准（零容差）、C01–C10 正确性/边界/安全/跨模块（含 32 组费率×天数×附加矩阵、双击幂等、早退重订、持久化、`.bak` 恢复、跨年月报、批内重复导入、新增 UI 流程）、R00–R20 既有回归（字节冻结 + TAP 逐项）、S01–S03 真实 Electron 冒烟/旧视图/性能预算；证据 `verifier/report.json` 逐项 `evidence`、`logs/verifier-*.log` |
| 4. 不完整实现与规避测试不通过；不同正确实现均通过 | `verifier/variants/`（ALT + S1–S8）+ `verifier/check_discrimination.py` | `verifier/discrimination-report.json` + `logs/discrimination.log`：ALT（结构不同的第二套正确实现）64/64 PASS；S1 只做 v1、S2 折扣公式错、S3 硬编码金标准、S4 不锁单、S5 跳校验、S6 改测试、S7 假持久化、S8 空实现 —— 各自 FAIL 且命中 `must_fail` |
| 5. 附来源与授权说明 | `LICENSE`、`SOURCES.md`、`THIRD-PARTY.md`、`UNIQUENESS.md`、`SOURCES` 段落于 TASK/DESIGN | 全部原创 + 固定种子合成（无真实数据/凭证/PII/第三方素材）；MIT + 明确允许 AI 训练/评测/改写（双语）；electron/jsdom 仅 devDependencies 不随包分发 |

## 4. 实测摘要（真实数字，详见 `solution/BENCHMARKS.md` 与 `logs/`）

- initial：`npm test` 20/20；真实 Electron 冒烟 exit=0 / png 17,923B / consoleErrors=0；verifier **23/64**（R=21/21、S=2/3、B=0/30、C=0/10；41 项设计失败）。
- reference：`npm test` 20/20；冒烟 exit=0 / png 25,384B / consoleErrors=0；verifier **64/64**（B=30/30、C=10/10、R=21/21、S=3/3）。
- discrimination：ALT **64/64 PASS**；S1–S8 全部按 `must_fail` FAIL。
- `tools/check_package.py --no-write`：`4/4 parts present` + `manifest: ok`。
- 判分器自有依赖（`verifier/node_modules/jsdom 24.1.3`）与被测 workspace 隔离；判分过程不写被测 workspace（userData 用临时目录）。

## 5. 环境与限制（如实披露）

- 实测环境为 Windows 11 + Node v22.23.2 + Electron 31.7.7（内置 Chromium 126）+ jsdom 24.1.3；**本机无 Docker/make**：全部证据来自原生环境，未提供/未执行 Docker 镜像或 Makefile（题目不要求容器）。
- S01 真实 Electron 冒烟需要桌面会话/窗口截图能力（Windows 本机实测 1.1–1.2s 完成，exit 0）；无显示设备的纯 Linux 容器里需 xvfb 等虚拟显示（未在本包实测，不在承诺范围）。
- `verifier/report.json` 的 `target` 字段为打包时路径；在不同目录复跑时仅 `target` 字段会变（判分逻辑与检查结果一致）。
- 包内所有人物/宠物/电话/金额均为虚构合成，不对应任何真实数据。


## V2 修订（rework）— 真实独立模型试做

- `trial/model-trial/`：独立模型试做完整证据（README、prompt.txt、transcript.json sha256 `e9ecaae6895085efb46a4742877eb1ebdc21e4da65741a3f0f7757ae53f5a482`、process.md、session-meta.json、changed-files.json、diff.patch、workspace-final.sha256、verifier-report.json、safety-scan.json、scan_transcript.py）。
- 结果：**64/64 PASS**（官方 verifier/run_verifier.py（node harness + npm test + 真实 Electron 冒烟，64 项：B30/C10/R21/S3），? s）；失败记录：无失败（64/64 PASS）。
- 反作弊：`audit/ANTI_CHEAT.md`（沙箱外路径 0 / 禁用路径 0 / 联网 0 / 非允许依赖 0，frozen_ok=True）；`records/` 记录 token 实测与时间戳；`logs/model-trial.log` 为原始判分输出。
