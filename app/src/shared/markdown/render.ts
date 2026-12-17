// 問題文の Markdown を安全な HTML にする。他人や AI が書いた文章を表示するので、
// 生 HTML は無効にし、描画結果をさらにサニタイズする。リンクは http(s) と mailto だけを許し、別タブで開く。
import MarkdownIt from "markdown-it";
import DOMPurify from "dompurify";
import cjkFriendly from "markdown-it-cjk-friendly";

// 日本語の文中で **太字** が効くようにする（標準の規則では、閉じる ** の直前が「）」などの記号で
// 直後が文字だと強調にならない。例: **幅優先探索（BFS）**を）。
const md = new MarkdownIt({ html: false, linkify: true, typographer: false }).use(cjkFriendly);

const SAFE_URL = /^(?:https?:|mailto:|#)/i;

let hooked = false;
function installHooks() {
  if (hooked) return;
  hooked = true;
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A") {
      const href = node.getAttribute("href") ?? "";
      if (!SAFE_URL.test(href)) {
        node.removeAttribute("href");
      } else if (!href.startsWith("#")) {
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer");
      }
    }
    if (node.tagName === "IMG") {
      const src = node.getAttribute("src") ?? "";
      if (!/^https:/i.test(src)) node.removeAttribute("src");
      node.setAttribute("referrerpolicy", "no-referrer");
      node.setAttribute("loading", "lazy");
    }
  });
}

export function renderMarkdown(source: string): string {
  installHooks();
  const html = md.render(source);
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      "p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "em", "del", "s", "code", "pre",
      "blockquote", "ul", "ol", "li", "a", "img", "table", "thead", "tbody", "tr", "th", "td",
    ],
    ALLOWED_ATTR: ["href", "src", "alt", "title", "start", "align", "target", "rel", "referrerpolicy", "loading"],
    ALLOW_DATA_ATTR: false,
  });
}
