import { defineConfig } from "vitest/config";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";

// 本番ビルドにだけ CSP を入れる（開発サーバーは HMR のためにインラインスクリプトを使うので外す）。
// 通信先は自サイトと GitHub API に限る。
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self' https://api.github.com",
  "worker-src 'self'",
  // Java の実行環境（public/runtime/java/）を iframe で開く。CheerpJ への許可はその iframe のページの CSP にだけ付ける
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");

function contentSecurityPolicy(): Plugin {
  return {
    name: "content-security-policy",
    apply: "build",
    transformIndexHtml(html) {
      // デモ用ビルドはアーティファクトとして公開し、そちらの CSP の下で動かすので、独自の CSP は入れない。
      let out = html;
      if (process.env.VITE_DEMO !== "1") {
        out = out.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`);
      } else {
        out = out.replace(
          "</title>",
          `</title>\n    <meta name="claude:search" content="プログラミング学習サイト useClaude 道場のデモ。Java 道場の問題一覧、難易度とタグでの絞り込み、問題文・ヒント・解答欄・模範解答のある問題画面、問題リポジトリの設定画面を見られる。GitHub には接続せず、記入例の問題を表示する。" />`,
        );
      }
      return out;
    },
  };
}

export default defineConfig({
  base: "./", // どの URL の下に置いても動くように相対パスで出力する
  plugins: [react(), contentSecurityPolicy()],
  build: { target: "es2022" },
  // JavaScript の実行環境の Worker はモジュールの Worker として開く（languages/worker-runtime.ts）
  worker: { format: "es" },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
