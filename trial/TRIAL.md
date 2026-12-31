# TRIAL.md — 模型试做记录（#19259《宠物寄养店「寄养订单与每日照护」模块》Electron 桌面端功能开发，rework v2）

> 对应验收标准 5「交付前完成一次模型试做与反作弊审计并附记录」。
> **V2 修订（回应 V1 复核意见「脚本测试无法替代投标约定的真实模型试做」）**：在授权隔离沙箱中完成了一次**真实、独立、可核验的 LLM 模型试做**，并保留失败记录与安全限制。
> 机器可读：`trial/trial.json`；完整证据：`trial/model-trial/`（README、prompt、transcript、process.md、session-meta、changed-files、diff.patch、workspace-final.sha256、verifier-report、safety-scan）；
> 原始判分输出：`logs/model-trial.log`。

## 0. 真实模型试做结论速览（全部实测，非估算）

| 项目 | 实测值 |
|---|---|
| 试做模型 | `opencode-go/deepseek-v4.1-flash`（provider `opencode-go`，variant `max`） |
| 运行器 / agent | OpenCode `2.7.0`，agent `build`；独立新会话 `ses_d3365ec54ffejxBUiadraCzqn2`（新上下文，无历史对话/答案提示） |
| 授权沙箱 | `trials\19259\model-trial-1`（task/TASK.md、task/docs/{baseline.md,repro.md}、workspace/（task/initial 副本，31 文件，git commit ca9a232；node_modules 目录联接预装 electron 31.7.7 / jsdom 24.1.3，离线可用）；无参考解/判分器） |
| 开始 / 进入 idle（UTC） | `2026-12-31T14:56:19.374Z` → `2026-12-31T15:07:33.072Z`（673.7 s；`idle_outcome=succeeded`） |
| 真实过程规模 | 48 条消息、114 parts、**71 次工具调用**（{"read": 7, "ctx_execute": 24, "shell": 19, "write": 10, "edit": 11}） |
| Token（OpenCode 会话数据库原始字段） | input **245,173** / output **53,333** / reasoning **57,694** / cache_read **4,167,424** / cache_write 0 |
| 模型改动 | 10 文件（4 改 + 6 增），diff.patch 97,580 字节；最终 workspace 28 文件 |
| 独立判分（模型离场后） | 官方 verifier/run_verifier.py（node harness + npm test + 真实 Electron 冒烟，64 项：B30/C10/R21/S3）：**64/64 PASS**（9.8 s）；失败：无 |
| 失败记录 | 无失败（64/64 PASS）；初始基线空提交 FAIL 记录保留在原 verifier/starter-report / initial-report 中 |

## 1. 真实过程与可核验产物

- 完整原始 `transcript.json`（682,528 字节，sha256 `e9ecaae6895085efb46a4742877eb1ebdc21e4da65741a3f0f7757ae53f5a482`，与 `transcript-manifest.json` 一致）、`process.md`、`session-meta.json`、`changed-files.json`、`diff.patch`、`workspace-final.sha256`。
- 模型在沙箱内自测后自行收尾；模型离场后由官方 verifier 在独立环境黑盒判分：64/64 PASS（9.8 s）。
- 反作弊扫描：沙箱外路径 0 / 禁用路径 0 / 联网 0 / 非允许依赖 0；`frozen_ok=True`（详见 `trial/model-trial/safety-scan.json`）。
- 原 V1 交付的 starter/reference 实测记录（`verifier/starter-report.json`/`initial-report.json`、`verifier/report.json`、判别与变异报告、原始日志）保持不变，作为题包质量基线。
