#!/usr/bin/env python3
"""#10246 宠物寄养店「寄养订单与每日照护」模块 — 独立判分器入口（64 项）。

用法（在题包根或任意目录）:
    python verifier/run_verifier.py --target task/initial       --out verifier/initial-report.json
    python verifier/run_verifier.py --target solution/reference --out verifier/report.json
调试用可选参数: --skip-npm-test  --no-smoke（正式结果不带这两个参数）

做三件事:
  1) 调 `node verifier/harness/checks.cjs <target>`：B01–B30（新功能金标准）+ C01–C10（全链路/一致性/安全/UI）
     + S02（jsdom 黑盒启动与旧版四视图）+ S03（性能预算），共 42 项。checks.cjs 只走 window.petShop.invoke
     信封、DOM、userData/data/*.json 与 fs 侦察；期望值按 TASK.md 规格在判分器内独立计算。
  2) R 组 21 项：R00 对 tests/legacy/behaviors.test.js 与 tests/harness/boot.cjs 做 goldens 逐字节比对；
     R01–R20 在目标 workspace 实跑 `npm test` 并解析 TAP（L01–L20）。
  3) S01：在目标 workspace 实跑 `npm run smoke`（真实 Electron），要求 exit=0、PNG 非空、consoleErrors=0。

判分器不修改被测源码（smoke 会在目标下写 smoke-out/，npm test 用系统临时目录）。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

VERIFIER = Path(__file__).resolve().parent
PKG = VERIFIER.parent
GOLDENS = VERIFIER / 'goldens' / 'tests'
POLICY = 'b5-electron-feature-10246-v1'
EXPECTED_IDS = (
    [f'B{i:02d}' for i in range(1, 31)]
    + [f'C{i:02d}' for i in range(1, 11)]
    + ['R00'] + [f'R{i:02d}' for i in range(1, 21)]
    + ['S01', 'S02', 'S03']
)
GOLDEN_FILES = [
    ('tests/legacy/behaviors.test.js', 'behaviors.test.js'),
    ('tests/harness/boot.cjs', 'boot.cjs'),
]
R_TITLES = {
    'R01': 'L01 pets:create 创建宠物返回 PET-0001 并落盘（目标 workspace 实跑）',
    'R02': 'L02 pets:list 排序与 query 过滤（目标 workspace 实跑）',
    'R03': 'L03 pets:update 更新字段（目标 workspace 实跑）',
    'R04': 'L04 pets:delete 删除/被订单引用 PET_HAS_ORDERS（目标 workspace 实跑）',
    'R05': 'L05 pets:create 校验（目标 workspace 实跑）',
    'R06': 'L06 nextVaccineDate 校验（目标 workspace 实跑）',
    'R07': 'L07 cages:create 与重复/非法校验（目标 workspace 实跑）',
    'R08': 'R08 cages:update/delete 与 CAGE_IN_USE（目标 workspace 实跑）',
    'R09': 'L09 cages:list 按 code 升序（目标 workspace 实跑）',
    'R10': 'L10 orders:create nights 与日租快照（目标 workspace 实跑）',
    'R11': 'L11 orders:create 日期校验（目标 workspace 实跑）',
    'R12': 'L12 orders:create 引用校验（目标 workspace 实跑）',
    'R13': 'L13 orders:create 重叠规则（含相邻）（目标 workspace 实跑）',
    'R14': 'L14 orders:cancel 状态机与释放重叠（目标 workspace 实跑）',
    'R15': 'L15 orders:list 过滤与附带 petName/cageCode（目标 workspace 实跑）',
    'R16': 'L16 dashboard:summary 计数（目标 workspace 实跑）',
    'R17': 'L17 持久化与重启 seq 延续（目标 workspace 实跑）',
    'R18': 'L18 orders.json 损坏从 .bak 恢复（目标 workspace 实跑）',
    'R19': 'L19 渲染器：宠物表单新增→DOM/存储更新、无 window.require（目标 workspace 实跑）',
    'R20': 'L20 渲染器：订单行渲染与取消按钮（目标 workspace 实跑）',
}
R_TITLES['R08'] = 'L08 cages:update/delete 与 CAGE_IN_USE（目标 workspace 实跑）'
S01_TITLE = '真实 Electron 启动冒烟（npm run smoke：exit=0、PNG 非空、consoleErrors=0）'
S02_TITLE = 'jsdom 黑盒启动零 console 错误 + 旧版四视图（总览/宠物/笼位/订单）导航可见且互斥'
S03_TITLE = '性能预算：200 次 care:upsert + 30 次 reports:monthly + 50 次 orders:list 在 jsdom 内总耗时 < 4000ms（全部 ok）'
R00_TITLE = '既有测试与 harness 与包内 goldens 逐字节一致'


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def run_cmd(cmd, cwd=None, timeout=900, env=None):
    e = dict(os.environ)
    if env:
        e.update(env)
    return subprocess.run(cmd, cwd=str(cwd) if cwd else None, capture_output=True, text=True,
                          timeout=timeout, encoding='utf-8', errors='replace', env=e)


def npm_bin():
    return 'npm.cmd' if os.name == 'nt' else 'npm'


def check_entry(cid, group, title, ok, evidence=''):
    return {'id': cid, 'group': group, 'title': str(title), 'ok': bool(ok), 'evidence': str(evidence)[:320]}


def run_node_checks(target: Path, checks: list):
    """① node checks.cjs → B01–B30, C01–C10, S02, S03"""
    cmd = ['node', str(VERIFIER / 'harness' / 'checks.cjs'), str(target)]
    try:
        r = run_cmd(cmd, timeout=900)
        out = r.stdout or ''
        err = r.stderr or ''
    except Exception as e:  # timeout / spawn error
        out, err = '', 'spawn-error: ' + str(e)
    data = None
    for line in reversed(out.splitlines()):
        s = line.strip()
        if s.startswith('{') and s.endswith('}'):
            try:
                data = json.loads(s)
                break
            except Exception:
                continue
    got = {}
    fatal = None
    if isinstance(data, dict):
        fatal = data.get('fatal')
        for c in data.get('checks') or []:
            if isinstance(c, dict) and c.get('id'):
                got[c['id']] = c
    # 预期的 42 项必须齐全；缺失的按 FAIL 记录（保证报告恒为 64 项）
    expected = [f'B{i:02d}' for i in range(1, 31)] + [f'C{i:02d}' for i in range(1, 11)] + ['S02', 'S03']
    for cid in expected:
        c = got.get(cid)
        if c is None:
            checks.append(check_entry(cid, cid[0] if cid[0] in ('B', 'C') else 'S',
                                      f'missing check {cid}（checks.cjs 未返回）', False,
                                      ('fatal: ' + str(fatal)[:200]) if fatal else (err[-200:] if err else 'missing')))
        else:
            grp = c.get('group') or ('B' if cid.startswith('B') else 'C' if cid.startswith('C') else 'S')
            checks.append(check_entry(cid, grp, c.get('title', cid), bool(c.get('ok')), c.get('evidence', '')))


def run_regression(target: Path, checks: list, skip_npm_test=False):
    """② R00 goldens 逐字节 + R01–R20 npm test TAP 实跑"""
    details = []
    all_same = True
    for rel, golden_name in GOLDEN_FILES:
        tfile = target / rel
        gfile = GOLDENS / golden_name
        if not tfile.is_file():
            all_same = False
            details.append(f'{rel}: missing')
        elif not gfile.is_file():
            all_same = False
            details.append(f'{golden_name}: golden missing')
        elif sha256_file(tfile) != sha256_file(gfile):
            all_same = False
            details.append(f'{rel}: sha256 mismatch')
    ev = f'files={len(GOLDEN_FILES)}' + ('' if all_same else ' :: ' + '; '.join(details))
    checks.append(check_entry('R00', 'R', R00_TITLE, all_same, ev))

    tap = {}
    npm_err = ''
    if not skip_npm_test:
        try:
            r = run_cmd([npm_bin(), 'test'], cwd=target, timeout=600)
            text = (r.stdout or '') + '\n' + (r.stderr or '')
            for m in re.finditer(r'^(ok|not ok)\s+\d+\s+-\s+(L\d{2})\b[^\n]*$', text, re.M):
                tap[m.group(2)] = (m.group(1) == 'ok')
            if not tap:
                npm_err = (r.stderr or r.stdout or '').strip().replace('\n', ' ')[:180]
        except Exception as e:
            npm_err = 'npm-test-error: ' + str(e)
    for i in range(1, 21):
        lid = f'L{i:02d}'
        rid = f'R{i:02d}'
        if skip_npm_test:
            checks.append(check_entry(rid, 'R', R_TITLES[rid], False, 'skipped (--skip-npm-test)'))
            continue
        ok = bool(tap.get(lid, False))
        ev = f'tap={lid}:{"ok" if ok else "fail/missing"}'
        if not ok and npm_err:
            ev += ' :: ' + npm_err[:150]
        checks.append(check_entry(rid, 'R', R_TITLES[rid], ok, ev))


def run_smoke(target: Path, checks: list, no_smoke=False):
    """③ S01 真实 Electron 冒烟：在目标 workspace 实跑 npm run smoke（exit=0 / PNG 非空 / consoleErrors=0）"""
    if no_smoke:
        checks.append(check_entry('S01', 'S', S01_TITLE, False, 'skipped (--no-smoke)'))
        return
    try:
        env = {'ELECTRON_DISABLE_SECURITY_WARNINGS': '1'}
        r = run_cmd([npm_bin(), 'run', 'smoke'], cwd=target, timeout=240, env=env)
        out = (r.stdout or '') + (r.stderr or '')
    except Exception as e:
        checks.append(check_entry('S01', 'S', S01_TITLE, False, 'spawn-error: ' + str(e)[:180]))
        return
    lines = [ln for ln in out.splitlines() if ln.strip()]
    evidence = lines[-1].strip() if lines else ''
    m_png = re.search(r'png=(\d+)', out)
    png_bytes = int(m_png.group(1)) if m_png else 0
    ok = (r.returncode == 0 and 'smoke: exit=0' in out and 'consoleErrors=0' in out
          and 'shot=true' in out and png_bytes > 1000)
    if not ok:
        smoke_line = next((ln.strip() for ln in lines if ln.strip().startswith('smoke:')), '')
        evidence = (smoke_line or evidence or 'no output') + f' rc={r.returncode}'
    checks.append(check_entry('S01', 'S', S01_TITLE, ok, evidence[:320]))


def main():
    ap = argparse.ArgumentParser(description='#10246 independent verifier (64 checks)')
    ap.add_argument('--target', required=True, help='workspace directory (task/initial or solution/reference or variant ws)')
    ap.add_argument('--out', default=None, help='report json path (default verifier/report.json)')
    ap.add_argument('--skip-npm-test', action='store_true', help='debug only: skip npm test')
    ap.add_argument('--no-smoke', action='store_true', help='debug only: skip npm run smoke')
    args = ap.parse_args()

    target = Path(args.target).resolve()
    checks = []
    t0 = time.time()
    run_node_checks(target, checks)
    run_regression(target, checks, skip_npm_test=args.skip_npm_test)
    run_smoke(target, checks, no_smoke=args.no_smoke)

    # 兜底：常量化补齐（理论不会缺），并按 id 排序
    by_id = {c['id']: c for c in checks}
    for cid in EXPECTED_IDS:
        if cid not in by_id:
            grp = cid[0] if cid[0] in ('B', 'C', 'R') else 'S'
            by_id[cid] = check_entry(cid, grp, f'missing check {cid}', False, 'not produced')
    ordered = [by_id[cid] for cid in EXPECTED_IDS]

    groups = {}
    for c in ordered:
        g = groups.setdefault(c['group'], {'passed': 0, 'failed': 0, 'total': 0})
        g['total'] += 1
        g['passed' if c['ok'] else 'failed'] += 1
    for k in ('B', 'C', 'S', 'R'):
        groups.setdefault(k, {'passed': 0, 'failed': 0, 'total': 0})
    passed = sum(1 for c in ordered if c['ok'])
    failed = len(ordered) - passed
    try:
        target_label = target.relative_to(PKG.resolve()).as_posix()
    except Exception:
        target_label = target.as_posix()
    report = {
        'policy': POLICY,
        'target': target_label,
        'expected_total': len(EXPECTED_IDS),
        'summary': {'total': len(ordered), 'passed': passed, 'failed': failed, 'all_ok': failed == 0, 'groups': groups},
        'checks': ordered,
    }
    out_path = Path(args.out).resolve() if args.out else (VERIFIER / 'report.json')
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n')

    def gtxt(g):
        return f"{g['passed']}/{g['total']}"
    try:
        shown = os.path.relpath(str(out_path), os.getcwd())
    except Exception:
        shown = str(out_path)
    print('groups: ' + ' | '.join(f'{k}={gtxt(groups[k])}' for k in ('B', 'C', 'R', 'S')))
    print(f'TOTAL: {passed}/{len(ordered)} passed, {failed} failed -> {shown}')
    if failed:
        print('failed: ' + ', '.join(c['id'] for c in ordered if not c['ok']))
    return 0 if failed == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
