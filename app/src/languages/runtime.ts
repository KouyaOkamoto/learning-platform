// ブラウザ内でプログラムを実行する仕組みの共通の形。言語ごとの実装は languages/ の下に置く。

/** コンパイラの診断（エラー・警告）。行・列は 1 始まり。 */
export interface CompileDiagnostic {
  kind: "ERROR" | "WARNING" | "MANDATORY_WARNING" | "NOTE" | "OTHER";
  file: string;
  line: number;
  col: number;
  message: string;
}

/** 1回の実行（標準入力1つ分）の結果。 */
export interface ProgramRun {
  status: "ok" | "timeout" | "exception" | "error";
  /** 例外・時間切れなどの説明（status が ok なら空） */
  error: string;
  stdout: string;
  /** 出力が上限を超えて切り捨てられた */
  truncated: boolean;
  runMs: number;
}

export type ExecutionResult =
  | { phase: "compile"; ok: false; diagnostics: CompileDiagnostic[]; error?: string }
  | { phase: "run"; ok: true; diagnostics: CompileDiagnostic[]; runs: ProgramRun[]; warning?: string; compileMs?: number; totalMs?: number }
  | { phase: "internal"; ok: false; error: string };

export interface ExecutionRequest {
  files: Array<{ name: string; code: string }>;
  /** 実行の入口（Java ならクラス名） */
  entry: string;
  /** 標準入力。1つにつき1回実行する */
  inputs: string[];
  /** 1回の実行の制限時間 */
  limitMs: number;
}

export type RuntimeState = "idle" | "loading" | "ready" | "error";

export interface RuntimeStatus {
  state: RuntimeState;
  message: string;
}

export interface Runtime {
  status(): RuntimeStatus;
  subscribe(fn: (s: RuntimeStatus) => void): () => void;
  /** 読み込みを始める（何度呼んでもよい） */
  start(): void;
  execute(req: ExecutionRequest): Promise<ExecutionResult>;
}
