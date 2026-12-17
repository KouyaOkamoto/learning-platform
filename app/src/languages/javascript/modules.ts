// JavaScript のファイルを読み解く（acorn）。構文の確認、ES モジュールか CommonJS かの見分け、
// import の行き先（"./util.js" など）を書き換えるための位置を出す。Worker の中と、テストで使う。
import { parse, type Node, type Options } from "acorn";

export type ModuleKind = "esm" | "cjs";

export interface SyntaxProblem {
  line: number;
  col: number;
  message: string;
}

/** import の行き先の文字列（引用符を含む）の位置 */
export interface Specifier {
  value: string;
  start: number;
  end: number;
}

export interface Analysis {
  kind: ModuleKind;
  specifiers: Specifier[];
}

const BASE: Options = { ecmaVersion: "latest", allowHashBang: true, locations: true };

type AcornError = SyntaxError & { pos?: number; loc?: { line: number; column: number } };

/**
 * ファイルを読み解く。Node.js と同じく、.mjs は ES モジュール、.cjs は CommonJS。
 * .js は CommonJS として読めればそうし、import / export などで読めなければ ES モジュールとして読む。
 */
export function analyze(name: string, code: string): Analysis | SyntaxProblem {
  const asModule = () => parse(code, { ...BASE, sourceType: "module" });
  const asScript = () => parse(code, { ...BASE, sourceType: "script", allowReturnOutsideFunction: true });
  if (name.endsWith(".mjs")) return tryParse(asModule, "esm");
  if (name.endsWith(".cjs")) return tryParse(asScript, "cjs");
  const script = tryParse(asScript, "cjs");
  if (!("message" in script)) return script;
  const mod = tryParse(asModule, "esm");
  if (!("message" in mod)) return mod;
  // どちらでも読めなければ、ES モジュールとして読んだときの誤りを出す（import を使うコードが多いため）
  return mod;
}

function tryParse(run: () => Node, kind: ModuleKind): Analysis | SyntaxProblem {
  try {
    const ast = run();
    return { kind, specifiers: kind === "esm" ? collectSpecifiers(ast) : [] };
  } catch (e) {
    const err = e as AcornError;
    return { line: err.loc?.line ?? 0, col: (err.loc?.column ?? 0) + 1, message: err.message.replace(/\s*\(\d+:\d+\)$/, "") };
  }
}

type AnyNode = Node & { [key: string]: unknown };

/** 静的な import / export ... from と、文字列を渡す import() の行き先を集める。 */
function collectSpecifiers(ast: Node): Specifier[] {
  const out: Specifier[] = [];
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    const n = node as AnyNode;
    if (typeof n.type !== "string") return;
    const isFrom = n.type === "ImportDeclaration" || n.type === "ExportAllDeclaration" || n.type === "ExportNamedDeclaration";
    if (isFrom || n.type === "ImportExpression") {
      const src = n.source as (AnyNode & { value?: unknown }) | null | undefined;
      if (src && src.type === "Literal" && typeof src.value === "string") out.push({ value: src.value, start: src.start, end: src.end });
    }
    for (const [k, v] of Object.entries(n)) {
      if (k !== "loc" && v && typeof v === "object") visit(v);
    }
  };
  visit(ast);
  return out.sort((a, b) => a.start - b.start);
}

/** 行き先を置き換える。replace が null を返したものはそのまま。 */
export function rewriteSpecifiers(code: string, specifiers: Specifier[], replace: (value: string) => string | null): string {
  let out = "";
  let last = 0;
  for (const s of specifiers) {
    const next = replace(s.value);
    if (next === null) continue;
    out += code.slice(last, s.start) + JSON.stringify(next);
    last = s.end;
  }
  return out + code.slice(last);
}

/** "./util.js"・"./util"・"util.js" などを、ファイルの名前に直す（フォルダは使わない決まり）。見つからなければ null。 */
export function resolveLocal(spec: string, names: string[]): string | null {
  if (!spec.startsWith("./") && !spec.startsWith("../") && !spec.startsWith("/")) return null;
  const base = spec.replace(/^(\.\.?\/)+|^\//, "");
  for (const candidate of [base, `${base}.js`, `${base}.mjs`, `${base}.cjs`, `${base}/index.js`]) {
    if (names.includes(candidate)) return candidate;
  }
  return null;
}
