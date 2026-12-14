# 评测集说明

## 评测集构成

| 任务类型 | 样本数 | 说明 |
| --- | --- | --- |
| 摘要写作 | 40 | 给定季度数据表，生成一段不超过 200 字的结论摘要 |
| 表格改写 | 35 | 把 CSV 明细改写成指定维度的汇总表，逐个核对数字 |
| 单位换算 | 25 | 万元 / 元 / 百分比之间的换算与单位标注 |
| 口径纠错 | 20 | 在故意埋错的报告里找出数字或单位错误并改正 |

## 打分规则

1. 数字正确性优先：任何一个关键数字与底表不符，该题直接记 0 分
2. 单位与口径：漏标单位扣 0.5 分，单位标错扣 1 分
3. 结构完整：缺少要求的段落或表格，每处扣 0.5 分，该项上限扣 2 分
4. 表达质量：出现编造事实或明显的模板腔，酌情再扣 0.5–1 分
5. 每题满分 5 分，取全部样本的平均分作为该版本总分

## 使用方式

```bash
# 全量评测，结果写入 reports/
python run_eval.py --suite all --out reports/

# 只跑表格改写一类，并限制样本数
python run_eval.py --suite table --limit 35 --out reports/table-only/
```

## 复现步骤

1. 用 `git checkout eval-20261210` 切到打分当天的提交，保证底表与提示词版本一致
2. 把 `data/q4-base.csv` 和 `data/week-detail.xlsx` 放到仓库根目录
3. 依次执行下面的命令，重跑全量评测并汇总

```bash
python run_eval.py --suite all --out reports/rerun/
python score_aggregate.py --dir reports/rerun/ --baseline reports/1210/
```

4. 对比 `summary.json` 里的总分与分项得分，差异超过 0.2 分先查底表版本，再查提示词 diff

> 注意：评测底表每月 1 日更新一次，月中只修错不改口径；跨月复现请先看 `data/CHANGELOG.md` 里的口径变更记录。
