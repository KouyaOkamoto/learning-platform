// 言語ごとのエディタ設定（シンタックスハイライトなど）。言語を足すときはここに追加する。
import type { Extension } from "@codemirror/state";
import { java } from "@codemirror/lang-java";
import { python } from "@codemirror/lang-python";
import type { Language } from "../shared/validation";

const EDITOR_LANGUAGES: Partial<Record<Language, () => Extension>> = {
  java: () => java(),
  python: () => python(),
};

/** 言語のハイライト設定。未対応の言語はハイライトなし。 */
export function editorLanguage(language: Language): Extension {
  return EDITOR_LANGUAGES[language]?.() ?? [];
}
