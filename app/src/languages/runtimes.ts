import type { Language } from "../shared/validation";
import { cppRuntime, cRuntime } from "./c-runtime";
import { csharpRuntime } from "./csharp-runtime";
import { javaRuntime } from "./java-runtime";
import { javascriptRuntime } from "./javascript-runtime";
import { pythonRuntime } from "./python-runtime";
import type { Runtime } from "./runtime";

/** ブラウザで実行できる言語なら、その実行環境。まだ対応していなければ null。 */
export function runtimeFor(language: Language): Runtime | null {
  if (language === "java") return javaRuntime();
  if (language === "python") return pythonRuntime();
  if (language === "javascript") return javascriptRuntime();
  if (language === "c") return cRuntime();
  if (language === "cpp") return cppRuntime();
  if (language === "csharp") return csharpRuntime();
  return null;
}
