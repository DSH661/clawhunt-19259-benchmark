# THIRD-PARTY.md — 第三方组件清单（#10246）

## 1. 随包分发（redistributed in this package）

**无。** 本包不包含任何第三方源码、素材、字体、图片、音频、视频或数据文件；`MANIFEST.sha256` 覆盖的每个文件均为原创（见 `SOURCES.md`）。

## 2. 不随包分发、由包管理器安装的依赖

| 名称 | 版本 | 用途 | 许可证 | 安装方式 | 是否进 MANIFEST |
|---|---|---|---|---|---|
| electron | 31.7.7 | 桌面应用运行时（`task/initial`、`solution/reference` 的 devDependency；`verifier` 的 S01 冒烟会启动它） | MIT（含 Chromium/Node 等组件的各自开源许可，见 Electron 发行说明） | `npm ci`（`.npmrc` 指定 `electron_mirror=https://npmmirror.com/mirrors/electron/`） | 否（`node_modules/` 被排除） |
| jsdom | 24.1.3 | 无头 DOM 测试环境（workspace 的 `tests/harness/boot.cjs` 与判分器自有 `verifier/node_modules`） | MIT | `npm ci`（判分器：`cd verifier && npm ci`） | 否 |

说明：
- `package-lock.json`（initial/reference）与 `verifier/package-lock.json` 锁定上述依赖的精确版本与完整性哈希；`package.json` 的 `allowScripts: {"electron@31.7.7": true}` 仅放行 Electron 的二进制下载 postinstall。
- 被测实现**零运行时依赖**（`dependencies` 为空）：主进程只用 Node 内置 `fs/path/electron`，渲染器纯原生 DOM，无第三方框架/图标库/字体。

## 3. 平台/工具

- 构建与判分仅使用 Python 3.12 标准库（`verifier/*.py`、`tools/*.py`）、Node 22（`node --test`、`checks.cjs` 依赖 jsdom）与 Electron 31.7.7（S01 冒烟 / 真实交互证据）。
- 包内未使用、未分发 Docker 镜像、WSL 或系统级软件包。
