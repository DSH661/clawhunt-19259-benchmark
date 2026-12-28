#!/usr/bin/env python3
"""Benchmark package self-check (#10246 Electron 功能开发): are the four required parts present and consistent?

Usage (from anywhere):
    python tools/check_package.py                # check + write package-report.json
    python tools/check_package.py --no-write     # check only, do not touch package-report.json

Four parts:
    1. task          task statement (TASK.md: 3 review rounds + non-goals + acceptance) + docs (baseline/repro)
                     + initial workspace (existing Electron app: pets/cages/orders legacy; new module missing)
    2. solution      reference workspace (full implementation of care/board/billing/reminders/import/reports)
                     + reference-solution.patch + DESIGN.md + BENCHMARKS.md
    3. verification  rubric (md/json) + independent verifier (checks.cjs + run_verifier.py) + goldens
                     + 9 discrimination variants (S1–S8 shortcut variants + ALT second correct implementation)
                     + reports (report.json 64/64, initial-report.json 23/64, discrimination-report.json ALL OK)
    4. provenance    README, SOURCES, LICENSE (MIT + AI training/eval/rewrite), THIRD-PARTY, UNIQUENESS,
                     tools, fixtures, reproducible logs, MANIFEST

Output
    stdout: one line per check group + summary line "4/4 parts present" (or "N/4 parts present"), then
            the MANIFEST.sha256 verification line when the manifest exists.
    file:   package-report.json (deterministic: no timestamps, sorted keys).

Exit code 0 iff all four parts are present/consistent (and the manifest verifies, if present).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPORT_NAME = "package-report.json"
MANIFEST_NAME = "MANIFEST.sha256"
EXCLUDED_DIRS = {"node_modules", "__pycache__", ".pytest_cache", ".git", ".venv", "venv",
                 ".work", ".tmp", "smoke-out", ".i07dbg", ".dbg"}
EXCLUDED_FILES = {MANIFEST_NAME, ".DS_Store", "Thumbs.db"}  # package-report.json IS covered by MANIFEST
EXCLUDED_SUFFIXES = {".pyc", ".pyo", ".db"}

EXPECTED_CHECK_IDS = (
    [f"B{i:02d}" for i in range(1, 31)]
    + [f"C{i:02d}" for i in range(1, 11)]
    + ["R00"] + [f"R{i:02d}" for i in range(1, 21)]
    + ["S01", "S02", "S03"]
)
EXPECTED_INITIAL_FAILS = set(
    [f"B{i:02d}" for i in range(1, 31)] + [f"C{i:02d}" for i in range(1, 11)] + ["S03"]
)
VARIANT_IDS = ["ALT", "S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"]
LOGS_REQUIRED = [
    "initial-tests.log", "reference-tests.log",
    "smoke-initial.log", "smoke-initial.png", "smoke-reference.log", "smoke-reference.png",
    "verifier-initial.log", "verifier-reference.log", "discrimination.log", "clean-repro.log",
    "check_package.log",
]
CHANNELS = [
    ("DASHBOARD_SUMMARY", "dashboard:summary"),
    ("PETS_LIST", "pets:list"), ("PETS_CREATE", "pets:create"), ("PETS_UPDATE", "pets:update"), ("PETS_DELETE", "pets:delete"),
    ("CAGES_LIST", "cages:list"), ("CAGES_CREATE", "cages:create"), ("CAGES_UPDATE", "cages:update"), ("CAGES_DELETE", "cages:delete"),
    ("ORDERS_LIST", "orders:list"), ("ORDERS_CREATE", "orders:create"), ("ORDERS_CANCEL", "orders:cancel"),
    ("CAGES_SET_CLEANING", "cages:setCleaning"),
    ("ORDERS_CHECK_IN", "orders:checkIn"), ("ORDERS_PREVIEW_SETTLEMENT", "orders:previewSettlement"), ("ORDERS_SETTLE", "orders:settle"),
    ("ORDERS_IMPORT_CSV", "orders:importCsv"),
    ("CARE_LIST", "care:list"), ("CARE_UPSERT", "care:upsert"), ("CARE_DELETE", "care:delete"),
    ("BOARD_OCCUPANCY", "board:occupancy"), ("REMINDERS_LIST", "reminders:list"),
    ("REPORTS_MONTHLY", "reports:monthly"), ("REPORTS_MONTHLY_CSV", "reports:monthlyCsv"),
]
NEW_CHANNELS = CHANNELS[12:]
LEGACY_CHANNELS = CHANNELS[:12]
INITIAL_FILES = [
    "package.json", "main.js", "preload.js", "shared/ipc-contract.js",
    "main/storage/store.js", "main/windows/window-manager.js", "main/ipc/register.js",
    "main/domain/common.js", "main/domain/pets.js", "main/domain/cages.js", "main/domain/orders.js", "main/domain/summary.js",
    "renderer/index.html", "renderer/app.js", "renderer/styles.css",
    "tests/legacy/behaviors.test.js", "tests/harness/boot.cjs", "scripts/smoke.js",
    "package-lock.json", ".gitignore", ".gitattributes", ".npmrc",
]
REFERENCE_EXTRA = [
    "main/domain/care.js", "main/domain/board.js", "main/domain/billing.js", "main/domain/reminders.js",
    "main/domain/importCsv.js", "main/domain/reports.js",
]
GOLDEN_TESTS = ["tests/legacy/behaviors.test.js", "tests/harness/boot.cjs"]


class Check:
    def __init__(self, item, ok, detail=""):
        self.item, self.ok, self.detail = item, bool(ok), str(detail)[:240]

    def as_dict(self):
        return {"item": self.item, "ok": self.ok, "detail": self.detail}


def is_excluded(rel: Path) -> bool:
    if any(part in EXCLUDED_DIRS for part in rel.parts[:-1]):
        return True
    if rel.name in EXCLUDED_FILES or rel.suffix in EXCLUDED_SUFFIXES:
        return True
    return False


def package_files():
    out = []
    for p in ROOT.rglob("*"):
        if not p.is_file():
            continue
        rel = p.relative_to(ROOT)
        if is_excluded(rel):
            continue
        out.append(rel)
    out.sort(key=lambda r: r.as_posix())
    return out


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def read_text(rel):
    p = ROOT / rel
    return p.read_text(encoding="utf-8", errors="replace") if p.is_file() else ""


def exists(rel):
    return (ROOT / rel).exists()


def load_json(rel):
    p = ROOT / rel
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return None


# ---------------------------------------------------------------- part 1: task
def check_task():
    c = []
    t = read_text("task/TASK.md")
    c.append(Check("task/TASK.md exists with three review rounds + non-goals + acceptance",
                   bool(t) and all(k in t for k in ("第 1 轮", "第 2 轮", "第 3 轮", "非目标", "验收"))))
    c.append(Check("task/docs/baseline.md + repro.md", exists("task/docs/baseline.md") and exists("task/docs/repro.md")))
    init = "task/initial/"
    missing = [f for f in INITIAL_FILES if not exists(init + f)]
    c.append(Check("initial workspace files present (existing system, layered)", not missing, "missing: " + ", ".join(missing)))
    try:
        pkg = json.loads(read_text(init + "package.json"))
        ok = (pkg.get("petShop", {}).get("harness") == "preloaded" and pkg.get("main") == "main.js"
              and "electron" in pkg.get("devDependencies", {}) and "jsdom" in pkg.get("devDependencies", {})
              and "test" in pkg.get("scripts", {}) and "smoke" in pkg.get("scripts", {}))
        c.append(Check("initial package.json: preloaded harness + electron/jsdom + test/smoke scripts", ok))
    except Exception as e:
        c.append(Check("initial package.json parses", False, str(e)))
    reg = read_text(init + "main/ipc/register.js")
    has_new = [ch for key, ch in NEW_CHANNELS if ("CH." + key) in reg]
    lack_new_modules = [f for f in REFERENCE_EXTRA if exists(init + f)]
    c.append(Check("initial really lacks the new module (no new channels in register.js; no new domain files)",
                   not has_new and not lack_new_modules, f"new channels in initial register: {has_new}; new files: {lack_new_modules}"))
    has_legacy = all(("CH." + key) in reg for key, ch in LEGACY_CHANNELS)
    c.append(Check("initial register.js wires all 12 legacy channels", has_legacy))
    con = read_text(init + "shared/ipc-contract.js")
    c.append(Check("shared/ipc-contract.js lists all 24 channels",
                   all(ch in con for key, ch in CHANNELS) and all((key + ":") in con for key, ch in CHANNELS)
                   and all(ch in con for ch in ("NOT_IMPLEMENTED", "ORDER_LOCKED", "CARE_DATE_OUT_OF_RANGE", "EXTRA_SERVICE_UNKNOWN", "IMPORT_BAD_HEADER"))))
    tests = read_text(init + "tests/legacy/behaviors.test.js")
    lids = [f"L{i:02d}" for i in range(1, 21)]
    c.append(Check("initial tests/legacy/behaviors.test.js defines 20 legacy tests L01–L20", all(f"test('{lid}" in tests for lid in lids)))
    rhtml = read_text(init + "renderer/index.html")
    c.append(Check("initial renderer has 4 legacy views only (no care/board/reports views)",
                   all(f'data-view="{v}"' in rhtml for v in ("dashboard", "pets", "cages", "orders")) and all(f'id="view-{v}"' not in rhtml for v in ("care", "board", "reports"))))
    return c


# ---------------------------------------------------------------- part 2: solution
def check_solution():
    c = []
    ref = "solution/reference/"
    missing = [f for f in INITIAL_FILES + REFERENCE_EXTRA if not exists(ref + f)]
    c.append(Check("reference workspace files present (existing system + new module)", not missing, "missing: " + ", ".join(missing)))
    try:
        pkg = json.loads(read_text(ref + "package.json"))
        ok = pkg.get("petShop", {}).get("harness") == "preloaded" and pkg.get("main") == "main.js" and "electron" in pkg.get("devDependencies", {})
        c.append(Check("reference package.json: preloaded harness + electron", ok))
    except Exception as e:
        c.append(Check("reference package.json parses", False, str(e)))
    reg = read_text(ref + "main/ipc/register.js")
    miss = [ch for key, ch in CHANNELS if ("CH." + key) not in reg]
    c.append(Check("reference register.js wires all 24 channels (legacy 12 + new 12)", not miss, "missing: " + ", ".join(miss)))
    con_ref = read_text(ref + "shared/ipc-contract.js")
    con_ini = read_text("task/initial/shared/ipc-contract.js")
    c.append(Check("shared/ipc-contract.js identical between initial and reference", bool(con_ref) and con_ref == con_ini))
    pre_ref = read_text(ref + "preload.js")
    pre_ini = read_text("task/initial/preload.js")
    c.append(Check("preload.js identical between initial and reference and exposes only petShop.{invoke,listChannels}",
                   bool(pre_ref) and pre_ref == pre_ini and "exposeInMainWorld('petShop'" in pre_ref and "ipcRenderer" in pre_ref and "contextBridge" in pre_ref))
    rhtml = read_text(ref + "renderer/index.html")
    c.append(Check("reference renderer has 7 views incl. care/board/reports + settle preview",
                   all(f'id="view-{v}"' in rhtml for v in ("dashboard", "pets", "cages", "orders", "care", "board", "reports")) and 'id="settle-preview"' in rhtml and 'id="reminder-badges"' in rhtml))
    rjs = read_text(ref + "renderer/app.js")
    rc = [k for k in ("orders:checkIn", "care:upsert", "care:list", "board:occupancy", "cages:setCleaning", "orders:previewSettlement", "orders:settle", "reminders:list", "reports:monthly", "reports:monthlyCsv") if k not in rjs]
    c.append(Check("reference renderer app.js wires new-module channels", not rc, "missing: " + ", ".join(rc)))
    # goldens / shared test files byte-identical across initial, reference and verifier goldens
    same = True
    for rel in GOLDEN_TESTS:
        a = ROOT / "task/initial" / rel
        b = ROOT / "solution/reference" / rel
        g = ROOT / "verifier/goldens/tests" / Path(rel).name
        if not (a.exists() and b.exists() and g.exists() and sha256_file(a) == sha256_file(b) == sha256_file(g)):
            same = False
    c.append(Check("legacy tests + boot harness byte-identical across initial, reference and verifier goldens", same))
    # patch
    pt = read_text("solution/reference-solution.patch")
    c.append(Check("solution/reference-solution.patch present and covers new module files (heuristic)",
                   len(pt) > 4000 and "main/domain/care.js" in pt and "main/domain/billing.js" in pt and "orders:checkIn" in pt and "--- " in pt,
                   f"bytes={len(pt)}"))
    d = read_text("solution/DESIGN.md")
    b = read_text("solution/BENCHMARKS.md")
    c.append(Check("solution/DESIGN.md present with contract/billing/verifier notes",
                   len(d) > 800 and all(k in d for k in ("契约", "折扣", "小票", "verifier"))))
    c.append(Check("solution/BENCHMARKS.md present with measured numbers incl. 64/64 and 23/64",
                   len(b) > 400 and "64/64" in b and "23/64" in b))
    return c


# ---------------------------------------------------------------- part 3: verification
def check_verification():
    c = []
    rj = load_json("rubric.json")
    rm = read_text("rubric.md")
    ok_rubric = False
    detail = ""
    if isinstance(rj, dict) and isinstance(rj.get("items"), list):
        items = rj["items"]
        cats = set(str(i.get("category", "")) for i in items)
        ids = [i.get("id") for i in items]
        ok_rubric = (len(items) >= 25 and len(set(ids)) == len(ids) and all(i.get("criterion") and i.get("method") and i.get("evidence") for i in items)
                     and any("视觉" in x for x in cats) and any("功能" in x for x in cats) and any("定量" in x for x in cats))
        detail = f"items={len(items)} cats={sorted(cats)}"
    c.append(Check("rubric.json has >=25 yes/no items covering 视觉/功能/定量 with method+evidence", ok_rubric, detail))
    c.append(Check("rubric.md present and mirrors rubric.json (>1500 chars, mentions 视觉/功能/定量)",
                   len(rm) > 1500 and all(k in rm for k in ("视觉", "功能", "定量", "是/否"))))
    need = ["verifier/run_verifier.py", "verifier/check_discrimination.py", "verifier/harness/lib.cjs", "verifier/harness/checks.cjs",
            "verifier/package.json", "verifier/goldens/tests/boot.cjs", "verifier/goldens/tests/behaviors.test.js",
            "verifier/report.json", "verifier/initial-report.json", "verifier/discrimination-report.json"]
    miss = [f for f in need if not exists(f)]
    c.append(Check("verifier core files + goldens + 3 reports present", not miss, "missing: " + ", ".join(miss)))
    # variants
    vroot = ROOT / "verifier/variants"
    vids = []
    bad_variants = []
    if vroot.is_dir():
        for d in sorted(vroot.iterdir()):
            vj = d / "variant.json"
            if vj.is_file():
                try:
                    spec = json.loads(vj.read_text(encoding="utf-8"))
                except Exception:
                    bad_variants.append(d.name + ": bad json")
                    continue
                vids.append(spec.get("id"))
                for rel in (spec.get("files") or {}).values():
                    if not (d / rel).is_file():
                        bad_variants.append(f"{spec.get('id')}: missing file {rel}")
    c.append(Check("9 discrimination variants present (ALT + S1–S8) with variant.json + overlay files",
                   sorted(v for v in vids if v) == sorted(VARIANT_IDS) and not bad_variants, f"ids={sorted(v for v in vids if v)}; bad={bad_variants[:3]}"))
    # reference report
    rep = load_json("verifier/report.json")
    ok_ref = False
    det = ""
    if isinstance(rep, dict) and isinstance(rep.get("checks"), list):
        ids = sorted(x.get("id") for x in rep["checks"])
        s = rep.get("summary", {})
        ok_ref = (ids == sorted(EXPECTED_CHECK_IDS) and s.get("total") == 64 and s.get("passed") == 64 and s.get("failed") == 0)
        det = f"total={s.get('total')} passed={s.get('passed')} failed={s.get('failed')}"
    c.append(Check("verifier/report.json: reference passes 64/64 with exact id set (B01–B30, C01–C10, R00–R20, S01–S03)", ok_ref, det))
    irep = load_json("verifier/initial-report.json")
    ok_ini = False
    det = ""
    if isinstance(irep, dict) and isinstance(irep.get("checks"), list):
        ids = sorted(x.get("id") for x in irep["checks"])
        s = irep.get("summary", {})
        failed = set(x["id"] for x in irep["checks"] if not x.get("ok"))
        ok_ini = (ids == sorted(EXPECTED_CHECK_IDS) and s.get("total") == 64 and s.get("passed") == 23 and s.get("failed") == 41 and failed == EXPECTED_INITIAL_FAILS)
        det = f"total={s.get('total')} passed={s.get('passed')} failed={s.get('failed')} failed_set_match={failed == EXPECTED_INITIAL_FAILS}"
    c.append(Check("verifier/initial-report.json: initial 23/64 with exact 41 designed failures (B01–B30, C01–C10, S03)", ok_ini, det))
    drep = load_json("verifier/discrimination-report.json")
    ok_d = False
    det = ""
    if isinstance(drep, dict) and isinstance(drep.get("variants"), list):
        vs = drep["variants"]
        ids = sorted(v.get("id") for v in vs)
        all_ok = all(v.get("ok") for v in vs)
        alt = [v for v in vs if v.get("id") == "ALT"]
        shorts = [v for v in vs if v.get("id") != "ALT"]
        alt_ok = len(alt) == 1 and alt[0].get("passed") == 64 and alt[0].get("failed") == 0
        shorts_ok = len(shorts) == 8 and all(v.get("expected_overall") == "FAIL" and v.get("failed", 0) >= 1 for v in shorts)
        ok_d = ids == sorted(VARIANT_IDS) and all_ok and alt_ok and shorts_ok and bool(drep.get("ok"))
        det = f"ids={ids} all_ok={all_ok} alt_ok={alt_ok} shorts_ok={shorts_ok}"
    c.append(Check("verifier/discrimination-report.json: ALT 64/64 PASS, S1–S8 each FAIL with must_fail hit", ok_d, det))
    # static check: verifier independent (no import of target internals; checks.cjs never require()s target files)
    chk = read_text("verifier/harness/checks.cjs")
    c.append(Check("verifier harness is black-box: checks.cjs requires only ./lib.cjs (never imports target modules)",
                   "require('./lib.cjs')" in chk and "solution/" not in chk and "task/initial" not in chk))
    return c


# ---------------------------------------------------------------- part 4: provenance
def check_provenance():
    c = []
    for f in ["README.md", "SOURCES.md", "THIRD-PARTY.md", "UNIQUENESS.md"]:
        c.append(Check(f"{f} present (>=400 chars)", exists(f) and len(read_text(f)) >= 400))
    lic = read_text("LICENSE")
    c.append(Check("LICENSE: MIT + explicit AI training / evaluation / rewriting permission",
                   "MIT" in lic and ("AI" in lic or "人工智能" in lic) and "训练" in lic and "评测" in lic and "改写" in lic))
    src = read_text("SOURCES.md")
    c.append(Check("SOURCES.md: original + synthetic data + no real data / credentials / PII",
                   "合成" in src and "原创" in src and ("无真实" in src or "不含真实" in src) and "MIT" in src))
    for f in ["fixtures/seed-data.json", "fixtures/import-clean.csv", "fixtures/import-dirty.csv"]:
        c.append(Check(f"{f} present", exists(f)))
    for f in ["tools/check_package.py", "tools/gen_seed.py", "tools/make_manifest.py"]:
        c.append(Check(f"{f} present", exists(f)))
    # logs
    logs = ROOT / "logs"
    missing = [f for f in LOGS_REQUIRED if not (logs / f).is_file()]
    c.append(Check("logs/: required raw logs + smoke PNGs present", not missing, "missing: " + ", ".join(missing)))
    lt_i = read_text("logs/initial-tests.log")
    lt_r = read_text("logs/reference-tests.log")
    c.append(Check("logs/initial-tests.log & reference-tests.log show 20 pass / 0 fail",
                   "pass 20" in lt_i and "fail 0" in lt_i and "pass 20" in lt_r and "fail 0" in lt_r))
    for name in ("initial", "reference"):
        sl = read_text(f"logs/smoke-{name}.log")
        sp = ROOT / "logs" / f"smoke-{name}.png"
        c.append(Check(f"logs/smoke-{name}.log: real Electron smoke exit=0, consoleErrors=0; PNG > 10KB",
                       "smoke: exit=0" in sl and "consoleErrors=0" in sl and sp.is_file() and sp.stat().st_size > 10000,
                       f"png={(sp.stat().st_size if sp.is_file() else 0)}B"))
    c.append(Check("logs/verifier-initial.log shows 23/64 and logs/verifier-reference.log shows 64/64",
                   "23/64" in read_text("logs/verifier-initial.log") and "64/64" in read_text("logs/verifier-reference.log")))
    c.append(Check("logs/discrimination.log shows ALL OK", "ALL OK" in read_text("logs/discrimination.log")))
    c.append(Check("logs/check_package.log shows 4/4 parts present (self-check evidence)", "4/4 parts present" in read_text("logs/check_package.log")))
    cr = read_text("logs/clean-repro.log")
    c.append(Check("logs/clean-repro.log: clean copy -> npm ci -> 20 pass x2 -> verifier 64/64 -> check_package 4/4 + manifest ok",
                   all(k in cr for k in ("npm ci", "20 pass", "64/64", "4/4 parts present", "manifest: ok")) and ("clean-repro: OK" in cr or "OK" in cr.splitlines()[-1] if cr.strip() else False)))
    return c


def manifest_check():
    mp = ROOT / MANIFEST_NAME
    if not mp.is_file():
        return False, "manifest: not present (run tools/make_manifest.py)", None
    files = package_files()
    exp = {rel.as_posix(): sha256_file(ROOT / rel) for rel in files}
    act = {}
    for ln in mp.read_text(encoding="utf-8").splitlines():
        if "  " in ln:
            h, rel = ln.split("  ", 1)
            act[rel] = h
    missing = sorted(set(exp) - set(act))
    extra = sorted(set(act) - set(exp))
    mism = sorted(k for k in set(exp) & set(act) if exp[k] != act[k])
    ok = not missing and not extra and not mism
    line = f"manifest: {'ok' if ok else 'MISMATCH'} ({len(files)} files, {len(missing)} missing, {len(extra)} extra, {len(mism)} mismatched)"
    if not ok:
        line += " :: " + "; ".join((missing + extra + mism)[:5])
    return ok, line, {"files": len(files), "missing": len(missing), "extra": len(extra), "mismatched": len(mism)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-write", action="store_true")
    args = ap.parse_args()

    parts = {}
    all_checks = []
    for key, fn, title in (("task", check_task, "1/4 task"), ("solution", check_solution, "2/4 solution"),
                           ("verification", check_verification, "3/4 verification"), ("provenance", check_provenance, "4/4 provenance")):
        checks = fn()
        ok = all(c.ok for c in checks)
        parts[key] = {"ok": ok, "checks": [c.as_dict() for c in checks]}
        passed = sum(1 for c in checks if c.ok)
        print(f"[{title}] {passed}/{len(checks)} checks {'OK' if ok else 'FAIL'}")
        for c in checks:
            if not c.ok:
                print(f"    - FAIL: {c.item}" + (f" :: {c.detail}" if c.detail else ""))
        all_checks.extend(checks)
    n_ok = sum(1 for p in parts.values() if p["ok"])
    print(f"{n_ok}/4 parts present")
    mok, mline, mstat = manifest_check()
    print(mline)

    report = {
        "package": "clawhunt-19259-b5-feature-electron-10246",
        "policy": "b5-electron-feature-10246-v1",
        "parts": parts,
        "summary": {"parts_present": n_ok, "parts_total": 4, "checks_total": len(all_checks),
                    "checks_passed": sum(1 for c in all_checks if c.ok),
                    "manifest": mstat},
    }
    rp = ROOT / REPORT_NAME
    if not args.no_write:
        rp.write_text(json.dumps(report, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
        print(f"wrote {REPORT_NAME}")
    ok_all = n_ok == 4 and (mok if (ROOT / MANIFEST_NAME).is_file() else True)
    return 0 if ok_all else 1


if __name__ == "__main__":
    sys.exit(main())
