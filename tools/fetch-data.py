# -*- coding: utf-8 -*-
"""Download the Unicode 18.0 data files and the common Unicode-flash BGM.

Creates the layout expected by build-unicode-data.py and export-codecharts.py:

    18.0.0/ucd/...
    18.0.0/charts/CodeCharts.pdf
    bgm/UFM.mp3

The UCD and chart sources are official Unicode downloads. The BGM is the common
Unicode-flash generator asset from the repository linked in THIRD_PARTY_NOTICES.
These files are intentionally not committed to git because the PDF alone is
about 178 MB and the BGM is about 43 MB.
"""
from __future__ import annotations

import argparse
import hashlib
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
CHART_PDF_SHA256 = '2d0220e2a717bffccc9505515078b74635ac071f1e0069cd31a265a586299b68'
CHART_PDF_SIZE = 178618345

BGM_REPO_URL = 'https://github.com/1-PT-AxH-RV-0/unicode-flash-generator'
BGM_URL = 'https://media.githubusercontent.com/media/1-PT-AxH-RV-0/unicode-flash-generator/main/UFM.mp3'
BGM_FILE = ROOT / 'bgm' / 'UFM.mp3'
BGM_SHA256 = '68453c7b4c57e688f79147ed96d7ee2b3fbf755ac5b4d1808e9573089df30b63'
BGM_SIZE = 45400430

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


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open('rb') as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def download(
    url: str,
    dest: Path,
    force: bool = False,
    expected_sha256: str | None = None,
    expected_size: int | None = None,
) -> None:
    if dest.exists() and not force:
        size_ok = expected_size is None or dest.stat().st_size == expected_size
        hash_ok = expected_sha256 is None or sha256(dest) == expected_sha256
        if size_ok and hash_ok:
            print(f'skip  {dest} ({human(dest.stat().st_size)})')
            return
        print(f'refetch {dest}: local copy does not match the expected source')

    dest.parent.mkdir(parents=True, exist_ok=True)
    temp = dest.with_name(dest.name + '.part')
    request = urllib.request.Request(
        url,
        headers={'User-Agent': 'unicode-show-data-fetch/1.0'},
    )
    print(f'get   {url}')
    try:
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
        if expected_size is not None and temp.stat().st_size != expected_size:
            raise RuntimeError(f'{dest.name}: expected {expected_size} bytes, got {temp.stat().st_size}')
        if expected_sha256 is not None and sha256(temp) != expected_sha256:
            raise RuntimeError(f'{dest.name}: SHA-256 does not match the upstream source')
        temp.replace(dest)
    except Exception:
        if temp.exists():
            temp.unlink()
        raise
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
    download(
        CHARTS_URL,
        CHART_PDF,
        force=force,
        expected_sha256=CHART_PDF_SHA256,
        expected_size=CHART_PDF_SIZE,
    )


def ensure_bgm(force: bool = False) -> None:
    print(f'BGM source: {BGM_REPO_URL}')
    download(
        BGM_URL,
        BGM_FILE,
        force=force,
        expected_sha256=BGM_SHA256,
        expected_size=BGM_SIZE,
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--force', action='store_true', help='download and extract again')
    parser.add_argument('--skip-ucd', action='store_true', help='do not fetch UCD')
    parser.add_argument('--skip-charts', action='store_true', help='do not fetch CodeCharts.pdf')
    parser.add_argument('--skip-bgm', action='store_true', help='do not fetch the common BGM')
    parser.add_argument('--bgm-only', action='store_true', help='only fetch the common BGM')
    args = parser.parse_args()

    if args.bgm_only:
        args.skip_ucd = True
        args.skip_charts = True

    if not args.skip_ucd:
        ensure_ucd(force=args.force)
    if not args.skip_charts:
        ensure_charts(force=args.force)
    if not args.skip_bgm:
        ensure_bgm(force=args.force)

    print()
    print('assets ready:')
    if not args.skip_ucd:
        print(f'  UCD:   {UCD_DIR}')
    if not args.skip_charts:
        print(f'  chart: {CHART_PDF}')
    if not args.skip_bgm:
        print(f'  BGM:   {BGM_FILE}')
    return 0


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        print('\ninterrupted', file=sys.stderr)
        raise SystemExit(130)
