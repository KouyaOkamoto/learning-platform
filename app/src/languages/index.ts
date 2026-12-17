import type { Language } from "../shared/validation";

export interface LanguageConfig {
  id: Language;
  name: string;
  /** 道場を開いているか。開発ステップ7で他言語を順に開く。 */
  available: boolean;
}

export const LANGUAGES: LanguageConfig[] = [
  { id: "java", name: "Java", available: true },
  { id: "python", name: "Python", available: false },
  { id: "javascript", name: "JavaScript", available: false },
  { id: "c", name: "C", available: false },
  { id: "cpp", name: "C++", available: false },
  { id: "csharp", name: "C#", available: false },
];

export function getLanguage(id: string | undefined): LanguageConfig | undefined {
  return LANGUAGES.find((l) => l.id === id);
}

export { editorLanguage } from "./editor";
export type { CompileDiagnostic, ExecutionRequest, ExecutionResult, ProgramRun, Runtime, RuntimeState, RuntimeStatus } from "./runtime";
export { runtimeFor } from "./runtimes";
