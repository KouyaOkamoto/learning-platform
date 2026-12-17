// ブラウザの Worker の中で、学習の問題に要る分だけ Node.js のまねをする。
// - console.log の表示（util.format / inspect のおおよその形）
// - 標準入力: require("fs").readFileSync(0, "utf8")、readline、process.stdin の data / end
// - Buffer の一部（文字列・base64・hex の変換）、process の一部、events
// 本物の Node.js とは細かいところが違う。問題リポジトリの解答チェックは本物の Node.js で動かす。

export class ExitSignal {
  constructor(readonly code: number) {}
}

// ---- 表示 -------------------------------------------------------------------------

const IDENT = /^[A-Za-z_$][\w$]*$/;

function quote(s: string): string {
  return `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n")}'`;
}

/** Node.js の util.inspect のおおよその形。 */
export function inspect(value: unknown, depth = 2, seen: unknown[] = []): string {
  if (typeof value === "string") return seen.length === 0 ? value : quote(value);
  return show(value, depth, seen);
}

function show(v: unknown, depth: number, seen: unknown[]): string {
  if (v === null) return "null";
  switch (typeof v) {
    case "undefined":
      return "undefined";
    case "string":
      return quote(v);
    case "number":
      return Object.is(v, -0) ? "-0" : String(v);
    case "bigint":
      return `${v}n`;
    case "boolean":
      return String(v);
    case "symbol":
      return v.toString();
    case "function": {
      const src = Function.prototype.toString.call(v);
      if (src.startsWith("class")) return `[class ${v.name || "(anonymous)"}]`;
      return v.name ? `[Function: ${v.name}]` : "[Function (anonymous)]";
    }
  }
  const o = v as object;
  if (seen.includes(o)) return "[Circular *1]";
  if (o instanceof Date) return Number.isNaN(o.getTime()) ? "Invalid Date" : o.toISOString();
  if (o instanceof RegExp) return String(o);
  if (o instanceof Error) return o.stack ?? `${o.name}: ${o.message}`;
  if (o instanceof Promise) return "Promise { <pending> }";
  const next = [...seen, o];
  const inner = (x: unknown) => show(x, depth - 1, next);
  if (Array.isArray(o)) {
    if (depth < 0) return "[Array]";
    const items = o.slice(0, 100).map(inner);
    if (o.length > 100) items.push(`... ${o.length - 100} more items`);
    return wrap("", items, "[", "]");
  }
  if (o instanceof Map) {
    if (depth < 0) return "[Map]";
    return wrap(`Map(${o.size}) `, [...o].map(([k, x]) => `${inner(k)} => ${inner(x)}`), "{", "}");
  }
  if (o instanceof Set) {
    if (depth < 0) return "[Set]";
    return wrap(`Set(${o.size}) `, [...o].map(inner), "{", "}");
  }
  if (ArrayBuffer.isView(o) && !(o instanceof DataView)) {
    const arr = Array.from(o as unknown as ArrayLike<number | bigint>);
    const name = o instanceof NodeBuffer ? "Buffer" : o.constructor.name;
    if (o instanceof NodeBuffer) return `<Buffer ${arr.map((n) => Number(n).toString(16).padStart(2, "0")).join(" ")}>`;
    return wrap(`${name}(${arr.length}) `, arr.map(inner), "[", "]");
  }
  const proto = Object.getPrototypeOf(o);
  const ctor = proto === null ? "[Object: null prototype] " : proto.constructor && proto.constructor !== Object ? `${proto.constructor.name} ` : "";
  if (depth < 0) return ctor ? `[${ctor.trim()}]` : "[Object]";
  const entries = Object.entries(o).map(([k, x]) => `${IDENT.test(k) ? k : quote(k)}: ${inner(x)}`);
  return wrap(ctor, entries, "{", "}");
}

function wrap(prefix: string, items: string[], open: string, close: string): string {
  if (items.length === 0) return `${prefix}${open}${close}`;
  const line = `${prefix}${open} ${items.join(", ")} ${close}`;
  if (line.length <= 72 && !items.some((s) => s.includes("\n"))) return line;
  return `${prefix}${open}\n${items.map((s) => "  " + s.replace(/\n/g, "\n  ")).join(",\n")}\n${close}`;
}

/** util.format（%s %d %i %f %j %o %O %%）。 */
export function format(...args: unknown[]): string {
  const first = args[0];
  // 引数が書式の文字列1つだけなら、Node.js と同じく %% も置き換えない
  if (typeof first !== "string" || !first.includes("%") || args.length === 1) return args.map((a) => inspect(a)).join(" ");
  let i = 1;
  const out = first.replace(/%[sdifjoO%]/g, (m) => {
    if (m === "%%") return "%";
    if (i >= args.length) return m;
    const a = args[i++];
    switch (m) {
      case "%s":
        return typeof a === "string" ? a : typeof a === "object" && a !== null ? inspect(a, 1, [{}]) : String(a);
      case "%d":
        return typeof a === "bigint" ? `${a}n` : String(Number(a));
      case "%i":
        return typeof a === "bigint" ? `${a}n` : String(parseInt(String(a), 10));
      case "%f":
        return String(parseFloat(String(a)));
      case "%j":
        try {
          return JSON.stringify(a);
        } catch {
          return "[Circular]";
        }
      default:
        return inspect(a, 4, [{}]);
    }
  });
  return [out, ...args.slice(i).map((a) => inspect(a))].join(" ");
}

// ---- Buffer -----------------------------------------------------------------------

type Encoding = "utf8" | "utf-8" | "base64" | "hex" | "latin1" | "binary" | "ascii";

// @ts-expect-error Buffer.from は Node.js と同じく文字列と文字コードを受け取る形にする（Uint8Array.from とは形が違う）
export class NodeBuffer extends Uint8Array {
  static from(value: unknown, encoding: Encoding = "utf8"): NodeBuffer {
    if (typeof value === "string") return NodeBuffer.#fromString(value, encoding);
    if (value instanceof ArrayBuffer) return new NodeBuffer(value);
    if (ArrayBuffer.isView(value)) return new NodeBuffer(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    if (Array.isArray(value)) return new NodeBuffer(value.map((n) => Number(n) & 255));
    throw new TypeError("Buffer.from に渡せない値です");
  }
  static #fromString(s: string, encoding: Encoding): NodeBuffer {
    switch (encoding) {
      case "base64": {
        const bin = atob(s.replace(/[^A-Za-z0-9+/=]/g, ""));
        return new NodeBuffer(Array.from(bin, (c) => c.charCodeAt(0)));
      }
      case "hex":
        return new NodeBuffer((s.match(/../g) ?? []).map((h) => parseInt(h, 16)));
      case "latin1":
      case "binary":
      case "ascii":
        return new NodeBuffer(Array.from(s, (c) => c.charCodeAt(0) & 255));
      default:
        return new NodeBuffer(new TextEncoder().encode(s));
    }
  }
  static alloc(size: number, fill = 0): NodeBuffer {
    return new NodeBuffer(size).fill(fill) as NodeBuffer;
  }
  static concat(list: Uint8Array[]): NodeBuffer {
    const out = new NodeBuffer(list.reduce((n, b) => n + b.length, 0));
    let at = 0;
    for (const b of list) {
      out.set(b, at);
      at += b.length;
    }
    return out;
  }
  static isBuffer(v: unknown): boolean {
    return v instanceof NodeBuffer;
  }
  static byteLength(s: string): number {
    return new TextEncoder().encode(s).length;
  }
  override toString(encoding: Encoding = "utf8"): string {
    switch (encoding) {
      case "base64":
        return btoa(Array.from(this, (n) => String.fromCharCode(n)).join(""));
      case "hex":
        return Array.from(this, (n) => n.toString(16).padStart(2, "0")).join("");
      case "latin1":
      case "binary":
      case "ascii":
        return Array.from(this, (n) => String.fromCharCode(n)).join("");
      default:
        return new TextDecoder().decode(this);
    }
  }
}

// ---- events -----------------------------------------------------------------------

type Listener = (...args: unknown[]) => void;

export class EventEmitter {
  #listeners = new Map<string | symbol, Listener[]>();
  on(name: string | symbol, fn: Listener): this {
    this.#listeners.set(name, [...(this.#listeners.get(name) ?? []), fn]);
    return this;
  }
  addListener(name: string | symbol, fn: Listener): this {
    return this.on(name, fn);
  }
  once(name: string | symbol, fn: Listener): this {
    const wrapped: Listener = (...args) => {
      this.off(name, wrapped);
      fn(...args);
    };
    return this.on(name, wrapped);
  }
  off(name: string | symbol, fn: Listener): this {
    this.#listeners.set(
      name,
      (this.#listeners.get(name) ?? []).filter((f) => f !== fn),
    );
    return this;
  }
  removeListener(name: string | symbol, fn: Listener): this {
    return this.off(name, fn);
  }
  removeAllListeners(name?: string | symbol): this {
    if (name === undefined) this.#listeners.clear();
    else this.#listeners.delete(name);
    return this;
  }
  emit(name: string | symbol, ...args: unknown[]): boolean {
    const fns = this.#listeners.get(name) ?? [];
    for (const fn of fns) fn.apply(this, args);
    return fns.length > 0;
  }
  listenerCount(name: string | symbol): number {
    return this.#listeners.get(name)?.length ?? 0;
  }
}

// ---- 環境 ---------------------------------------------------------------------------

export interface NodeEnvOptions {
  stdin: string;
  /** 標準出力に書く */
  write: (s: string) => void;
  /** あとで（今の処理が終わってから）呼ぶ。終わりを待つために数えられる */
  later: (fn: () => void) => void;
  fileName: string;
}

export interface NodeEnv {
  process: Record<string, unknown>;
  console: Record<string, unknown>;
  builtins: Record<string, unknown>;
}

function splitLines(text: string): string[] {
  const lines = text.split("\n").map((l) => l.replace(/\r$/, ""));
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

export function createNodeEnv({ stdin, write, later, fileName }: NodeEnvOptions): NodeEnv {
  const out = { write: (s: unknown) => (write(typeof s === "string" ? s : String(s)), true), isTTY: false, columns: 80 };
  const err = { write: () => true, isTTY: false };

  // process.stdin: 読まれ始めたら、全体を1回の data で渡してから end を出す
  const stdinStream = new (class extends EventEmitter {
    fd = 0;
    isTTY = false;
    #encoding: string | null = null;
    #started = false;
    setEncoding(enc: string) {
      this.#encoding = enc;
      return this;
    }
    resume() {
      this.#start();
      return this;
    }
    pause() {
      return this;
    }
    override on(name: string | symbol, fn: Listener) {
      super.on(name, fn);
      if (name === "data" || name === "readable" || name === "end") this.#start();
      return this;
    }
    read() {
      return null;
    }
    #start() {
      if (this.#started) return;
      this.#started = true;
      later(() => {
        if (stdin.length > 0) this.emit("data", this.#encoding ? stdin : NodeBuffer.from(stdin));
        this.emit("end");
        this.emit("close");
      });
    }
  })();

  const fs = {
    readFileSync(path: unknown, options?: unknown) {
      if (path === 0 || path === "/dev/stdin") {
        const encoding = typeof options === "string" ? options : (options as { encoding?: string } | undefined)?.encoding;
        return encoding ? stdin : NodeBuffer.from(stdin);
      }
      throw Object.assign(new Error(`ENOENT: no such file or directory, open '${String(path)}'（ブラウザではファイルを読めません）`), { code: "ENOENT" });
    },
    writeSync(fd: number, s: unknown) {
      if (fd === 1) out.write(String(s));
      return String(s).length;
    },
    existsSync: () => false,
  };

  const readline = {
    createInterface() {
      const rl = new (class extends EventEmitter {
        closed = false;
        close() {
          if (this.closed) return;
          this.closed = true;
          this.emit("close");
        }
        question(_q: string, cb: (answer: string) => void) {
          const lines = splitLines(stdin);
          later(() => cb(lines.shift() ?? ""));
        }
        [Symbol.asyncIterator]() {
          const lines = splitLines(stdin);
          let i = 0;
          return { next: async () => (i < lines.length ? { value: lines[i++], done: false } : { value: undefined, done: true }) };
        }
      })();
      later(() => {
        for (const line of splitLines(stdin)) {
          if (rl.closed) break;
          rl.emit("line", line);
        }
        rl.close();
      });
      return rl;
    },
  };

  const hrtime = Object.assign(
    (prev?: [number, number]) => {
      const t = performance.now();
      const s = Math.floor(t / 1000);
      const ns = Math.floor((t % 1000) * 1e6);
      return prev ? [s - prev[0], ns - prev[1]] : [s, ns];
    },
    { bigint: () => BigInt(Math.floor(performance.now() * 1e6)) },
  );

  const process: Record<string, unknown> = {
    argv: ["node", `/${fileName}`],
    env: {},
    platform: "linux",
    version: "v22.0.0",
    versions: { node: "22.0.0" },
    exitCode: undefined,
    stdin: stdinStream,
    stdout: out,
    stderr: err,
    exit(code?: number) {
      throw new ExitSignal(code ?? (process.exitCode as number | undefined) ?? 0);
    },
    nextTick(fn: (...a: unknown[]) => void, ...args: unknown[]) {
      queueMicrotask(() => fn(...args));
    },
    hrtime,
    memoryUsage: () => ({ rss: 0, heapTotal: 0, heapUsed: 0, external: 0 }),
    cwd: () => "/",
    on() {
      return process;
    },
  };

  const util = { format, inspect: (v: unknown, opts?: { depth?: number }) => inspect(v, opts?.depth ?? 2, [{}]) };
  const log = (...args: unknown[]) => out.write(format(...args) + "\n");
  const console = {
    log,
    info: log,
    debug: log,
    // 標準エラー出力は Node.js でも採点に使わないので捨てる
    error: () => {},
    warn: () => {},
    trace: () => {},
    dir: (v: unknown) => out.write(inspect(v, 2, [{}]) + "\n"),
    table: log,
    assert: () => {},
    time: () => {},
    timeEnd: () => {},
    count: () => {},
    group: () => {},
    groupEnd: () => {},
  };

  const events = Object.assign(EventEmitter, { EventEmitter, default: EventEmitter });
  const builtins: Record<string, unknown> = {
    fs,
    readline,
    events,
    util,
    process,
    buffer: { Buffer: NodeBuffer },
    os: { EOL: "\n", platform: () => "linux" },
  };
  for (const k of Object.keys(builtins)) builtins[`node:${k}`] = builtins[k];
  return { process, console, builtins };
}
