#!/usr/bin/env python3
"""#10246 固定种子夹具生成器（seed=10246，纯合成数据：虚构宠物/主人/电话，无真实数据/PII/凭证）。

用法（在题包根或任意目录）:
    python tools/gen_seed.py --check                  # 逐字节校验 fixtures/ 下 3 个夹具（不写文件）
    python tools/gen_seed.py --write                  # 重新生成 fixtures/seed-data.json、import-clean.csv、import-dirty.csv
    python tools/gen_seed.py --write-userdata <dir>   # 把种子数据写成 Electron 应用的 userData/data/*.json（供真实开窗探索）

设计：所有夹具都由本文件内的固定数据确定性序列化（JSON indent=2 + UTF-8 + LF；CSV 无 BOM + LF），
     `--check` 会把磁盘内容与确定性生成结果逐字节比较，任何漂移都会 exit 1。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / 'fixtures'
SEED = 10246
SEED_NOTE = '纯合成数据（虚构宠物/主人/电话），由 tools/gen_seed.py 确定性生成'

PETS = [
    {'name': '豆豆', 'species': 'dog', 'breed': '边境牧羊犬', 'weightKg': 9.5, 'ownerName': '王女士', 'ownerPhone': '13800001001', 'nextVaccineDate': '2026-04-03', 'notes': '怕生，先安抚'},
    {'name': '旺财', 'species': 'dog', 'breed': '柴犬', 'weightKg': 7.7, 'ownerName': '张先生', 'ownerPhone': '13800001002', 'nextVaccineDate': '2026-04-20', 'notes': ''},
    {'name': '咪咪', 'species': 'cat', 'breed': '英短', 'weightKg': 4.9, 'ownerName': '李女士', 'ownerPhone': '13800001003', 'nextVaccineDate': '2026-04-09', 'notes': '需每日梳毛'},
    {'name': '小黑', 'species': 'dog', 'breed': '柴犬', 'weightKg': 7.7, 'ownerName': '赵先生', 'ownerPhone': '13800001004', 'nextVaccineDate': None, 'notes': '幼犬，少食多餐'},
]
CAGES = [
    {'code': 'A-01', 'type': '标准间', 'dailyRateCents': 8800, 'active': True, 'notes': '靠门第一间'},
    {'code': 'A-02', 'type': '标准间', 'dailyRateCents': 8800, 'active': True, 'notes': ''},
    {'code': 'B-01', 'type': '豪华间', 'dailyRateCents': 12800, 'active': True, 'notes': '带摄像头'},
    {'code': 'C-01', 'type': '猫别墅', 'dailyRateCents': 6600, 'active': True, 'notes': '猫专用'},
]
ORDERS = [
    {'pet': '豆豆', 'cage': 'A-01', 'checkInDate': '2026-04-01', 'checkOutDate': '2026-04-09', 'status': 'reserved'},
    {'pet': '咪咪', 'cage': 'C-01', 'checkInDate': '2026-04-02', 'checkOutDate': '2026-04-05', 'status': 'reserved'},
    {'pet': '旺财', 'cage': 'A-02', 'checkInDate': '2026-03-20', 'checkOutDate': '2026-03-23', 'status': 'cancelled'},
]
CSV_HEADER = 'petName,ownerPhone,cageCode,checkInDate,checkOutDate'
IMPORT_CLEAN_ROWS = [
    '豆豆,13800001001,A-01,2026-05-01,2026-05-04',
    '咪咪,13800001003,C-01,2026-05-02,2026-05-06',
    '豆豆,13800001001,B-01,2026-05-10,2026-05-18',
    '小黑,13800001004,A-02,2026-05-03,2026-05-05',
]
IMPORT_DIRTY_ROWS = [
    '豆豆,13800001001,A-01,2026-06-01,2026-06-04',        # 合法
    '不存在,13800009999,A-01,2026-06-05,2026-06-07',      # PET_NOT_FOUND
    '咪咪,13800001003,Z-99,2026-06-05,2026-06-07',        # CAGE_NOT_FOUND
    '咪咪,13800001003,C-01,2026-06-05,2026-06-07',        # 合法
    '小黑,13800001004,A-02,2026-02-30,2026-06-07',        # INVALID_DATE
    '小黑,13800001004,A-02,2026-06-05,2026-06-05',        # INVALID_RANGE（离店不晚于入住）
    '小黑,13800001004,A-02,2026-06-02,2026-06-06',        # 合法
    '豆豆,13800001001,A-02,2026-06-03,2026-06-05',        # ORDER_OVERLAP（与第 7 行同笼重叠）
    '豆豆,13800001001,A-01,2026-06-10',                   # 列数错误
]


def seed_object() -> dict:
    return {'seed': SEED, 'note': SEED_NOTE, 'pets': PETS, 'cages': CAGES, 'orders': ORDERS}


def render_fixtures() -> dict[str, bytes]:
    return {
        'seed-data.json': (json.dumps(seed_object(), ensure_ascii=False, indent=2) + '\n').encode('utf-8'),
        'import-clean.csv': (CSV_HEADER + '\n' + '\n'.join(IMPORT_CLEAN_ROWS) + '\n').encode('utf-8'),
        'import-dirty.csv': (CSV_HEADER + '\n' + '\n'.join(IMPORT_DIRTY_ROWS) + '\n').encode('utf-8'),
    }


def day_diff(a: str, b: str) -> int:
    from datetime import date
    ya, ma, da = [int(x) for x in a.split('-')]
    yb, mb, db = [int(x) for x in b.split('-')]
    return (date(yb, mb, db) - date(ya, ma, da)).days


def write_userdata(out_dir: str) -> int:
    base = Path(out_dir)
    data_dir = base / 'data'
    data_dir.mkdir(parents=True, exist_ok=True)
    ts = '2026-03-01T00:00:00.000Z'
    pet_items = []
    pet_id_by_name = {}
    for i, p in enumerate(PETS, start=1):
        pid = f'PET-{i:04d}'
        pet_id_by_name[p['name']] = pid
        pet_items.append({
            'id': pid, 'name': p['name'], 'species': p['species'], 'breed': p['breed'], 'weightKg': p['weightKg'],
            'ownerName': p['ownerName'], 'ownerPhone': p['ownerPhone'], 'nextVaccineDate': p['nextVaccineDate'],
            'notes': p['notes'], 'createdAt': ts, 'updatedAt': ts,
        })
    cage_items = []
    cage_id_by_code = {}
    rate_by_code = {}
    for i, c in enumerate(CAGES, start=1):
        cid = f'CAGE-{i:03d}'
        cage_id_by_code[c['code']] = cid
        rate_by_code[c['code']] = c['dailyRateCents']
        cage_items.append({
            'id': cid, 'code': c['code'], 'type': c['type'], 'dailyRateCents': c['dailyRateCents'], 'active': c['active'],
            'cleaningOn': None, 'notes': c['notes'], 'createdAt': ts, 'updatedAt': ts,
        })
    order_items = []
    for i, o in enumerate(ORDERS, start=1):
        order_items.append({
            'id': f'ORD-{i:04d}', 'petId': pet_id_by_name[o['pet']], 'cageId': cage_id_by_code[o['cage']],
            'checkInDate': o['checkInDate'], 'checkOutDate': o['checkOutDate'], 'status': o['status'],
            'dailyRateCents': rate_by_code[o['cage']], 'nights': day_diff(o['checkInDate'], o['checkOutDate']),
            'createdAt': ts, 'updatedAt': ts,
        })
    files = {
        'pets.json': {'schemaVersion': 2, 'seq': len(pet_items), 'items': pet_items},
        'cages.json': {'schemaVersion': 2, 'seq': len(cage_items), 'items': cage_items},
        'orders.json': {'schemaVersion': 2, 'seq': len(order_items), 'items': order_items},
        'care.json': {'schemaVersion': 2, 'seq': 0, 'items': []},
    }
    for name, obj in files.items():
        (data_dir / name).write_text(json.dumps(obj, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
    print(f'wrote userData seed -> {data_dir} (pets={len(pet_items)} cages={len(cage_items)} orders={len(order_items)})')
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description='Deterministic synthetic fixtures for #10246 (seed=10246)')
    ap.add_argument('--check', action='store_true', help='verify fixtures byte-for-byte against deterministic generation')
    ap.add_argument('--write', action='store_true', help='write fixtures to fixtures/')
    ap.add_argument('--write-userdata', metavar='DIR', default=None, help='write seed data as userData/data/*.json for real app exploration')
    ap.add_argument('--seed', type=int, default=SEED, help='fixed seed (must be 10246)')
    args = ap.parse_args()
    if args.seed != SEED:
        print(f'gen_seed: only seed={SEED} is supported (got {args.seed})')
        return 2
    if args.write_userdata:
        return write_userdata(args.write_userdata)
    rendered = render_fixtures()
    if args.write:
        FIXTURES.mkdir(parents=True, exist_ok=True)
        for name, data in rendered.items():
            p = FIXTURES / name
            p.write_bytes(data)
            print(f'wrote {p.relative_to(ROOT)} sha256={hashlib.sha256(data).hexdigest()[:16]} bytes={len(data)}')
        return 0
    # 默认/--check：逐字节校验
    ok = True
    for name, data in rendered.items():
        rel = os.path.join('fixtures', name)
        p = FIXTURES / name
        actual = p.read_bytes() if p.is_file() else None
        h = hashlib.sha256(data).hexdigest()
        if actual == data:
            print(f'ok {rel} sha256={h[:16]} bytes={len(data)}')
        else:
            ok = False
            got = ('<missing>' if actual is None else f'sha256={hashlib.sha256(actual).hexdigest()[:16]} bytes={len(actual)}')
            print(f'MISMATCH {rel} expected sha256={h[:16]} bytes={len(data)} got {got}')
    print('gen_seed --check: ' + ('OK' if ok else 'FAILED'))
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
