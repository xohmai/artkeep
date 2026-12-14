/* Excel 解析：把工作簿读成预览器要的表格形状。这个文件单独打包，打开表格文件时才会加载。 */

import * as XLSX from "xlsx";
import { SHEET_PREVIEW_COLS, SHEET_PREVIEW_ROWS, type Cell, type Sheet } from "./content";

const pad = (n: number) => String(n).padStart(2, "0");

/** 日期只显示到天；带时间的显示到分。
    Excel 里的日期是不带时区的「墙上时间」，解析库把它放在 Date 的 UTC 字段上，
    所以这里要用 UTC 字段取：用本地字段的话，东八区会凭空多出 8 小时 */
function dateText(date: Date): string {
  const day = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  const midnight = date.getUTCHours() + date.getUTCMinutes() + date.getUTCSeconds() === 0;
  return midnight ? day : `${day} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

/** 一个单元格显示用的值 */
function cellValue(cell: XLSX.CellObject): string | number | boolean {
  if (cell.t === "b") return Boolean(cell.v);
  if (cell.t === "n") return Number(cell.v);
  if (cell.t === "d") return cell.v instanceof Date ? dateText(cell.v) : String(cell.v);
  // 文字取显示用的那一版（富文本、错误值、带格式的文字都在 w 里）
  return cell.w ?? String(cell.v);
}

function toCell(cell: XLSX.CellObject | undefined): Cell {
  if (!cell) return null;
  // 公式留着：公式栏要显示它，算出来的值照常显示在格子里
  const formula = typeof cell.f === "string" && cell.f !== "" ? `=${cell.f}` : null;
  // 有公式但没有存结果的（有些工具生成的工作簿不存结果）：格子是空的，公式照样留着
  if (cell.v === undefined || cell.v === null || cell.t === "z") return formula ? { f: formula, v: "" } : null;
  return formula ? { f: formula, v: cellValue(cell) } : cellValue(cell);
}

/** 工作簿文件的开头：xlsx、xlsm、ods 是 zip，xls 是 OLE 复合文档。别的就不是工作簿 */
function isWorkbook(buffer: ArrayBuffer): boolean {
  const head = new Uint8Array(buffer.slice(0, 4));
  const zip = [0x50, 0x4b, 0x03, 0x04];
  const ole = [0xd0, 0xcf, 0x11, 0xe0];
  return [zip, ole].some((signature) => signature.every((byte, i) => head[i] === byte));
}

/** 文件不是工作簿、或者已经损坏时抛出异常 */
export function parseWorkbook(buffer: ArrayBuffer): { sheets: Sheet[]; truncated: boolean } {
  // 解析库见到文字内容会当成 CSV 去读，一个顶着 xlsx 后缀的文本文件也能「读成功」。先认一下文件头
  if (!isWorkbook(buffer)) throw new Error("不是 Excel 工作簿");
  const workbook = XLSX.read(buffer, { type: "array", cellDates: true, dense: true });
  let truncated = false;
  const sheets: Sheet[] = [];

  workbook.SheetNames.forEach((name, index) => {
    // 隐藏的工作表不显示
    if (workbook.Workbook?.Sheets?.[index]?.Hidden) return;
    const sheet = workbook.Sheets[name] as { "!data"?: XLSX.CellObject[][]; "!cols"?: XLSX.ColInfo[] } | undefined;
    const data = sheet?.["!data"] ?? [];
    if (data.length > SHEET_PREVIEW_ROWS) truncated = true;
    const rows = data.slice(0, SHEET_PREVIEW_ROWS).map((row) => {
      if (row.length > SHEET_PREVIEW_COLS) truncated = true;
      return row.slice(0, SHEET_PREVIEW_COLS).map(toCell);
    });
    const widths = sheet?.["!cols"]?.map((col) => col.wch).filter((width): width is number => typeof width === "number");
    sheets.push(widths && widths.length > 0 ? { name, rows, widths } : { name, rows });
  });

  return { sheets, truncated };
}
