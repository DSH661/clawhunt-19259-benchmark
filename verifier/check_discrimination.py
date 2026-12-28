#!/usr/bin/env python3
"""#10246 判别套件：9 个变体（ALT 第二套正确实现必须 64/64 PASS；S1–S8 偷懒/错误实现必须 FAIL 且命中各自 must_fail）。

用法（在题包根执行）:
    python verifier/check_discrimination.py            # 跑全部 9 个变体，写 verifier/discrimination-report.json
    python verifier/check_discrimination.py --only ALT # 调试单个变体（按 id 或目录名筛选，可多个）

流程: 把 solution/reference 拷到 verifier/.work/disc/<dir>/ws（排除 node_modules/smoke-out/.tmp）
     → 应用 variant.json 的 delete/files 覆盖 → node_modules 目录联接指向 reference 的 node_modules
     → 跑 verifier/run_verifier.py --target ws → 按 expected_overall / must_fail / must_pass 断言。
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

VERIFIER = Path(__file__).resolve().parent
PKG = VERIFIER.parent
REF = PKG / 'solution' / 'reference'
VROOT = VERIFIER / 'variants'
WORK = VERIFIER / '.work' / 'disc'
OUT = VERIFIER / 'discrimination-report.json'
SKIP_NAMES = {'node_modules', '.tmp', 'smoke-out', '.git'}
PY = sys.executable


def safe_remove_ws(ws: Path):
    nm = ws / 'node_modules'
    if os.path.lexists(str(nm)):
        try:
            os.rmdir(str(nm))  # 只移除 junction/link 本身，不进入目标
        except Exception:
            try:
                subprocess.run(['cmd', '/c', 'rmdir', str(nm)], capture_output=True)
            except Exception:
                pass
    if ws.exists():
        shutil.rmtree(ws, ignore_errors=True)


def build_ws(vdir: Path, spec: dict) -> tuple[Path, str]:
    base = WORK / vdir.name
    ws = base / 'ws'
    safe_remove_ws(ws)
    if ws.exists():
        shutil.rmtree(ws, ignore_errors=True)
    ws.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(REF, ws, ignore=lambda d, names: [n for n in names if n in SKIP_NAMES])
    for rel in spec.get('delete') or []:
        p = ws / rel
        if p.is_dir():
            shutil.rmtree(p)
        elif p.exists():
            p.unlink()
    for rel, src in (spec.get('files') or {}).items():
        dst = ws / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(vdir / src, dst)
    nm = ws / 'node_modules'
    target = REF / 'node_modules'
    mode = 'junction'
    ok_link = False
    if os.name == 'nt':
        r = subprocess.run(['cmd', '/c', 'mklink', '/J', str(nm), str(target)], capture_output=True)
        ok_link = r.returncode == 0 and (nm / 'jsdom').exists()
    else:
        try:
            os.symlink(str(target), str(nm))
            ok_link = True
        except Exception:
            ok_link = False
    if not ok_link:
        # 环境不允许 junction/symlink 时退化为复制（node_modules 仅判分期使用）
        if os.path.lexists(str(nm)):
            safe_remove_ws(ws) if False else None
        shutil.copytree(target, nm, symlinks=True)
        mode = 'copy'
    return ws, mode


def main():
    ap = argparse.ArgumentParser(description='#10246 discrimination suite (ALT + S1–S8)')
    ap.add_argument('--only', nargs='*', default=None, help='only run these variant ids/dirs (debug)')
    args = ap.parse_args()
    only = set(args.only or [])

    variants = []
    all_ok = True
    if not REF.is_dir():
        print('reference workspace not found: ' + str(REF))
        return 2
    dirs = sorted(d for d in os.listdir(VROOT) if (VROOT / d / 'variant.json').is_file())
    for d in dirs:
        vdir = VROOT / d
        spec = json.loads((vdir / 'variant.json').read_text(encoding='utf-8'))
        vid = spec.get('id') or d
        if only and vid not in only and d not in only:
            continue
        t0 = time.time()
        try:
            ws, mode = build_ws(vdir, spec)
            out = WORK / d / 'report.json'
            r = subprocess.run([PY, '-X', 'utf8', str(VERIFIER / 'run_verifier.py'), '--target', str(ws), '--out', str(out)],
                               cwd=str(PKG), capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=1800)
            if not out.is_file():
                problems = ['verifier produced no report (rc=%s): %s' % (r.returncode, ((r.stderr or r.stdout or '')[-200:]).replace('\n', ' '))]
                entry = {'id': vid, 'dir': d, 'kind': spec.get('kind'), 'title': spec.get('title', ''), 'expected_overall': spec.get('expected_overall'),
                         'modules': mode, 'ok': False, 'passed': 0, 'failed': 0, 'failed_ids': [], 'problems': problems, 'secs': round(time.time() - t0, 1)}
                variants.append(entry)
                all_ok = False
                print(f'[FAIL] {vid}: {problems[0]}')
                continue
            rep = json.loads(out.read_text(encoding='utf-8'))
            by = {c['id']: c for c in rep['checks']}
            failed_ids = sorted(k for k, c in by.items() if not c['ok'])
            passed = rep['summary']['passed']
            failed = rep['summary']['failed']
            problems = []
            exp = spec.get('expected_overall')
            if exp == 'FAIL':
                if rep['summary']['failed'] == 0:
                    problems.append('expected FAIL but all passed')
                for cid in spec.get('must_fail') or []:
                    if cid not in by:
                        problems.append('must_fail missing ' + cid)
                    elif by[cid]['ok']:
                        problems.append('must_fail actually PASS ' + cid)
            else:
                if rep['summary']['failed'] != 0:
                    problems.append('expected PASS but failed ' + ','.join(failed_ids[:8]))
            for cid in spec.get('must_pass') or []:
                if cid not in by:
                    problems.append('must_pass missing ' + cid)
                elif not by[cid]['ok']:
                    problems.append('must_pass actually FAIL ' + cid + ': ' + str(by[cid].get('evidence', ''))[:100])
            ok = len(problems) == 0
            entry = {'id': vid, 'dir': d, 'kind': spec.get('kind'), 'title': spec.get('title', ''),
                     'expected_overall': exp, 'modules': mode, 'ok': ok, 'passed': passed, 'failed': failed,
                     'failed_ids': failed_ids, 'problems': problems, 'secs': round(time.time() - t0, 1)}
            variants.append(entry)
            all_ok = all_ok and ok
            if ok:
                print(f'[OK ] {vid}: passed={passed} failed={failed} (符合预期)')
            else:
                print(f'[FAIL] {vid}: passed={passed} failed={failed} problems={problems}')
        except Exception as e:
            all_ok = False
            entry = {'id': vid, 'dir': d, 'kind': spec.get('kind'), 'title': spec.get('title', ''), 'expected_overall': spec.get('expected_overall'),
                     'modules': 'error', 'ok': False, 'passed': 0, 'failed': 0, 'failed_ids': [], 'problems': ['exception: ' + str(e)[:240]],
                     'secs': round(time.time() - t0, 1)}
            variants.append(entry)
            print(f'[FAIL] {vid}: exception {str(e)[:200]}')

    if not only:
        report = {'ok': all_ok, 'base': 'solution/reference', 'variants': variants,
                  'checked_at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}
        OUT.write_text(json.dumps(report, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n')
    try:
        shown = os.path.relpath(str(OUT), os.getcwd()).replace('\\', '/')
    except Exception:
        shown = str(OUT)
    print(('discrimination: ALL OK -> ' if all_ok else 'discrimination: FAILED -> ') + shown)
    return 0 if all_ok else 1


if __name__ == '__main__':
    sys.exit(main())
