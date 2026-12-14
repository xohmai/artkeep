/* 轻量的代码高亮：够看就好，不追求和编辑器完全一致。 */

export type TokenType = "plain" | "kw" | "str" | "num" | "com" | "key" | "fn" | "punct" | "bool";

export interface Token {
  type: TokenType;
  text: string;
}

export type Lang = "json" | "python" | "shell" | "js" | "yaml" | "text";

interface LangSpec {
  line: string[];
  block: [string, string][];
  strings: string[];
  keywords: string[];
}

const SHELL_WORDS =
  "if then else elif fi for while do done case esac function in select until time return exit local export readonly declare unset set source alias shift trap eval exec cd echo printf read test".split(
    " ",
  );

const SPECS: Record<Lang, LangSpec> = {
  json: { line: ["//"], block: [["/*", "*/"]], strings: ['"'], keywords: ["true", "false", "null"] },
  python: {
    line: ["#"],
    block: [],
    strings: ['"""', "'''", '"', "'"],
    keywords:
      "def class return if elif else for while in not and or is None True False import from as with try except finally raise lambda pass continue break global nonlocal assert yield async await del".split(
        " ",
      ),
  },
  shell: { line: ["#"], block: [], strings: ['"', "'", "`"], keywords: SHELL_WORDS },
  js: {
    line: ["//"],
    block: [["/*", "*/"]],
    strings: ['"', "'", "`"],
    keywords:
      "const let var function return if else for while do new class extends import export from default async await try catch finally throw typeof instanceof in of switch case break continue yield delete void this null undefined true false".split(
        " ",
      ),
  },
  yaml: { line: ["#"], block: [], strings: ['"', "'"], keywords: ["true", "false", "null", "yes", "no"] },
  text: { line: [], block: [], strings: [], keywords: [] },
};

export function langOf(path: string): Lang {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "json" || ext === "jsonl") return "json";
  if (ext === "py") return "python";
  if (ext === "sh" || ext === "bash" || ext === "zsh") return "shell";
  if (["js", "mjs", "cjs", "jsx", "ts", "tsx", "css", "scss", "vue", "svelte"].includes(ext)) return "js";
  if (["yaml", "yml", "toml"].includes(ext)) return "yaml";
  return "text";
}

const START_RE = /[A-Za-z_$\u0080-\uffff]/;
const PART_RE = /[A-Za-z0-9_$\u0080-\uffff]/;
const DIGIT_RE = /[0-9]/;
const PUNCT = /[{}()[\],;:=<>+\-*/!?&|]/;

/** 把整段文本切成带类型的片段，片段里保留换行。 */
export function tokenize(text: string, lang: Lang): Token[] {
  const spec = SPECS[lang] ?? SPECS.text;
  const tokens: Token[] = [];
  const push = (type: TokenType, s: string) => {
    if (s) tokens.push({ type, text: s });
  };
  let i = 0;

  while (i < text.length) {
    const rest = text.slice(i);
    const ch = text[i];

    const block = spec.block.find(([open]) => rest.startsWith(open));
    if (block) {
      const close = text.indexOf(block[1], i + block[0].length);
      const end = close < 0 ? text.length : close + block[1].length;
      push("com", text.slice(i, end));
      i = end;
      continue;
    }

    const line = spec.line.find((prefix) => rest.startsWith(prefix));
    if (line) {
      const end = text.indexOf("\n", i);
      const stop = end < 0 ? text.length : end;
      push("com", text.slice(i, stop));
      i = stop;
      continue;
    }

    const quote = spec.strings.find((q) => rest.startsWith(q));
    if (quote) {
      let j = i + quote.length;
      while (j < text.length) {
        if (text[j] === "\\" && quote.length === 1) {
          j += 2;
          continue;
        }
        if (text.startsWith(quote, j)) {
          j += quote.length;
          break;
        }
        j += 1;
      }
      const whole = text.slice(i, j);
      // JSON 里冒号前面的是键
      const isKey = lang === "json" && /^\s*:/.test(text.slice(j));
      push(isKey ? "key" : "str", whole);
      i = j;
      continue;
    }

    if (ch === "$" && lang === "shell") {
      let j = i + 1;
      while (j < text.length && PART_RE.test(text[j])) j += 1;
      push("kw", text.slice(i, j));
      i = j;
      continue;
    }

    if (START_RE.test(ch)) {
      let j = i;
      while (j < text.length && PART_RE.test(text[j])) j += 1;
      const word = text.slice(i, j);
      let k = j;
      while (k < text.length && (text[k] === " " || text[k] === "\t")) k += 1;
      const prev = tokens[tokens.length - 1];
      const atLineStart = !prev || /\n[ \t]*$/.test(prev.text);
      let type: TokenType = "plain";
      if (spec.keywords.includes(word)) type = /^(true|false|null|none|yes|no)$/i.test(word) ? "bool" : "kw";
      else if (lang === "yaml" && atLineStart && text[k] === ":") type = "key";
      else if (text[k] === "(" || prev?.text === "def" || prev?.text === "function") type = "fn";
      push(type, word);
      i = j;
      continue;
    }

    if (DIGIT_RE.test(ch) || (ch === "." && DIGIT_RE.test(text[i + 1] ?? ""))) {
      let j = i;
      while (j < text.length && /[0-9a-fA-FxX._eE]/.test(text[j])) j += 1;
      push("num", text.slice(i, j));
      i = j;
      continue;
    }

    if (PUNCT.test(ch)) {
      push("punct", ch);
      i += 1;
      continue;
    }

    // 其余（空白、中文、其它符号）成段吞掉
    let j = i + 1;
    while (j < text.length) {
      const c = text[j];
      if (START_RE.test(c) || DIGIT_RE.test(c) || c === "." || PUNCT.test(c) || c === '"' || c === "'" || c === "`" || c === "#" || c === "$") break;
      j += 1;
    }
    push("plain", text.slice(i, j));
    i = j;
  }
  return tokens;
}

/** 切成行，行内是片段。 */
export function tokenizeLines(text: string, lang: Lang): Token[][] {
  const lines: Token[][] = [[]];
  for (const token of tokenize(text, lang)) {
    const parts = token.text.split("\n");
    parts.forEach((part, idx) => {
      if (idx > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ type: token.type, text: part });
    });
  }
  return lines;
}

const COLOR: Record<TokenType, string> = {
  plain: "text-fg-2",
  kw: "text-copper-text",
  str: "text-success",
  num: "text-info",
  com: "text-fg-4 italic",
  key: "text-copper-text-bright",
  fn: "text-code-fn",
  punct: "text-fg-3",
  bool: "text-copper-text",
};

export function tokenClass(type: TokenType): string {
  return COLOR[type];
}
