# -*- coding: utf-8 -*-
"""Download the Unicode 18.0 data files used by the generators.

Creates the layout expected by build-unicode-data.py and export-codecharts.py:

    18.0.0/ucd/...
    18.0.0/charts/CodeCharts.pdf

Both sources are official Unicode downloads. They are intentionally not
committed to git because the PDF alone is about 178 MB.
"""
from __future__ import annotations

import argparse
import os
import shutil
import sys
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UCD_URL = 'https://www.unicode.org/Public/18.0.0/ucd/UCD.zip'
CHARTS_URL = 'https://www.unicode.org/Public/18.0.0/charts/CodeCharts.pdf'
UCD_ZIP = ROOT / '18.0.0' / 'UCD.zip'
UCD_DIR = ROOT / '18.0.0' / 'ucd'
CHART_DIR = ROOT / '18.0.0' / 'charts'
CHART_PDF = CHART_DIR / 'CodeCharts.pdf'

REQUIRED_UCD = [
    'UnicodeData.txt',
    'Blocks.txt',
    'DerivedAge.txt',
    'Scripts.txt',
    'EastAsianWidth.txt',
    'CJKRadicals.txt',
]


def human(size: int) -> str:
    value = float(size)
    for unit in ('B', 'KB', 'MB', 'GB'):
        if value < 1024 or unit == 'GB':
            return f'{value:.1f} {unit}'
        value /= 1024
    return f'{size} B'


def download(url: str, dest: Path, force: bool = False) -> None:
    if dest.exists() and not force:
        print(f'skip  {dest} ({human(dest.stat().st_size)})')
        return

    dest.parent.mkdir(parents=True, exist_ok=True)
    temp = dest.with_name(dest.name + '.part')
    request = urllib.request.Request(
        url,
        headers={'User-Agent': 'unicode-show-data-fetch/1.0'},
    )
    print(f'get   {url}')
    with urllib.request.urlopen(request, timeout=120) as response:
        total = int(response.headers.get('Content-Length') or 0)
        done = 0
        last_print = -1
        with temp.open('wb') as fh:
            while True:
                chunk = response.read(1024 * 1024)
                if not chunk:
                    break
                fh.write(chunk)
                done += len(chunk)
                if total:
                    percent = int(done * 100 / total)
                    if percent >= last_print + 5:
                        print(f'      {percent:3d}%  {human(done)} / {human(total)}')
                        last_print = percent
        temp.replace(dest)
    print(f'ok    {dest} ({human(dest.stat().st_size)})')


def safe_extract(archive: Path, dest: Path) -> None:
    dest.mkdir(parents=True, exist_ok=True)
    base = dest.resolve()
    with zipfile.ZipFile(archive) as zf:
        for info in zf.infolist():
            target = (dest / info.filename).resolve()
            if base != target and base not in target.parents:
                raise RuntimeError(f'unsafe zip entry: {info.filename}')
        zf.extractall(dest)


def ensure_ucd(force: bool = False) -> None:
    if UCD_DIR.exists() and all((UCD_DIR / name).exists() for name in REQUIRED_UCD) and not force:
        print(f'skip  {UCD_DIR} (already complete)')
        return
    download(UCD_URL, UCD_ZIP, force=force)
    print(f'extract {UCD_ZIP} -> {UCD_DIR}')
    if force and UCD_DIR.exists():
        shutil.rmtree(UCD_DIR)
    safe_extract(UCD_ZIP, UCD_DIR)
    missing = [name for name in REQUIRED_UCD if not (UCD_DIR / name).exists()]
    if missing:
        raise RuntimeError('UCD archive is missing: ' + ', '.join(missing))


def ensure_charts(force: bool = False) -> None:
    download(CHARTS_URL, CHART_PDF, force=force)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--force', action='store_true', help='download and extract again')
    parser.add_argument('--skip-ucd', action='store_true', help='do not fetch UCD')
    parser.add_argument('--skip-charts', action='store_true', help='do not fetch CodeCharts.pdf')
    args = parser.parse_args()

    if not args.skip_ucd:
        ensure_ucd(force=args.force)
    if not args.skip_charts:
        ensure_charts(force=args.force)

    print()
    print('data ready:')
    print(f'  UCD:   {UCD_DIR}')
    print(f'  chart: {CHART_PDF}')
    return 0


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        print('\ninterrupted', file=sys.stderr)
        raise SystemExit(130)
