// 関数呼び出し（function）の採点で使う、呼び出し側のコード（ハーネス）を作る。
// fs を使わない純粋な関数だけを置き、ブラウザ（道場の採点）と Node（模範解答の確認）の両方から使う。
//
// ハーネスはテストケースの call を順に評価し、戻り値を言語ごとの表示形式で文字列にして、
// 1件ごとに `@@DOJO@@<番号>\t<結果>` の1行を標準出力に書く。結果は UTF-8 を Base64 にしたもの。
// 例外が出たら、結果の先頭を "!" にする（"!例外名: メッセージ"）。
//
// 表示形式（expected はこの形で書く）:
//   java        null / 文字列は "…"（\n などはエスケープ）/ 文字は '…' / 配列・Collection は [a, b] /
//               Map は {k=v, …}（キーと値も同じ規則）/ Optional は Optional[v] か Optional.empty / それ以外は String.valueOf
//   python      repr(戻り値)
//   javascript  JSON.stringify(戻り値)。undefined は "undefined"

export const RESULT_MARK = "@@DOJO@@";

/** 戻り値どうしを比べる（前後の空白だけ無視する）。 */
export function sameResult(actual, expected) {
  return actual.trim() === expected.trim();
}

/** ハーネスの出力を、テストケースの番号ごとの結果にする。 */
export function parseHarnessOutput(stdout) {
  const results = new Map();
  for (const line of stdout.split("\n")) {
    if (!line.startsWith(RESULT_MARK)) continue;
    const [index, b64 = ""] = line.slice(RESULT_MARK.length).split("\t");
    results.set(Number(index), decodeBase64(b64.trim()));
  }
  return results;
}

function decodeBase64(b64) {
  const bin = atob(b64);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

const JAVA_HEADER = `import java.util.*;
import java.util.function.*;
import java.util.stream.*;

public class DojoHarness {
    interface Call { Object run() throws Throwable; }

    public static void main(String[] args) {
`;

const JAVA_FOOTER = `    }

    static void check(int i, Call call) {
        String out;
        try {
            out = show(call.run());
        } catch (Throwable e) {
            out = "!" + e.getClass().getName() + ": " + e.getMessage();
        }
        System.out.println("${RESULT_MARK}" + i + "\\t" + Base64.getEncoder().encodeToString(out.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    }

    static String show(Object o) {
        if (o == null) return "null";
        if (o instanceof String s) return quote(s, '"');
        if (o instanceof Character c) return quote(String.valueOf(c), '\\'');
        if (o.getClass().isArray()) {
            StringJoiner j = new StringJoiner(", ", "[", "]");
            int n = java.lang.reflect.Array.getLength(o);
            for (int i = 0; i < n; i++) j.add(show(java.lang.reflect.Array.get(o, i)));
            return j.toString();
        }
        if (o instanceof Map<?, ?> m) {
            StringJoiner j = new StringJoiner(", ", "{", "}");
            for (Map.Entry<?, ?> e : m.entrySet()) j.add(show(e.getKey()) + "=" + show(e.getValue()));
            return j.toString();
        }
        if (o instanceof Collection<?> c) {
            StringJoiner j = new StringJoiner(", ", "[", "]");
            for (Object e : c) j.add(show(e));
            return j.toString();
        }
        if (o instanceof Optional<?> op) return op.map(v -> "Optional[" + show(v) + "]").orElse("Optional.empty");
        return String.valueOf(o);
    }

    static String quote(String s, char q) {
        StringBuilder sb = new StringBuilder().append(q);
        for (char c : s.toCharArray()) {
            switch (c) {
                case '\\n' -> sb.append("\\\\n");
                case '\\t' -> sb.append("\\\\t");
                case '\\r' -> sb.append("\\\\r");
                case '\\\\' -> sb.append("\\\\\\\\");
                default -> {
                    if (c == q) sb.append('\\\\');
                    sb.append(c);
                }
            }
        }
        return sb.append(q).toString();
    }
}
`;

/**
 * 関数呼び出しの採点用ハーネスを作る。
 * @param {string} language
 * @param {{name: string, code: string}[]} files 解答のファイル（読み取り専用のファイルも含める）
 * @param {{call: string}[]} testCases
 * @returns {{files: {name: string, code: string}[], entry: string}} 足すファイルと、実行の入口
 */
export function buildFunctionHarness(language, files, testCases) {
  const one = (s) => s.replace(/\s*\n\s*/g, " ");
  if (language === "java") {
    const body = testCases.map((t, i) => `        check(${i}, () -> (Object) (${one(t.call)}));\n`).join("");
    return { files: [{ name: "DojoHarness.java", code: JAVA_HEADER + body + JAVA_FOOTER }], entry: "DojoHarness" };
  }
  if (language === "python") {
    const modules = files.filter((f) => f.name.endsWith(".py")).map((f) => f.name.slice(0, -3));
    const code = `import base64, importlib

_ns = {}
for _m in ${JSON.stringify(modules)}:
    _ns.update({k: v for k, v in vars(importlib.import_module(_m)).items() if not k.startswith("_")})

for _i, _call in enumerate(${JSON.stringify(testCases.map((t) => t.call))}):
    try:
        _out = repr(eval(_call, dict(_ns)))
    except BaseException as _e:
        _out = "!" + type(_e).__name__ + ": " + str(_e)
    print("${RESULT_MARK}" + str(_i) + "\\t" + base64.b64encode(_out.encode("utf-8")).decode("ascii"), flush=True)
`;
    return { files: [{ name: "dojo_harness.py", code }], entry: "dojo_harness.py" };
  }
  if (language === "javascript") {
    const modules = files.filter((f) => f.name.endsWith(".js")).map((f) => f.name);
    // import の行き先は文字列のまま書く（ブラウザの道場は import の行き先を読み取ってファイルにつなぐため）
    const imports = modules.map((f) => `import(${JSON.stringify("./" + f)})`).join(", ");
    const code = `const ns = Object.assign({}, ...(await Promise.all([${imports}])));
const keys = Object.keys(ns);
const calls = ${JSON.stringify(testCases.map((t) => t.call))};
for (let i = 0; i < calls.length; i++) {
  let out;
  try {
    let v = new Function(...keys, "return (" + calls[i] + ");")(...keys.map((k) => ns[k]));
    if (v instanceof Promise) v = await v;
    out = v === undefined ? "undefined" : JSON.stringify(v);
  } catch (e) {
    out = "!" + (e?.name ?? "Error") + ": " + (e?.message ?? String(e));
  }
  console.log("${RESULT_MARK}" + i + "\\t" + Buffer.from(out, "utf8").toString("base64"));
}
`;
    return { files: [{ name: "dojo_harness.mjs", code }], entry: "dojo_harness.mjs" };
  }
  throw new Error(`function grading is not supported for ${language}`);
}
