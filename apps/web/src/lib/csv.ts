/** 解析 CSV：支持引号、转义引号和换行，返回去掉末尾空行的二维数组。 */
export function parseCsv(text: string, limit = 2000): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = 0;
  const end = text.length;
  while (i < end && rows.length < limit) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      quoted = true;
      i += 1;
      continue;
    }
    if (ch === ",") {
      row.push(field);
      field = "";
      i += 1;
      continue;
    }
    if (ch === "\r") {
      i += 1;
      continue;
    }
    if (ch === "\n") {
      row.push(field);
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
      field = "";
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  return rows;
}

/** 猜分隔符：第一行里制表符多于逗号就用制表符。 */
export function delimiterOf(text: string): "," | "\t" {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const tabs = (firstLine.match(/\t/g) ?? []).length;
  const commas = (firstLine.match(/,/g) ?? []).length;
  return tabs > commas ? "\t" : ",";
}

/** 数字列右对齐用的判断：空值或数值占比过半就当数字列。 */
export function numericColumns(rows: string[][]): boolean[] {
  const width = Math.max(...rows.map((r) => r.length), 0);
  const stats = Array.from({ length: width }, () => ({ n: 0, num: 0 }));
  for (const row of rows.slice(1)) {
    row.forEach((cell, c) => {
      const s = cell.trim();
      if (s === "") return;
      stats[c].n += 1;
      if (/^[−\-+]?[\d,]+(\.\d+)?%?$/.test(s) || /^[\d.]+$/.test(s)) stats[c].num += 1;
    });
  }
  return stats.map((s) => s.n > 0 && s.num / s.n >= 0.6);
}
