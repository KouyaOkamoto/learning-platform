// 言語ごとのエディタ設定（シンタックスハイライトなど）。言語を足すときはここに追加する。
import type { Extension } from "@codemirror/state";
import { cpp } from "@codemirror/lang-cpp";
import { java } from "@codemirror/lang-java";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { StreamLanguage } from "@codemirror/language";
import { csharp } from "@codemirror/legacy-modes/mode/clike";
import type { Language } from "../shared/validation";

const EDITOR_LANGUAGES: Partial<Record<Language, () => Extension>> = {
  java: () => java(),
  python: () => python(),
  javascript: () => javascript(),
  c: () => cpp(),
  cpp: () => cpp(),
  csharp: () => StreamLanguage.define(csharp),
};

/** 言語のハイライト設定。未対応の言語はハイライトなし。 */
export function editorLanguage(language: Language): Extension {
  return EDITOR_LANGUAGES[language]?.() ?? [];
}
