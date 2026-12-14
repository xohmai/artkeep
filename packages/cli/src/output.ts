/* 终端输出：对齐的表格、时间、链接，以及需要用户回答的提问。 */

import { StringDecoder } from "node:string_decoder";
import readline from "node:readline";
import { CliError } from "./errors.ts";

const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/;

/** 一个字符串在终端里占几列：汉字、全角符号算两列 */
export function displayWidth(text: string): number {
  let width = 0;
  for (const ch of text) width += WIDE.test(ch) ? 2 : 1;
  return width;
}

/** 按显示宽度截断，超出的部分换成省略号 */
export function clip(text: string, max: number): string {
  if (displayWidth(text) <= max) return text;
  let out = "";
  let width = 0;
  for (const ch of text) {
    const next = WIDE.test(ch) ? 2 : 1;
    if (width + next > max - 1) break;
    out += ch;
    width += next;
  }
  return `${out}…`;
}

function pad(text: string, width: number, align: "left" | "right"): string {
  const gap = " ".repeat(Math.max(0, width - displayWidth(text)));
  return align === "right" ? gap + text : text + gap;
}

export interface Column {
  title: string;
  align?: "left" | "right";
}

/** 表头一行，之后每行数据，列之间空两格 */
export function renderTable(columns: Column[], rows: string[][]): string {
  const widths = columns.map((column, index) =>
    Math.max(displayWidth(column.title), ...rows.map((row) => displayWidth(row[index] ?? ""))),
  );
  const line = (cells: string[]) =>
    cells
      .map((cell, index) => pad(cell, widths[index], columns[index].align ?? "left"))
      .join("  ")
      .trimEnd();
  return [columns.map((column) => column.title), ...rows].map(line).join("\n");
}

/** 本地时间，形如 2026-12-14 10:20 */
export function formatTime(ms: number | null): string {
  if (ms === null) return "—";
  const date = new Date(ms);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

const INDENT = "  ";

/** 一行一个「名字：值」，名字对齐 */
export function renderFields(fields: [label: string, value: string][]): string {
  const width = Math.max(...fields.map(([label]) => displayWidth(label)));
  return fields.map(([label, value]) => `${INDENT}${pad(label, width, "left")}  ${value}`).join("\n");
}

export const indent = (text: string): string =>
  text
    .split("\n")
    .map((line) => `${INDENT}${line}`)
    .join("\n");

/** 要用户回答是或否。不是交互式终端时问不了，直接报错 */
export function confirm(question: string): Promise<boolean> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new CliError("现在不是交互式终端，没法向你确认。确定要这么做的话请加上 --yes", "needs_confirmation");
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(`${question}（y/N）`, (answer) => {
      rl.close();
      resolve(/^y(es)?$/i.test(answer.trim()));
    });
  });
}

/** 让用户输入口令，屏幕上不回显 */
export function promptHidden(question: string): Promise<string> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new CliError("现在不是交互式终端，没法不回显地输入口令。请改用 --passphrase <口令> 传入", "needs_tty");
  }
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    let value = "";
    const decoder = new StringDecoder("utf8");
    const finish = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off("data", onData);
      process.stdout.write("\n");
      resolve(value);
    };
    const onData = (chunk: Buffer) => {
      for (const key of decoder.write(chunk)) {
        if (key === "\r" || key === "\n") {
          finish();
          return;
        }
        if (key === "\u0003") {
          stdin.setRawMode(false);
          stdin.pause();
          reject(new CliError("已取消", "aborted", 130));
          return;
        }
        if (key === "\u007f" || key === "\b") value = value.slice(0, -1);
        else if (key >= " ") value += key;
      }
    };
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

/** 给脚本用的输出：原样的 JSON */
export function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

export const out = (text = ""): void => {
  process.stdout.write(`${text}\n`);
};

/** 给人看的提示，走标准错误，不搅混标准输出上的结果 */
export const err = (text = ""): void => {
  process.stderr.write(`${text}\n`);
};
