# Token 记录（tokens）— #19259 / 题号 #10246（V2）

V2 真实模型试做 token 为 **OpenCode 会话库实测原始值**（`~/.local/share/opencode/opencode.db` 只读导出，未做任何字符估算）。

| 项 | 值 |
|---|---:|
| 会话 | `ses_d3365ec54ffejxBUiadraCzqn2` |
| 模型 | `opencode-go/deepseek-v4.1-flash#max` |
| input | 245,173 |
| output | 53,333 |
| reasoning | 57,694 |
| cache_read | 4,167,424 |
| cache_write | 0 |
| cost | 0.0 |
| 耗时 | 673.7 s（2026-12-31T14:56:19.374Z → 2026-12-31T15:07:33.072Z） |
| 消息 / parts / 工具调用 | 48 / 114 / 71（{"read": 7, "ctx_execute": 24, "shell": 19, "write": 10, "edit": 11}） |

明细：`trial/model-trial/session-meta.json`、`trial/model-trial/transcript.json`（逐轮 tokens）。
