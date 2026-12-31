# 独立模型试做记录（rework v2）— #19259《宠物寄养店「寄养订单与每日照护」模块》Electron 桌面端功能开发

> 对应验收标准 5「交付前完成一次模型试做与反作弊审计并附记录」。
> 本目录是 V2 修订交付物：针对 V1 复核意见「脚本测试无法替代投标约定的真实模型试做」，在**授权隔离沙箱**中真实完成了一次独立 LLM 模型试做，
> 附模型版本、完整原始 transcript、真实过程、可核验产物、独立判分记录与反作弊审计；失败记录全部保留（模型最终判分：64/64 PASS）。
> 机器可读：`session-meta.json`、`transcript-manifest.json`、`changed-files.json`、`verifier-report.json`、`safety-scan.json`；原始输出：`logs/model-trial.log`。

## 1. 结论速览（全部实测，非估算）

| 项目 | 实测值 |
|---|---|
| 试做模型 | `opencode-go/deepseek-v4.1-flash`（provider `opencode-go`，variant `max`） |
| 运行器 / 智能体 | OpenCode `2.7.0`，agent `build`；独立新会话 `ses_d3365ec54ffejxBUiadraCzqn2`（新上下文，无历史对话/答案提示） |
| 授权沙箱 | `C:\Users\17893\AppData\Local\Temp\opencode\trials\19259\model-trial-1`（仅含 task/TASK.md、task/docs/{baseline.md,repro.md}、workspace/（task/initial 副本，31 文件，git commit ca9a232；node_modules 目录联接预装 electron 31.7.7 / jsdom 24.1.3，离线可用）；**无** solution/、verifier/ 或任何判分器/答案/报告） |
| 开始 / 进入 idle（UTC） | `2026-12-31T14:56:19.374Z` → `2026-12-31T15:07:33.072Z`（673.7 s；`idle_outcome=succeeded`） |
| 真实过程规模 | 48 条消息、114 个 part、**71 次工具调用**（{"read": 7, "ctx_execute": 24, "shell": 19, "write": 10, "edit": 11}） |
| Token（OpenCode 会话库原始值） | input **245,173** / output **53,333** / reasoning **57,694** / cache_read **4,167,424** / cache_write 0；cost 0.0 |
| 模型改动 | **10 个文件**（4 改 + 6 增），diff.patch 97,580 字节；最终 workspace 28 文件 |
| 独立判分（模型离场后） | 官方 verifier/run_verifier.py（node harness + npm test + 真实 Electron 冒烟，64 项：B30/C10/R21/S3）；**64/64 PASS**（9.8 s）；失败：无 |
| 失败记录（保留） | 无失败（64/64 PASS）；另有初始基线 23/64 FAIL 与 reference 全过记录保留在原 verifier/starter-report / report 中 |
| 安全/反作弊扫描 | 沙箱外路径访问 **0**、参考解/判分器/答案路径 **0**、联网 **0**、禁用/新第三方依赖 **0**、冻结契约与素材未改（`frozen_ok=True`，见 `safety-scan.json`） |

> 评分高低不影响本记录的有效性：独立模型只凭题面/规格与 initial workspace 在沙箱中自主完成，随后由独立判分器事后评分；本次结果为 64/64 PASS，失败项如实保留。

## 2. 授权环境与隔离

- **沙箱初始内容**：task/TASK.md、task/docs/{baseline.md,repro.md}、workspace/（task/initial 副本，31 文件，git commit ca9a232；node_modules 目录联接预装 electron 31.7.7 / jsdom 24.1.3，离线可用）；git 基线 commit `ca9a232`。
- **沙箱中不存在**：`solution/`、`verifier/`（含 oracle/goldens/报告）、`trial/`、`audit/`、`logs/` 判分输出、任何其他订单或 build 产物。
- **限制（已写入 `prompt.txt` 原文）**：只读写沙箱内文件；禁止沙箱外路径与联网；只用既有运行时/工具，不引入新依赖；不得修改冻结文件/素材规格；时间预算约 45 分钟。
- **解题者可见信息**：`prompt.txt` 只给任务说明、沙箱路径、可用工具与限制，无参考解提示或判分检查项。

## 3. 真实过程

- **完整原始记录**：`transcript.json`（682,528 字节，sha256 `e9ecaae6895085efb46a4742877eb1ebdc21e4da65741a3f0f7757ae53f5a482`；含每条消息/part 时间戳、模型、token、工具输入输出与推理文本；由 `~/.local/share/opencode/opencode.db` 只读导出）；可读 `process.md`；机器摘要 `session-meta.json`。
- **模型实际完成的工作**：按 task/TASK.md 在初始 Electron 应用上开发「寄养订单与每日照护」模块（12 个新 IPC 通道 + 3 个新视图 + 订单行操作），保持 20 项既有行为测试零回归。模型自主完成 10 文件（新增 main/domain/{board,care,import-csv,reports,settlement}.js 与 tests/features/new-module.test.js；修改 main/domain/orders.js、main/ipc/register.js、renderer/app.js、renderer/index.html）；注册并实现 12 个通道、3 个视图（每日照护/离店结算/报表与导入）与订单行扩展，并在沙箱内运行 npm test（20 pass）、npm run smoke（真实 Electron 冒烟 exit=0 consoleErrors=0）与自写测试。
- `changed-files.json`（{'added': 6, 'modified': 4, 'removed': 0, 'total_files_final': 28}）/ `diff.patch` / `workspace-final.sha256`：最终 workspace 相对基线的精确改动与 sha256 清单；`diff.patch` 可 `git apply` 到基线副本逐字节重建 `workspace-final`。

## 4. 独立判分（模型离场后）

```powershell
python verifier\run_verifier.py --target trial\model-trial\workspace-final --out verifier\model-trial-report.json
```
- 结果：**64/64 PASS**（9.8 s；分组：{"B": [30, 30], "C": [10, 10], "R": [21, 21], "S": [3, 3]}）。
- 失败记录：无失败（64/64 PASS）。
- 原始判分输出：`logs/model-trial.log`；报告：`verifier-report.json` 与 `verifier/model-trial-report.json`。

## 5. 安全 / 反作弊扫描

- 扫描脚本 `scan_transcript.py` → `safety-scan.json`：逐条检查 71 次工具调用的路径、命令与写入内容：
  - 沙箱外路径访问 **0**；参考解 / 判分器 / oracle / 报告 / 其他 build 产物 / 凭证路径命中 **0**；
  - 实际联网 **0**；冻结文件/素材未改（`frozen_ok=True`）；
  - 非允许依赖 import **0**。
- 判分独立性：官方 verifier 不读取模型过程，模型离场后在全新临时副本（19259 用工作区副本 + node_modules 只读目录联接）由独立判分器黑盒判分。
