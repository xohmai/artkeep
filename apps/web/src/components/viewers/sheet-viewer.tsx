import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { SHEET_PREVIEW_COLS, SHEET_PREVIEW_ROWS, type Cell, type Sheet } from "@/lib/content";
import { delimiterOf, parseCsv } from "@/lib/csv";
import { clamp, cn } from "@/lib/utils";

const numberFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });

function isPercentColumn(header: string, value: number): boolean {
  return Math.abs(value) <= 1 && /率|占比|百分比|ratio|rate|percent/i.test(header);
}

/** 单元格的显示文字和是否右对齐。 */
export function formatCell(cell: Cell | undefined, header = ""): { text: string; numeric: boolean } {
  if (cell === undefined || cell === null) return { text: "", numeric: false };
  if (typeof cell === "number") {
    if (Number.isNaN(cell)) return { text: "#VALUE!", numeric: true };
    return { text: isPercentColumn(header, cell) ? `${(cell * 100).toFixed(1)}%` : numberFormat.format(cell), numeric: true };
  }
  if (typeof cell === "boolean") return { text: cell ? "TRUE" : "FALSE", numeric: true };
  if (typeof cell === "object") {
    const value = cell.v;
    const text = typeof value === "number" ? (isPercentColumn(header, value) ? `${(value * 100).toFixed(1)}%` : numberFormat.format(value)) : String(value);
    return { text, numeric: typeof value === "number" };
  }
  const trimmed = cell.trim();
  const numeric = trimmed !== "" && /^[−\-+]?[\d,]+(\.\d+)?%?$/.test(trimmed);
  return { text: cell, numeric };
}

export function colName(index: number): string {
  let n = index;
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

function colWidth(widths: (number | undefined)[] | undefined, col: number, rows: Cell[][]): number | undefined {
  const declared = widths?.[col];
  if (declared !== undefined) return clamp(declared * 7.6 + 16, 56, 460);
  let max = 6;
  for (const row of rows.slice(0, 300)) {
    const cell = row[col];
    const text = typeof cell === "string" ? cell : cell && typeof cell === "object" ? String(cell.v) : cell === undefined || cell === null ? "" : String(cell);
    // 中文一个字大约占两个宽度
    const length = [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? 2 : 1), 0);
    if (length > max) max = length;
  }
  return clamp(max * 7.6 + 20, 72, 460);
}

export interface GridCellRef {
  r: number;
  c: number;
}

interface DataGridProps {
  rows: Cell[][];
  widths?: (number | undefined)[];
  /** 开头几行是表头：加粗 */
  freeze?: number;
  selected: GridCellRef;
  onSelect: (cell: GridCellRef) => void;
}

const CELL = "h-7 max-w-[460px] overflow-hidden whitespace-nowrap border-r border-b border-[rgba(20,18,15,.11)] px-2 text-[13px] text-ink-text/90 tnum";
const HEAD_BG = "bg-[#f6f4f0] font-semibold text-ink-text";

/** 白纸上的表格：行号列和列标吸顶，可以点选，也可以用方向键移动。 */
export function DataGrid({ rows, widths, freeze = 1, selected, onSelect }: DataGridProps) {
  const cols = rows.reduce((max, row) => Math.max(max, row?.length ?? 0), 1);
  // 空白的行列也画出来，看起来才像一张表格而不是一小块
  const totalCols = Math.max(cols, 9);
  const totalRows = Math.max(rows.length, 32);
  const headers = Array.from({ length: cols }, (_, c) => (typeof rows[0]?.[c] === "string" ? (rows[0][c] as string) : ""));
  const widthsPx = Array.from({ length: cols }, (_, c) => colWidth(widths, c, rows));
  const filler = Math.max(96, 640 / (totalCols - cols) || 96);

  const move = (r: number, c: number) => {
    const next = { r: clamp(r, 0, Math.max(0, rows.length - 1)), c: clamp(c, 0, cols - 1) };
    onSelect(next);
    document.getElementById(`cell-${next.r}-${next.c}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    const { r, c } = selected;
    const moves: Record<string, [number, number]> = {
      ArrowUp: [r - 1, c],
      ArrowDown: [r + 1, c],
      ArrowLeft: [r, c - 1],
      ArrowRight: [r, c + 1],
      Enter: [r + 1, c],
      Tab: [r, c + (event.shiftKey ? -1 : 1)],
    };
    const target = moves[event.key];
    if (!target) return;
    event.preventDefault();
    move(target[0], target[1]);
  };

  return (
    <table
      className="border-separate border-spacing-0 text-[13px] outline-none paper-scope"
      tabIndex={0}
      onKeyDown={onKeyDown}
      aria-label="表格，可以用方向键移动选中的单元格"
    >
      <thead>
        <tr>
          <th className="sticky top-0 left-0 z-30 h-6 w-11 border-r border-b border-[rgba(20,18,15,.16)] bg-[#ebe9e4] text-center font-mono text-[11px] font-medium text-ink-text/55">
            {colName(selected.c)}
            {selected.r + 1}
          </th>
          {Array.from({ length: totalCols }, (_, c) => (
            <th
              key={c}
              className={cn(
                "sticky top-0 z-20 h-6 border-r border-b border-[rgba(20,18,15,.16)] bg-[#f1efeb] text-center font-mono text-[11px] font-medium text-ink-text/55 select-none",
                c === selected.c && "bg-[#f8e7cb] text-[#7a5212]",
              )}
              style={{ width: c < cols ? widthsPx[c] : filler, minWidth: c < cols ? widthsPx[c] : filler }}
            >
              {colName(c)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: totalRows }, (_, rowIndex) => {
          const r = rowIndex;
          const row = rows[r] ?? [];
          const isHead = r < freeze;
          return (
            <tr key={r}>
              <th
                className={cn(
                  "sticky left-0 z-10 h-7 w-11 border-r border-b border-[rgba(20,18,15,.11)] bg-[#f1efeb] text-center font-mono text-[11px] font-normal text-ink-text/50 select-none",
                  isHead && "bg-[#f6f4f0] font-medium text-ink-text/70",
                  r === selected.r && "bg-[#f8e7cb] text-[#7a5212]",
                )}
              >
                {r + 1}
              </th>
              {Array.from({ length: totalCols }, (_, c) => {
                const { text, numeric } = formatCell(row[c], headers[c]);
                const active = r === selected.r && c === selected.c;
                return (
                  <td
                    key={c}
                    id={`cell-${r}-${c}`}
                    aria-selected={active}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      onSelect({ r, c });
                    }}
                    className={cn(
                      CELL,
                      isHead && HEAD_BG,
                      numeric && "text-right",
                      active && "relative z-[5] bg-[#fdf1dc] outline outline-2 -outline-offset-2 outline-[#d9a24e]",
                    )}
                  >
                    {text}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const TAB = "h-7 shrink-0 rounded-md px-3 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60";

function FormulaBar({ rows, selected }: { rows: Cell[][]; selected: GridCellRef }) {
  const cell = rows[selected.r]?.[selected.c];
  const header = typeof rows[0]?.[selected.c] === "string" ? (rows[0][selected.c] as string) : "";
  const shown = formatCell(cell, header);
  const formula = cell && typeof cell === "object" ? cell.f : null;
  return (
    <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line px-3 font-mono text-xs">
      <span className="min-w-11 rounded-[5px] bg-secondary px-1.5 py-0.5 text-center text-fg-2">
        {colName(selected.c)}
        {selected.r + 1}
      </span>
      <span className="text-fg-4" aria-hidden="true">
        fx
      </span>
      <span className={cn("truncate", formula ? "text-copper-text" : "text-fg-3")} aria-live="polite">
        {formula ?? shown.text}
      </span>
      {formula && <span className="ml-auto shrink-0 text-fg-4">= {shown.text}</span>}
    </div>
  );
}

/** Excel：每个工作表是一张白纸表格，上面是工作表标签和公式栏。 */
export function SheetViewer({ sheets, truncated = false }: { sheets: Sheet[]; truncated?: boolean }) {
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<GridCellRef>({ r: 0, c: 0 });
  const current = sheets[index] ?? { name: "工作表 1", rows: [] };
  const rows = current.rows;

  useEffect(() => setSelected({ r: 0, c: 0 }), [index]);

  return (
    <div className="flex h-full flex-col">
      {sheets.length > 1 && (
        <div
          role="tablist"
          aria-label="工作表"
          className="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-3 py-1.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {sheets.map((item, i) => (
            <button
              key={item.name}
              type="button"
              role="tab"
              aria-selected={i === index}
              onClick={() => setIndex(i)}
              className={cn(
                TAB,
                i === index ? "bg-card font-medium text-foreground shadow-[inset_0_-2px_0_var(--copper-300)]" : "text-fg-3 hover:bg-accent hover:text-fg-2",
              )}
            >
              {item.name}
            </button>
          ))}
        </div>
      )}
      <FormulaBar rows={rows} selected={selected} />
      {truncated && (
        <p className="shrink-0 border-b border-line bg-copper-wash/60 px-3 py-1 text-xs leading-5 text-copper-text-bright">
          表格比较大，每个工作表只显示前 {SHEET_PREVIEW_ROWS} 行、前 {SHEET_PREVIEW_COLS} 列。要看完整内容请下载原件。
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-auto bg-paper-3">
        <DataGrid rows={rows} widths={current.widths} freeze={1} selected={selected} onSelect={setSelected} />
      </div>
    </div>
  );
}

/** CSV：按分隔符解析成表格，第一行当表头。 */
export function CsvViewer({ text }: { text: string }) {
  const [selected, setSelected] = useState<GridCellRef>({ r: 0, c: 0 });
  const rows = useMemo(() => {
    if (delimiterOf(text) === "\t") {
      return text
        .split(/\r?\n/)
        .filter((line) => line.trim() !== "")
        .slice(0, 3000)
        .map((line) => line.split("\t")) as Cell[][];
    }
    return parseCsv(text, 3000) as Cell[][];
  }, [text]);

  return (
    <div className="flex h-full flex-col">
      <FormulaBar rows={rows} selected={selected} />
      <div className="min-h-0 flex-1 overflow-auto bg-paper-3">
        <DataGrid rows={rows} freeze={1} selected={selected} onSelect={setSelected} />
      </div>
    </div>
  );
}
