// clang の出力（標準エラー）を道場の診断の形にする。実行時のエラーを日本語の説明にする。
import type { CompileDiagnostic } from "../runtime";

const LINE = /^(.+?):(\d+):(\d+): (fatal error|error|warning|note): (.*)$/;
const LINKER = /^wasm-ld: error: (?:[^:]*\.o: )?(.*)$/;

/** clang の標準エラーを診断にする。exitCode が 0 でないのに誤りが読み取れなければ、全文を1つの誤りにする。 */
export function parseClangOutput(stderr: string, exitCode: number): CompileDiagnostic[] {
  const out: CompileDiagnostic[] = [];
  for (const raw of stderr.split("\n")) {
    const line = raw.trimEnd();
    const m = LINE.exec(line);
    if (m) {
      const [, file = "", ln, col, level, message = ""] = m;
      const kind = level === "warning" ? "WARNING" : level === "note" ? "NOTE" : "ERROR";
      out.push({ kind, file, line: Number(ln), col: Number(col), message: explain(message) });
      continue;
    }
    const l = LINKER.exec(line);
    if (l) out.push({ kind: "ERROR", file: "", line: 0, col: 0, message: `リンクエラー: ${linkerMessage(l[1] ?? "")}` });
  }
  if (exitCode !== 0 && !out.some((d) => d.kind === "ERROR")) {
    out.push({ kind: "ERROR", file: "", line: 0, col: 0, message: stderr.trim() || `コンパイラが終了コード ${exitCode} で終わりました` });
  }
  return out;
}

/** 道場ならではの理由がある誤りに説明を足す。 */
function explain(message: string): string {
  if (/with exceptions disabled/.test(message)) return `${message}（道場の C++ では例外（try・throw）を使えません）`;
  return message;
}

function linkerMessage(m: string): string {
  const undef = /^undefined symbol: (.+)$/.exec(m)?.[1];
  if (undef) return undef === "main" || undef === "__main_argc_argv" ? "main 関数がありません" : `${undef} が定義されていません`;
  const dup = /^duplicate symbol: (.+)$/.exec(m)?.[1];
  if (dup) return `${dup} が2回以上定義されています`;
  return m;
}

/** main 関数の定義がありそうか（コメントと文字列を除いて main( を探す。マクロなどで作るものまでは見ない）。 */
export function hasMain(code: string): boolean {
  const bare = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, " ");
  return /\bmain\s*\(/.test(bare);
}

/** 実行中に止まったときの説明（WebAssembly のトラップを C の言葉で言い換える）。 */
export function describeTrap(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (e instanceof RangeError || /call stack/i.test(msg)) return "実行時エラー: 再帰が深すぎてスタックが足りません";
  if (/unreachable/i.test(msg)) return "実行時エラー: プログラムが異常終了しました（abort、assert の失敗など）";
  if (/out of bounds|memory access/i.test(msg)) return "実行時エラー: 範囲外のメモリにアクセスしました";
  if (/divide by zero|division by zero/i.test(msg)) return "実行時エラー: 整数を 0 で割りました";
  if (/integer overflow/i.test(msg)) return "実行時エラー: 整数の割り算があふれました";
  if (/indirect call|signature mismatch|table index/i.test(msg)) return "実行時エラー: 関数ポインタの呼び出しが不正です";
  return `実行時エラー: ${msg}`;
}
