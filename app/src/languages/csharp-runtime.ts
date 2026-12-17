// C# の実行環境（ブラウザの .NET の上で C# コンパイラ Roslyn を動かす Web Worker。public/runtime/csharp/）。
// .NET と Roslyn（_framework/）は app/runtimes/csharp/ を npm run build:csharp でビルドして置く。
// コンパイラは一度読み込んだら使い回すので、実行のたびには作り直さない。
import type { Runtime } from "./runtime";
import { WorkerRuntime } from "./worker-runtime";

let instance: WorkerRuntime | null = null;

export function csharpRuntime(): Runtime {
  instance ??= new WorkerRuntime("runtime/csharp/index.html", "runtime/csharp/worker.js", "C#");
  return instance;
}
