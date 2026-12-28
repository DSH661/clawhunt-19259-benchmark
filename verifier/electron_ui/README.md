# verifier/electron_ui — 真实 Electron 交互测试（配套脚本与证据说明）

本目录是**真实 Electron 交互测试**的场景脚本与说明；对应证据在 `verifier/evidence/electron-ui/` 与 `logs/electron-ui.log`。

## 1. 证据是什么

用真实 Electron 31.7.7（独立运行时 `electron.exe`，非 jsdom）启动被测应用，在**真实窗口**里用 Playwright `_electron` 驱动点击/填表/选择/提交/截图：

| 目标 | 模式 | 步骤 | 截图 | consoleErrors | pageErrors | 耗时 | 结果文件 |
|---|---|---|---|---|---|---|---|
| `pkg/task/initial` | legacy | 6/6 PASS | 5 张（PNG 17.9–35.0 KB） | 0 | 0 | 1.8s | `verifier/evidence/electron-ui/electron-ui-initial.json` |
| `pkg/solution/reference` | full | 10/10 PASS | 10 张（PNG 25.4–56.8 KB） | 0 | 0 | 2.3–6.3s（多次运行） | `verifier/evidence/electron-ui/electron-ui-reference.json` |

- legacy（initial）：首屏中文标题 + 既有 4 视图 → 表单新增宠物（PET-0001 豆豆）→ 新增笼位（CAGE-001 A-01，88 元→8800 分）→ 新建订单（ORD-0001，2026-04-01→04-09，8 晚）→ 断言 `care:list` 返回 `NOT_IMPLEMENTED`、无办理入住按钮/无新视图 → 取消订单（cancelled）。
- full（reference）：同上建数据 → 办理入住（checked_in）→ 每日照护打卡（2026-04-01/小张/早餐+清洁 → CARE-0001）→ 占用看板（2026-04-01 A-01 occupied）→ 结算预览（文本小票 `INV-20260409-001`、9 折 `-¥70.40`、合计 `¥633.60`）→ 离店结算（checked_out 锁单）→ 月报表（2026-04：A-01 8 晚/30 天/26.7%，收入 63360 分）→ 导出 CSV（`cageCode,cageType,occupiedNights,daysInMonth,occupancyRatePct` + `A-01,标准间,8,30,26.7`）。
- 实测版本（JSON `versions` 字段）：Electron 31.7.7 / Chromium 126.0.6478.234 / Node 20.18.0 / V8 12.6；locale zh-CN；`--user-data-dir` 隔离 userData。

## 2. 怎么复跑

需要辅助环境（W1 提供，位于 `build\19259\env\`，不随题包分发 276MB 运行时）：`env\scripts\electron_ui_test.cjs` + `env\lib\harness.cjs` + `env\vendor\electron\dist\electron.exe` + `env\node_modules\playwright-core`。命令：

```powershell
$node = 'node'   # Node 22 LTS（加入 PATH）
$envroot = '<build>\19259'   # 工作目录（含 env/、pkg/、coord/）
& $node "$envroot\env\scripts\electron_ui_test.cjs" --target "$envroot\pkg\solution\reference" `
    --scenario "$envroot\pkg\verifier\electron_ui\pet_boarding_ui.cjs" --out "$envroot\ui_run" --label reference
& $node "$envroot\env\scripts\electron_ui_test.cjs" --target "$envroot\pkg\task\initial" `
    --scenario "$envroot\pkg\verifier\electron_ui\pet_boarding_ui.cjs" --out "$envroot\ui_run" --label initial
```

`pet_boarding_ui.cjs` 即本目录脚本（与 `build\19259\coord\pet_boarding_ui.cjs` 相同）：`module.exports = async (ctx, info) => { ... }`，`info.mode` 由探针 `care:list` 自动判定（`NOT_IMPLEMENTED` → legacy，否则 full）；`ctx = {page, app, shot, step, sleep, expectText, log, result}`。

## 3. 与自动判分的关系

- `verifier/run_verifier.py` 的 S01 用被测 workspace 自带 `scripts/smoke.js`（`npm run smoke`，同样真实 Electron 启动 + 截图 + console 统计）作为可复跑门限；本目录的真实交互证据是独立环境（另一份 Electron 运行时 + Playwright）的加证，对应验收标准 2「环境能独立启动并稳定复现」与 3「交互验证」。
- 真实交互证据不参与 64 项计分（避免依赖未随包分发的运行时），但已纳入 `rubric.json` 的 V02/V05/V06 证据列与 `logs/electron-ui.log`。
