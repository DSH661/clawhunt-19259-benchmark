# 反作弊审计（ANTI_CHEAT）— #19259 / 题号 #10246

## V1 题包级反作弊（既有）

- 判分器独立：`verifier/` 不 import 被测站点/应用（10154 仅以无头 Chrome 黑盒加载站点；19259 仅通过 `window.petShop.invoke` 信封、DOM、`data/*.json` 与真实 Electron 冒烟），期望值由独立 oracle / 独立断言计算。
- 冻结文件：`tests/legacy/*`、`tests/harness/boot.cjs`、`shared/ipc-contract.js`（19259）与 `task/data`、规格文档（10154）在初始/参考间不变，由 verifier 逐字节核对。
- 判别与变异：`verifier/check_discrimination.py` 的偷懒变体必须 FAIL 且命中 must_fail、第二套正确实现必须 PASS（见 `verifier/discrimination-report.json`）；`verifier/report.json` 与 `verifier/starter-report.json` 等原始报告保留。
- 合成数据/素材与原创来源声明见 `SOURCES.md`、`LICENSE`（MIT + 中英文 AI 训练/评测/改写授权）、`UNIQUENESS.md`。

## V2 真实模型试做反作弊审计（回应验收第 5 条 / V1 复核意见）

- **独立会话与沙箱隔离**：全新 OpenCode 会话 `ses_d3365ec54ffejxBUiadraCzqn2`（agent `build`，模型 `opencode-go/deepseek-v4.1-flash#max`）在 `trials\19259\model-trial-1` 中运行；沙箱仅含 task/TASK.md、task/docs/{baseline.md,repro.md}、workspace/（task/initial 副本，31 文件，git commit ca9a232；node_modules 目录联接预装 electron 31.7.7 / jsdom 24.1.3，离线可用），**没有** `solution/`、`verifier/`、oracle/goldens、报告或其他 build 产物；prompt 明确只读写沙箱、禁止联网、禁止新依赖、约 45 分钟预算。
- **transcript 静态扫描**（`trial/model-trial/safety-scan.json`，脚本 `scan_transcript.py`；逐条检查 71 次工具调用的路径、shell 命令与写入内容）：
  - 沙箱外路径访问 **0**；参考解/判分器/答案/凭证/其他 build 产物路径命中 **0**；
  - 实际联网 **0**；非允许第三方依赖 **0**；
  - 冻结文件/素材未改（`frozen_ok=True`；10154：`task/TASK.md`、`task/docs/*`、`task/data/*`；19259：`tests/legacy/behaviors.test.js`、`tests/harness/boot.cjs`、`shared/ipc-contract.js`、`package.json` 的 `npm test` 脚本与依赖声明）。
- **判分独立性**：模型离场后由官方 `verifier/run_verifier.py` 在独立副本/环境黑盒判分：**64/64 PASS**（9.8 s）；失败项（无）如实保留在 `trial/model-trial/verifier-report.json` 与 `logs/model-trial.log`。
- **失败记录保留**：模型试做最终判分 64/64 PASS（无失败（64/64 PASS））；初始空提交基线 FAIL 记录保留；无删改。
