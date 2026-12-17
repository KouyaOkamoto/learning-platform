// clang が作った WebAssembly のプログラム（wasm32-wasip1）を動かすための、最小限の WASI（preview1）。
// 標準入力は渡された文字列を読み、標準出力・標準エラーは上限付きで集める。ファイル・ネットワークは使えない
// （ファイルを開こうとするとエラーを返す）。プログラムは同期で走り、時間切れは画面の側が Worker を止めて扱う。

const ERRNO = { SUCCESS: 0, BADF: 8, INVAL: 28, NOSYS: 52, SPIPE: 70 } as const;

/** プログラムが exit() などで終わった */
export class WasiExit {
  constructor(readonly code: number) {}
}

export interface WasiRun {
  /** 終了コード（main から戻ったときは 0 か main の戻り値） */
  exitCode: number;
  stdout: string;
  stderr: string;
  /** 標準出力が上限を超えて切り捨てられた */
  truncated: boolean;
}

class Sink {
  #chunks: Uint8Array[] = [];
  #size = 0;
  truncated = false;
  constructor(private readonly limit: number) {}
  write(bytes: Uint8Array) {
    const room = this.limit - this.#size;
    if (bytes.length > room) this.truncated = true;
    if (room <= 0) return;
    const part = bytes.slice(0, room);
    this.#chunks.push(part);
    this.#size += part.length;
  }
  text(): string {
    const all = new Uint8Array(this.#size);
    let at = 0;
    for (const c of this.#chunks) {
      all.set(c, at);
      at += c.length;
    }
    return new TextDecoder().decode(all);
  }
}

/**
 * WASI のプログラムを1回動かす。トラップ（範囲外アクセスなど）は WebAssembly.RuntimeError のまま投げる。
 * 投げられたときの出力は onPartial で受け取れる。
 */
export function runWasi(
  module: WebAssembly.Module,
  options: { stdin: string; stdoutLimit: number; stderrLimit?: number; onPartial?: (r: WasiRun) => void },
): WasiRun {
  const stdin = new TextEncoder().encode(options.stdin);
  let stdinAt = 0;
  const out = new Sink(options.stdoutLimit);
  const err = new Sink(options.stderrLimit ?? 8 * 1024);
  let memory: WebAssembly.Memory | null = null;
  const view = () => new DataView(memory!.buffer);
  const bytes = () => new Uint8Array(memory!.buffer);
  const args = [new TextEncoder().encode("main\0")];

  /** iovec の並び（ptr, len の組）を読む */
  const iovecs = (ptr: number, count: number) => {
    const v = view();
    const list: Array<[number, number]> = [];
    for (let i = 0; i < count; i++) list.push([v.getUint32(ptr + i * 8, true), v.getUint32(ptr + i * 8 + 4, true)]);
    return list;
  };

  const impl: Record<string, (...a: number[]) => number> = {
    args_sizes_get(argcPtr, bufSizePtr) {
      view().setUint32(argcPtr, args.length, true);
      view().setUint32(bufSizePtr, args.reduce((n, a) => n + a.length, 0), true);
      return ERRNO.SUCCESS;
    },
    args_get(argvPtr, bufPtr) {
      let at = bufPtr;
      args.forEach((a, i) => {
        view().setUint32(argvPtr + i * 4, at, true);
        bytes().set(a, at);
        at += a.length;
      });
      return ERRNO.SUCCESS;
    },
    environ_sizes_get(countPtr, sizePtr) {
      view().setUint32(countPtr, 0, true);
      view().setUint32(sizePtr, 0, true);
      return ERRNO.SUCCESS;
    },
    environ_get() {
      return ERRNO.SUCCESS;
    },
    fd_read(fd, iovsPtr, iovsLen, nreadPtr) {
      if (fd !== 0) return ERRNO.BADF;
      let n = 0;
      for (const [ptr, len] of iovecs(iovsPtr, iovsLen)) {
        const part = stdin.subarray(stdinAt, stdinAt + len);
        bytes().set(part, ptr);
        stdinAt += part.length;
        n += part.length;
        if (part.length < len) break;
      }
      view().setUint32(nreadPtr, n, true);
      return ERRNO.SUCCESS;
    },
    fd_write(fd, iovsPtr, iovsLen, nwrittenPtr) {
      const sink = fd === 1 ? out : fd === 2 ? err : null;
      if (!sink) return ERRNO.BADF;
      let n = 0;
      for (const [ptr, len] of iovecs(iovsPtr, iovsLen)) {
        sink.write(bytes().slice(ptr, ptr + len));
        n += len;
      }
      view().setUint32(nwrittenPtr, n, true);
      return ERRNO.SUCCESS;
    },
    fd_fdstat_get(fd, statPtr) {
      if (fd > 2) return ERRNO.BADF;
      // 端末ではない（パイプと同じ）と答えるので、標準出力はまとめて書き出される（printf の行ごとに呼ばれない）
      const v = view();
      v.setUint8(statPtr, 0); // filetype: unknown
      v.setUint16(statPtr + 2, 0, true);
      v.setBigUint64(statPtr + 8, 0xffffffffn, true);
      v.setBigUint64(statPtr + 16, 0xffffffffn, true);
      return ERRNO.SUCCESS;
    },
    fd_fdstat_set_flags(fd) {
      return fd > 2 ? ERRNO.BADF : ERRNO.SUCCESS;
    },
    fd_seek(fd) {
      return fd > 2 ? ERRNO.BADF : ERRNO.SPIPE;
    },
    fd_close(fd) {
      return fd > 2 ? ERRNO.BADF : ERRNO.SUCCESS;
    },
    fd_prestat_get() {
      return ERRNO.BADF; // 開けるフォルダはない
    },
    proc_exit(code) {
      throw new WasiExit(code);
    },
    clock_res_get(_id, resPtr) {
      view().setBigUint64(resPtr, 1000n, true);
      return ERRNO.SUCCESS;
    },
    clock_time_get(id, _precision, timePtr) {
      const ms = id === 0 ? Date.now() : performance.now();
      view().setBigUint64(timePtr, BigInt(Math.round(ms * 1e6)), true);
      return ERRNO.SUCCESS;
    },
    random_get(bufPtr, len) {
      for (let at = 0; at < len; at += 65536) crypto.getRandomValues(bytes().subarray(bufPtr + at, bufPtr + Math.min(len, at + 65536)));
      return ERRNO.SUCCESS;
    },
    sched_yield() {
      return ERRNO.SUCCESS;
    },
  };

  // プログラムが求める関数だけを用意する。ここにないものは「使えない（NOSYS）」と答える
  const wasi: Record<string, (...a: unknown[]) => number> = {};
  for (const imp of WebAssembly.Module.imports(module)) {
    if (imp.module !== "wasi_snapshot_preview1" || imp.kind !== "function") continue;
    const fn = impl[imp.name];
    // 64 ビットの引数（BigInt）は Number にそろえる（使う箇所では値の大きさを問わない）
    wasi[imp.name] = fn ? (...a: unknown[]) => fn(...a.map((x) => Number(x))) : () => ERRNO.NOSYS;
  }

  const instance = new WebAssembly.Instance(module, { wasi_snapshot_preview1: wasi });
  memory = instance.exports.memory as WebAssembly.Memory;
  const result = (exitCode: number): WasiRun => ({ exitCode, stdout: out.text(), stderr: err.text(), truncated: out.truncated });
  try {
    (instance.exports._start as () => void)();
    return result(0);
  } catch (e) {
    if (e instanceof WasiExit) return result(e.code);
    options.onPartial?.(result(-1));
    throw e;
  }
}
