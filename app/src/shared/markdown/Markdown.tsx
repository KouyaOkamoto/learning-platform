import { useMemo } from "react";
import { renderMarkdown } from "./render";

export function Markdown({ source, className }: { source: string; className?: string }) {
  const html = useMemo(() => renderMarkdown(source), [source]);
  // renderMarkdown がサニタイズ済みの HTML を返す。
  return <div className={["markdown", className].filter(Boolean).join(" ")} dangerouslySetInnerHTML={{ __html: html }} />;
}
