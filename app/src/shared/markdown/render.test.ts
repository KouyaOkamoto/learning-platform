import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./render";

describe("renderMarkdown", () => {
  it("renders ordinary markdown", () => {
    const html = renderMarkdown("# 見出し\n\n- **太字** と `code`\n\n```java\nint x;\n```");
    expect(html).toContain("<h1>見出し</h1>");
    expect(html).toContain("<strong>太字</strong>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain("<pre><code");
  });

  // 描画結果を DOM として調べ、実行されうる要素・属性・URL が残っていないことを確かめる。
  function dangerous(html: string): string[] {
    const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
    const found: string[] = [];
    for (const el of doc.body.querySelectorAll("*")) {
      if (["SCRIPT", "IFRAME", "OBJECT", "EMBED", "STYLE", "FORM", "INPUT"].includes(el.tagName)) found.push(el.tagName);
      for (const attr of el.attributes) {
        if (attr.name.startsWith("on") || attr.name === "style") found.push(`${el.tagName}[${attr.name}]`);
        if (["href", "src"].includes(attr.name) && /^\s*(javascript|data|vbscript):/i.test(attr.value)) {
          found.push(`${el.tagName}[${attr.name}=${attr.value}]`);
        }
      }
    }
    return found;
  }

  it.each([
    "<script>alert(1)</script>",
    '<img src=x onerror="alert(1)">',
    '<a href="javascript:alert(1)">x</a>',
    "[x](javascript:alert(1))",
    "[x](JaVaScRiPt:alert(1))",
    "[x](data:text/html;base64,PHNjcmlwdD4=)",
    "![x](javascript:alert(1))",
    '<iframe src="https://evil.example"></iframe>',
    '<p style="position:fixed">x</p>',
    "<details open ontoggle=alert(1)>",
  ])("neutralizes %s", (input) => {
    expect(dangerous(renderMarkdown(input))).toEqual([]);
  });

  it("emphasizes Japanese text that ends with a bracket", () => {
    expect(renderMarkdown("**幅優先探索（BFS）**を使う")).toContain("<strong>幅優先探索（BFS）</strong>を使う");
    expect(renderMarkdown("方法（**2つのポインタ**）で")).toContain("<strong>2つのポインタ</strong>");
  });

  it("keeps raw HTML visible as text instead of rendering it", () => {
    expect(renderMarkdown("<b>x</b>")).toContain("&lt;b&gt;");
  });

  it("opens external links in a new tab without referrer", () => {
    const html = renderMarkdown("[docs](https://example.com)");
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("drops non-https image sources", () => {
    expect(renderMarkdown("![a](http://example.com/a.png)")).not.toContain("http://example.com");
  });
});
