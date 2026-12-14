# export_weekly.py 使用说明

## 用途

从运营后台导出的订单明细表（xlsx）中，按区域汇总当周营收与新签订单数，输出一份可以直接贴进周报的 CSV，避免每周手拉透视表。

## 用法

```bash
# 在仓库根目录执行，周编号必填
python scripts/export_weekly.py --week 50

# 指定输入文件和输出路径
python scripts/export_weekly.py --week 50 --input data/detail-1207.xlsx --out out/weekly.csv
```

## 参数

| 参数 | 说明 | 默认值 |
| --- | --- | --- |
| `--week` | ISO 周编号，必填 | 无 |
| `--input` | 订单明细表路径（xlsx） | `data/detail.xlsx` |
| `--out` | 输出 CSV 路径 | `out/weekly.csv` |
| `--region-col` | 区域列名，模板改过表头时用 | `region` |
| `--encoding` | 输出文件编码 | `utf-8-sig` |

## 输入文件格式

明细表第一个工作表的第一行必须是表头，至少包含以下列：

| 列名 | 含义 |
| --- | --- |
| `order_id` | 订单号，允许重复（一个订单多行） |
| `region` | 区域，如 华东 / 华南 |
| `amount` | 订单金额，单位万元 |
| `paid_at` | 支付时间，`YYYY-MM-DD HH:MM` |
| `is_new` | 是否新签，1 或 0 |

## 定时任务

每周一 09:00 自动导出上周数据，输出文件按周编号归档：

```bash
# crontab -e
0 9 * * 1 cd /srv/ops && python3 scripts/export_weekly.py --week "$(date +\%V)" --out "out/weekly-$(date +\%V).csv" >> logs/export.log 2>&1
```

注意 crontab 里 `%` 必须写成 `\%`，否则会被 cron 当作换行截断命令。

## Windows 下的编码

Windows 计划任务跑批时，控制台默认代码页是 GBK，日志重定向出来就是乱码。两种处理方式：

```bash
# 方式一：强制 Python 走 UTF-8 再重定向
set PYTHONIOENCODING=utf-8 && python scripts\export_weekly.py --week 50 >> logs\export.log 2>&1

# 方式二：schtasks 里包一层 chcp 65001
schtasks /create /tn weekly-export /tr "cmd /c chcp 65001 && python C:\ops\export_weekly.py --week %1" /sc weekly /d MON /st 09:00
```

输出文件默认 `utf-8-sig`（带 BOM），Excel 双击打开不会乱码；下游工具不接受 BOM 时传 `--encoding utf-8`。

## 常见问题

**Q：运行时报「明细表缺少列」？**
A：导出模板的表头改过列名。用 `--region-col` 对齐区域列；其余列名以本页表格为准，不要手动改脚本。

**Q：CSV 打开是乱码？**
A：优先看上面的「Windows 下的编码」一节；Linux 终端乱码一般是 `LANG` 没设成 UTF-8。
