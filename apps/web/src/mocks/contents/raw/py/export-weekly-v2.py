#!/usr/bin/env python3
"""每周经营数据导出脚本（纯标准库版）。

v1 依赖 pandas，但部署机不允许连外网装包，为几百行汇总引入 pandas 也太重；
xlsx 本质是 zip 包里的一组 XML，用 zipfile + xml.etree 解析 sharedStrings
和第一个工作表就够用，于是改写成零依赖版本。行为与 v1 保持一致。

用法：
    python scripts/export_weekly.py --week 50
    python scripts/export_weekly.py --week 50 --input data/detail-1207.xlsx
"""

import argparse
import csv
import datetime
import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

# 周报固定出现的区域顺序；缺失区域补 0，保证每周表格结构一致
REGION_ORDER = ["华东", "华南", "华北", "西南", "东北"]
NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"


def parse_args() -> argparse.Namespace:
    """解析命令行参数。"""
    parser = argparse.ArgumentParser(description="按区域汇总订单明细，导出周报用 CSV（零依赖）")
    parser.add_argument("--week", type=int, required=True, help="ISO 周编号，例如 50")
    parser.add_argument("--input", default="data/detail.xlsx", help="订单明细表路径（xlsx）")
    parser.add_argument("--out", default="out/weekly.csv", help="输出 CSV 路径")
    return parser.parse_args()


def _col_index(letters: str) -> int:
    """列字母转下标：A -> 0，B -> 1，AA -> 26。"""
    n = 0
    for ch in letters:
        n = n * 26 + (ord(ch) - 64)
    return n


def _col_letter(index: int) -> str:
    """下标转列字母：0 -> A，26 -> AA。"""
    letters = ""
    while True:
        letters = chr(65 + index % 26) + letters
        if index < 26:
            return letters
        index = index // 26 - 1


def read_xlsx(path: Path) -> list[list[str]]:
    """读取 xlsx 第一个工作表，返回字符串二维表（含表头）。"""
    with zipfile.ZipFile(path) as z:
        # 共享字符串表：文本格式的单元格只存索引，正文都在这里
        shared: list[str] = []
        if "xl/sharedStrings.xml" in z.namelist():
            root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in root.iter(f"{{{NS}}}si"):
                shared.append("".join(t.text or "" for t in si.iter(f"{{{NS}}}t")))

        # 只取第一个工作表，忽略尺寸声明里可能缺失的行列
        sheet = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))
        rows: list[list[str]] = []
        for row in sheet.iter(f"{{{NS}}}row"):
            cells: dict[int, str] = {}
            for c in row.iter(f"{{{NS}}}c"):
                ref = c.get("r", "")
                m = re.match(r"[A-Z]+", ref)
                if not m:
                    continue
                v = c.find(f"{{{NS}}}v")
                if v is None or v.text is None:
                    continue
                if c.get("t") == "s":  # 共享字符串：v 里存的是索引
                    cells[_col_index(m.group())] = shared[int(v.text)]
                else:
                    cells[_col_index(m.group())] = v.text
            if cells:
                width = max(cells) + 1
                rows.append([cells.get(i, "") for i in range(width)])
        return rows


def isoweek(date_text: str) -> int:
    """从支付时间文本里算 ISO 周编号；解析失败返回 0，自然被周过滤掉。"""
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", date_text)
    if not m:
        return 0
    d = datetime.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    return d.isocalendar().week


def summarize(rows: list[list[str]], week: int) -> list[list[str]]:
    """按表头筛出目标周的记录，按区域汇总营收与新签订单数。"""
    header = rows[0]
    idx = {name: i for i, name in enumerate(header)}
    for col in ("order_id", "region", "amount", "paid_at", "is_new"):
        if col not in idx:
            raise SystemExit(f"明细表缺少列：{col}，请检查导出模板")

    # 累加器：区域 -> [营收, 订单数, 新签订单]
    stat: dict[str, list[float]] = {r: [0.0, 0, 0] for r in REGION_ORDER}
    for row in rows[1:]:
        if isoweek(row[idx["paid_at"]]) != week:
            continue
        region = row[idx["region"]]
        if region not in stat:
            stat[region] = [0.0, 0, 0]
        amount = float(row[idx["amount"]] or 0)
        stat[region][0] += amount
        stat[region][1] += 1
        stat[region][2] += int(row[idx["is_new"]] or 0)

    out: list[list[str]] = [["region", "revenue_wan", "orders", "new_orders"]]
    for region in REGION_ORDER + [r for r in stat if r not in REGION_ORDER]:
        revenue, orders, new_orders = stat[region]
        out.append([region, f"{revenue:.1f}", str(orders), str(new_orders)])

    # 合计行
    totals = [sum(float(r[1]) for r in out[1:]),
              sum(int(r[2]) for r in out[1:]),
              sum(int(r[3]) for r in out[1:])]
    out.append(["合计", f"{totals[0]:.1f}", str(totals[1]), str(totals[2])])
    return out


def main() -> None:
    args = parse_args()
    rows = read_xlsx(Path(args.input))
    if not rows:
        raise SystemExit("明细表为空，请检查 --input")
    result = summarize(rows, args.week)
    if len(result) == 2:  # 只有表头和合计行，说明没有命中任何记录
        raise SystemExit(f"第 {args.week} 周没有订单记录，请检查 --input 与 --week")

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    # utf-8-sig 带 BOM，财务用 Excel 双击打开不乱码
    with out.open("w", newline="", encoding="utf-8-sig") as f:
        csv.writer(f).writerows(result)
    print(f"已写出 {out}，共 {len(result)} 行")


if __name__ == "__main__":
    main()
