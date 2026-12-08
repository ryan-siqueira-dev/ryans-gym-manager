#!/usr/bin/env python3
"""Generate the local four-macro catalog from NEPA/Unicamp's TACO workbook."""
from __future__ import annotations

import argparse
import io
import json
import math
import urllib.request
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

WORKBOOK_URL = 'https://nepa.unicamp.br/wp-content/uploads/sites/27/2023/10/Taco-4a-Edicao.xlsx'
PDF_URL = 'https://nepa.unicamp.br/wp-content/uploads/sites/27/2023/10/taco_4_edicao_ampliada_e_revisada.pdf'
NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
ALIASES = {
    3: ['arroz branco', 'arroz branco cozido'],
    4: ['arroz branco', 'arroz branco cru'],
    5: ['arroz branco tipo 2'],
    6: ['arroz branco tipo 2'],
}


def download(url: str) -> bytes:
    request = urllib.request.Request(url, headers={'User-Agent': 'ryansgym-taco-catalog/1.0'})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


def shared_strings(book: zipfile.ZipFile) -> list[str]:
    root = ET.fromstring(book.read('xl/sharedStrings.xml'))
    return [''.join(node.itertext()) for node in root.findall('m:si', NS)]


def cell_value(cell: ET.Element, strings: list[str]) -> str | None:
    value = cell.find('m:v', NS)
    if value is None:
        return None
    if cell.get('t') == 's':
        return strings[int(value.text)]
    return value.text


def numeric(value: str | None, decimals: int | None = None) -> float | None:
    if value is None or value in {'NA', 'Tr'}:
        return None
    try:
        amount = float(value)
    except ValueError:
        return None
    if not math.isfinite(amount):
        return None
    # Use the published table's precision, including values displayed as zero.
    if decimals is not None:
        amount = round(amount, decimals) or 0
    return amount if amount >= 0 else None


def read_rows(data: bytes) -> list[dict]:
    with zipfile.ZipFile(io.BytesIO(data)) as book:
        strings = shared_strings(book)
        sheet = ET.fromstring(book.read('xl/worksheets/sheet1.xml'))
    foods = []
    seen_ids = set()
    for row in sheet.findall('.//m:sheetData/m:row', NS):
        cells = {cell.get('r').rstrip('0123456789'): cell_value(cell, strings)
                 for cell in row.findall('m:c', NS)}
        number = numeric(cells.get('A'))
        name = cells.get('B')
        kcal = numeric(cells.get('D'), 0)
        protein, fat, carbs = (numeric(cells.get(column), 1) for column in ('F', 'G', 'I'))
        if not number or not number.is_integer() or not name or None in (kcal, protein, fat, carbs):
            continue
        if number in seen_ids:
            raise ValueError(f'Duplicate TACO food number {number:g}')
        seen_ids.add(number)
        foods.append({
            'id': int(number), 'name': name,
            'kcal': int(kcal), 'protein': protein, 'fat': fat, 'carbs': carbs,
        })
    if not foods:
        raise ValueError('No food rows with numeric nutrition values found')
    return foods


def render(foods: list[dict]) -> str:
    rows = []
    for food in foods:
        aliases = ALIASES.get(food['id'], [])
        alias_line = f"    aliases: {json.dumps(aliases, ensure_ascii=False)},\n" if aliases else ''
        rows.append(
            '  {\n'
            f"    id: 'taco-{food['id']}',\n"
            f"    name: {json.dumps(food['name'], ensure_ascii=False)},\n"
            f'{alias_line}'
            "    sourceName: 'TACO',\n"
            '    sourceUrl: tacoSource,\n'
            f"    per100: {{ kcal: {food['kcal']}, protein: {food['protein']}, fat: {food['fat']}, carbs: {food['carbs']} }},\n"
            '  },'
        )
    return (
        "import type { CatalogFood } from './food-data';\n\n"
        f"const tacoSource = '{PDF_URL}';\n\n"
        '/** TACO 4th edition, NEPA/Unicamp. Macro values per 100 g edible portion. */\n'
        'export const tacoFoodCatalog: readonly CatalogFood[] = [\n'
        + '\n'.join(rows) + '\n];\n'
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--workbook', type=Path, help='Use a local copy of the official XLSX')
    parser.add_argument('--output', type=Path, default=Path('src/taco-food-data.ts'))
    args = parser.parse_args()
    workbook = args.workbook.read_bytes() if args.workbook else download(WORKBOOK_URL)
    foods = read_rows(workbook)
    args.output.write_text(render(foods), encoding='utf-8')
    print(f'Wrote {len(foods)} TACO foods to {args.output}')


if __name__ == '__main__':
    main()
