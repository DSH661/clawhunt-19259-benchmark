# repro.md — 环境、启动与复现步骤

## 1. 环境

- 实测环境：Windows 11 x64（10.0.26100）、Node **v22.23.2**（加入 PATH）、npm 12.0.2、Electron **31.7.7**（内置 Chromium 126 / Node 20.18）、jsdom **24.1.3**（仅测试）；locale zh-CN。
- 无需数据库、账号、外部服务；**不需要 Docker**（Dockerfile/Makefile 未提供；本包全部命令在原生 Node/Electron 环境执行并留证）。
- 网络：`npm ci` 需要 npm registry；Electron 二进制默认从 GitHub Releases 下载，若不可达使用 `.npmrc` 里的镜像 `electron_mirror=https://npmmirror.com/mirrors/electron/`。运行与判分阶段不需要网络。
- 判分器依赖：`verifier/package.json` 自行声明 `jsdom 24.1.3`（`verifier/node_modules`，与被测 workspace 不共享；在干净环境可 `cd verifier && npm ci` 重建）。

## 2. 初始 workspace 启动（干净拷贝后）

```powershell
cd task\initial
npm ci                              # 或 npm install；Electron 二进制若未装上：node node_modules\electron\install.js
npm test                            # → tests 20 / pass 20 / fail 0
npm run smoke                       # → smoke: exit=0 secs=1.2 marker=true shot=true png=17923 consoleErrors=0
# 真实开窗（需桌面会话）：
npm start
```

复现 seed 数据并真实探索界面：

```powershell
python tools\gen_seed.py --write-userdata C:\temp\petshop-seed
$env:PETSHOP_USER_DATA='C:\temp\petshop-seed'; cd task\initial; npm start
```

## 3. 独立判分（verifier）

在包根执行（无需先 cd 到 workspace）：

```powershell
python verifier\run_verifier.py --target task\initial      --out verifier\initial-report.json   # 期望 23/64（B=0/30 C=0/10 R=21/21 S=2/3）
python verifier\run_verifier.py --target solution\reference --out verifier\report.json         # 期望 64/64（B=30/30 C=10/10 R=21/21 S=3/3）
```

- `run_verifier.py` 做三件事：① `node verifier/harness/checks.cjs <target>`（B/C/S02/S03 共 42 项，只走 `window.petShop.invoke` 信封、DOM、`data/*.json`、fs 侦察；期望值在本判分器内按 TASK.md 规格独立计算）；② R 组：`tests/legacy/behaviors.test.js` 与 `tests/harness/boot.cjs` 对 `verifier/goldens/tests/` 逐字节比对（R00）+ `npm test` 实跑解析 TAP（R01–R20）；③ S01：`npm run smoke` 真实 Electron 冒烟（exit 0、PNG、consoleErrors=0）。
- 可选参数：`--skip-npm-test`、`--no-smoke`（仅调试用；正式结果不带这两个参数）。
- 判分器不给被测 workspace 写任何文件（userData 用系统临时目录）。

## 4. 判别套件（偷懒变体 vs 第二套正确实现）

```powershell
python verifier\check_discrimination.py              # 9 个变体：ALT 必须 64/64 PASS，S1–S8 必须 FAIL 且命中各自 must_fail
python verifier\check_discrimination.py --only ALT   # 调试单个变体
```

流程：把 `solution/reference` 拷到 `verifier/.work/disc/<vid>/ws`（排除 node_modules），应用 `verifier/variants/<dir>/variant.json` 的 `delete`/`files` 覆盖，`node_modules` 用目录联接指向 reference 的 `node_modules`，再跑 `run_verifier.py`，按 `expected_overall` / `must_fail` / `must_pass` 断言；结果写 `verifier/discrimination-report.json`。

## 5. 题包自检与 MANIFEST

```powershell
python tools\gen_seed.py --check            # 固定种子数据逐字节一致
python tools\check_package.py               # 四部分自检 + 写 package-report.json + 校验 MANIFEST
python tools\make_manifest.py               # 生成 MANIFEST.sha256
python tools\check_package.py --no-write    # 复验：4/4 parts present + manifest: ok (N files, 0 missing, 0 extra, 0 mismatched)
```

## 6. 干净目录全链路复现（clean-repro）

记录见 `logs/clean-repro.log`：把题包（不含 node_modules / .work / logs 之外的构建垃圾）拷到全新临时目录 → 分别对 initial 与 reference 执行 `npm ci`（Electron 二进制走镜像/缓存）→ `npm test` 两次（20 pass ×2）→ `node verifier/run_verifier.py --target solution/reference`（64/64）→ `python tools/check_package.py --no-write`（4/4 parts present + manifest: ok）→ 末行 `# clean-repro: OK`。

## 7. 真实 Electron 交互 / 截图证据（W1 环境）

- 真实冒烟截图：`logs/smoke-initial.png`（17,923 B）、`logs/smoke-reference.png`（25,384 B）；日志 `logs/smoke-*.log`。
- 真实 Electron 真实交互（Playwright `_electron.launch` + 独立 Electron 31.7.7 运行时 + 隔离 `--user-data-dir`）：见 `logs/electron-ui.log` 与 `verifier/evidence/electron-ui-*.json/png`（由配套辅助环境 `build\19259\env` 产出，脚本 `env\scripts\electron_ui_test.cjs`；不在题包内分发 276MB 运行时）。
