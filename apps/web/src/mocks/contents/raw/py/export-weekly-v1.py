#!/usr/bin/env python3
"""每周经营数据导出脚本。

从运营后台导出的订单明细表（xlsx）里，按区域汇总当周营收与新签订单数，
生成 out/weekly.csv，供周报模板直接引用，替代每周手拉透视表。

用法：
    python scripts/export_weekly.py --week 50
    python scripts/export_weekly.py --week 50 --input data/detail-1207.xlsx
"""

import argparse
import sys
from pathlib import Path

import pandas as pd

# 周报固定出现的区域顺序；缺失区域补 0，保证每周表格结构一致
REGION_ORDER = ["华东", "华南", "华北", "西南", "东北"]


def parse_args() -> argparse.Namespace:
    """解析命令行参数。"""
    parser = argparse.ArgumentParser(description="按区域汇总订单明细，导出周报用 CSV")
    parser.add_argument("--week", type=int, required=True, help="ISO 周编号，例如 50")
    parser.add_argument("--input", default="data/detail.xlsx", help="订单明细表路径（xlsx）")
    parser.add_argument("--out", default="out/weekly.csv", help="输出 CSV 路径")
    return parser.parse_args()


def load_detail(path: Path, week: int) -> pd.DataFrame:
    """读取明细表并筛出目标周的记录。"""
    df = pd.read_excel(path, sheet_name=0)
    need = {"order_id", "region", "amount", "paid_at", "is_new"}
    missing = need - set(df.columns)
    if missing:
        raise SystemExit(f"明细表缺少列：{'、'.join(sorted(missing))}，请检查导出模板")
    df["paid_at"] = pd.to_datetime(df["paid_at"])
    week_no = df["paid_at"].dt.isocalendar().week.astype(int)
    return df[week_no == week]


def summarize(df: pd.DataFrame) -> pd.DataFrame:
    """按区域汇总营收与新签订单数，并追加合计行。"""
    grouped = df.groupby("region").agg(
        revenue_wan=("amount", "sum"),
        orders=("order_id", "count"),
        new_orders=("is_new", "sum"),
    )
    # reindex 而不是直接 groupby，保证区域顺序固定、缺失区域补 0
    grouped = grouped.reindex(REGION_ORDER, fill_value=0)
    grouped.loc["合计"] = grouped.sum()
    return grouped.reset_index().rename(columns={"region": "region"})


def main() -> None:
    args = parse_args()
    detail = load_detail(Path(args.input), args.week)
    if detail.empty:
        raise SystemExit(f"第 {args.week} 周没有订单记录，请检查 --input 与 --week")

    result = summarize(detail)
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    # utf-8-sig 带 BOM，财务用 Excel 双击打开不乱码
    result.to_csv(out, index=False, encoding="utf-8-sig", float_format="%.1f")
    print(f"已写出 {out}，共 {len(result)} 行")


if __name__ == "__main__":
    main()
