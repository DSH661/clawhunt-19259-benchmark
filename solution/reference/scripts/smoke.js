/* 真实启动冒烟：以 PETSHOP_SMOKE=1 拉起真实 Electron，等待开窗标记、console 错误统计与页面截图。 */
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.resolve(__dirname, '..');
const outDir = process.env.SMOKE_OUT || path.join(root, 'smoke-out');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const userData = process.env.PETSHOP_USER_DATA || fs.mkdtempSync(path.join(os.tmpdir(), 'petshop-smoke-'));

const t0 = Date.now();
const electronCli = path.join(root, 'node_modules', 'electron', 'cli.js');
if (!fs.existsSync(electronCli)) {
  console.error('electron cli not found — run npm install first');
  process.exit(2);
}
const child = spawn(process.execPath, [electronCli, '.'], {
  cwd: root,
  env: Object.assign({}, process.env, {
    PETSHOP_SMOKE: '1',
    PETSHOP_SMOKE_OUT: outDir,
    PETSHOP_SMOKE_WAIT_MS: '45000',
    PETSHOP_USER_DATA: userData,
    ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
  }),
  stdio: ['ignore', 'pipe', 'pipe'],
});
let stderr = '';
child.stdout.on('data', (d) => process.stdout.write(d));
child.stderr.on('data', (d) => { stderr += d.toString(); });

const timer = setTimeout(() => {
  console.error('smoke: TIMEOUT');
  try { child.kill('SIGKILL'); } catch (e) { /* ignore */ }
  process.exit(1);
}, 90000);

child.on('exit', (code) => {
  clearTimeout(timer);
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  const marker = path.join(outDir, 'smoke-marker.txt');
  const shot = path.join(outDir, 'smoke-page.png');
  const consoleLog = path.join(outDir, 'smoke-console.log');
  const pngBytes = fs.existsSync(shot) ? fs.statSync(shot).size : 0;
  const consoleErrors = fs.existsSync(consoleLog)
    ? fs.readFileSync(consoleLog, 'utf8').split('\n').filter((l) => l.startsWith('error '))
    : [];
  const ok = code === 0 && fs.existsSync(marker) && pngBytes > 1000 && consoleErrors.length === 0;
  console.log(`smoke: exit=${code} secs=${secs} marker=${fs.existsSync(marker)} shot=${fs.existsSync(shot)} png=${pngBytes} consoleErrors=${consoleErrors.length}`);
  if (consoleErrors.length) console.log(consoleErrors.slice(0, 10).join('\n'));
  if (stderr.trim()) console.error('stderr tail:', stderr.slice(-500));
  process.exit(ok ? 0 : 1);
});
