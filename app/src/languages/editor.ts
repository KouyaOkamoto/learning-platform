// 言語ごとのエディタ設定（シンタックスハイライトなど）。言語を足すときはここに追加する。
import type { Extension } from "@codemirror/state";
import { java } from "@codemirror/lang-java";
import type { Language } from "../shared/validation";

const EDITOR_LANGUAGES: Partial<Record<Language, () => Extension>> = {
  java: () => java(),
};

/** 言語のハイライト設定。未対応の言語はハイライトなし。 */
export function editorLanguage(language: Language): Extension {
  return EDITOR_LANGUAGES[language]?.() ?? [];
}

/** 解答ファイルの表示名（エディタの上に出す）。 */
export const SOURCE_FILE_NAMES: Record<Language, string> = {
  java: "Main.java",
  python: "main.py",
  javascript: "main.js",
  c: "main.c",
  cpp: "main.cpp",
  csharp: "Program.cs",
};
