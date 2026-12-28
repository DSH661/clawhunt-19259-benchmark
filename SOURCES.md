# SOURCES.md — 来源与授权说明（#10246）

## 1. 总声明

- 本包内 **全部内容为原创**：任务说明（`task/TASK.md`、`task/docs/`）、初始 workspace（`task/initial/`）、参考解（`solution/`）、独立判分器（`verifier/`）、判别变体（`verifier/variants/`）、goldens、fixtures、日志与文档，均由本包作者为 ClawHunt 订单 #19259（题号 #10246，Electron 桌面端 · 功能开发 · 中等）专门创作。
- **数据全部为合成/虚构**：宠物名、品种、主人姓名、电话（`138…`/`139…` 预留段）、日期、金额、笼位、寄养订单、照护记录、CSV 导入样例均为代码生成的虚构数据；**不含任何真实生产数据、真实个人信息（PII）、有效凭证、密钥或无权对外交付的第三方内容**。
- **授权**：MIT License，并**明确允许 AI 模型训练、评测与改写加工**（见 `LICENSE` 英文/中文双语授权段）。商用、再分发、改写无需另行许可。
- **运行时/开发期依赖**：`electron@31.7.7` 与 `jsdom@24.1.3` 仅作为 devDependencies 由 `package.json` 声明、由 `npm ci` 从公共 npm registry 安装，**不随本包分发**（`node_modules/` 不进 `MANIFEST.sha256`）。其许可证（MIT）与版权归各自作者，见 `THIRD-PARTY.md`。

## 2. 逐项来源

| 内容 | 位置 | 来源 | 授权 |
|---|---|---|---|
| 任务说明与三轮评审反馈 | `task/TASK.md` | 原创（作者编写的虚构业务委托与规格） | MIT + AI 训练/评测/改写 |
| 初始 workspace「宠物寄养店台账」既有系统 | `task/initial/**` | 原创（Electron 31 + Node 22，纯原生 JS/HTML/CSS，无框架、无第三方运行时代码） | MIT + AI 训练/评测/改写 |
| 参考解（新模块 6 个领域文件 + IPC/渲染器修改） | `solution/reference/**`、`solution/reference-solution.patch` | 原创 | MIT + AI 训练/评测/改写 |
| 设计/基准文档 | `solution/DESIGN.md`、`solution/BENCHMARKS.md`、`task/docs/*`、`README.md` | 原创（数字来自真实运行日志） | MIT + AI 训练/评测/改写 |
| 独立判分器 | `verifier/run_verifier.py`、`verifier/harness/{lib.cjs,checks.cjs}`、`verifier/check_discrimination.py`、`verifier/goldens/**` | 原创（判分器自实现启动库与规格计算，不 import 被测实现） | MIT + AI 训练/评测/改写 |
| 判别变体（ALT + S1–S8） | `verifier/variants/**` | 原创（ALT 为第二套正确实现；S1–S8 为偷懒/错误实现） | MIT + AI 训练/评测/改写 |
| 固定种子数据 | `fixtures/seed-data.json`、`fixtures/import-clean.csv`、`fixtures/import-dirty.csv` | 原创（`tools/gen_seed.py`，seed=10246，LCG 确定性生成；虚构宠物/姓名/电话） | MIT + AI 训练/评测/改写 |
| 既有 20 项测试与无头启动器 | `task/initial/tests/**`（reference 与 verifier goldens 逐字节相同） | 原创 | MIT + AI 训练/评测/改写 |
| 验收 rubric | `rubric.md`、`rubric.json` | 原创（37 条，按视觉/功能/定量/回归与安全/交互与性能分类） | MIT + AI 训练/评测/改写 |
| 日志与证据 | `logs/**`、`verifier/evidence/**` | 本包真实运行的原始输出/截图（Node 22.23.2 / Electron 31.7.7） | MIT + AI 训练/评测/改写 |

## 3. 合规核对

- **无真实数据**：所有宠物、主人、电话、订单、金额均为合成；电话使用 `1380000xxxx`/`139…` 虚构号段，不对应真实用户。
- **无有效凭证**：包内不含任何 API key、token、密码、cookie、webhook secret 或证书；`agent.env` 等凭证不在包内。
- **无个人隐私**：无真实姓名、地址、证件号、设备标识、位置轨迹。
- **无第三方争议素材**：无图片/字体/音频/视频第三方文件；界面图标与图形均为 CSS/文本；无外链 CDN。
- **开源依赖**：`electron`（MIT）、`jsdom`（MIT）仅由 npm 安装，不复制进包。
- **可追溯**：固定种子生成器 `tools/gen_seed.py`（`--check` 逐字节校验）与 `logs/` 原始输出保证所有数据/数字可复现。
