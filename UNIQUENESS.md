# UNIQUENESS.md — 与队列内其他单不重复声明（#10246）

本包为 ClawHunt 订单 **#19259「[客户代发] B5 功能开发·Electron 桌面端·中等·#10246」** 的专属交付，题材、领域模型、契约、数据、文案与素材均为本题原创，与队列内其他单（含同作者其他 Electron 题包如 #19980/#20190）不重复：

| 维度 | 本题（#10246） | 对比（非同单） |
|---|---|---|
| 需求类型 | **功能开发**（在既有系统上按三轮评审反馈新增模块） | #19980 为「重构迁移」（遗留单文件 → 沙箱化分层重构）；#20190 为「Django + PostgreSQL 性能优化」 |
| 业务域 | **宠物寄养店台账**：宠物档案 / 笼位（标准间·豪华间·猫别墅）/ 寄养订单 / 每日照护 / 离店结算 / 提醒 / 预约导入 / 月报 | #19980 为「设备巡检台账」；#20190 为「工单/资产分析」 |
| 新模块能力 | 办理入住状态机；按（订单,日期）合并 upsert 的照护记录（三餐/遛弯/清洁/用药/体重/异常）；按日期占用看板（occupied/cleaning/free + 占用率）；按天计费 + 7 晚 9 折 / 15 晚 85 折整数分半进位 + 附加服务（洗澡 8000/驱虫 6000/美容 12000）+ 锁单 + 发票号序列 + 文本小票/CSV 字节金标准；逾期未离店与疫苗 7 日内提醒；坏行容错 CSV 导入（`成功 k 行，失败 m 行`）；月统计报表（收入分项 + 笼位入住率） | 无重叠 |
| 数据模型 | `pets / cages / orders / care` 四个 JSON 文件（`schemaVersion:2`，各带 `seq`），`PET-0001 / CAGE-001 / ORD-0001 / CARE-0001`，发票号 `INV-YYYYMMDD-NNN` | #19980 为 devices/rounds/counters 等设备域模型 |
| IPC 契约 | 24 通道（`dashboard:summary`, `pets:*`, `cages:*`, `orders:*`, `orders:checkIn`, `orders:previewSettlement`, `orders:settle`, `orders:importCsv`, `care:*`, `board:occupancy`, `reminders:list`, `reports:monthly`, `reports:monthlyCsv`）+ 24 个错误码 + 统一信封 | 通道名、错误码集合完全不同 |
| 判分体系 | 64 项（B01–B30 新功能金标准 / C01–C10 正确性边界安全 / R00–R20 既有回归 / S01–S03 真实运行与性能）；`verifier/harness/{lib.cjs,checks.cjs}`、`goldens/tests/{boot.cjs,behaviors.test.js}`、9 个判别变体（ALT + S1–S8） | 检查 id 集合、断言与变体实现均为本题重写 |
| 文案/数据 | 全部虚构：豆豆/旺财/咪咪/小黑、王女士/张先生/李女士/赵先生、`1380000xxxx` 电话、笼位 A-01/A-02/B-01/C-01 等；`tools/gen_seed.py` seed=10246 生成 | 与 #19980（设备/巡检员/机房）、#20190（订单/客户/商品）无复用 |
| 文档/授权 | `TASK.md`（三轮反馈）、`DESIGN.md`、`BENCHMARKS.md`、`rubric.md/json`（37 条）、`LICENSE`（MIT + AI 训练/评测/改写双语）、`SOURCES.md`、`THIRD-PARTY.md` 均按本单重写 | — |

结论：本题属指定场景与题型（Electron 桌面端 · 功能开发 · 中等 · #10246），题材（宠物寄养店）、三轮反馈内容、数据模型、IPC 契约、判分检查与变体、种子数据与文案均独立创作，未复用其他订单的题面/数据/素材，不与其他单重复。
