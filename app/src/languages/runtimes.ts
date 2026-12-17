import type { Language } from "../shared/validation";
import { javaRuntime } from "./java-runtime";
import type { Runtime } from "./runtime";

/** ブラウザで実行できる言語なら、その実行環境。まだ対応していなければ null。 */
export function runtimeFor(language: Language): Runtime | null {
  if (language === "java") return javaRuntime();
  return null;
}
