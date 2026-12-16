// CodeMirror によるコードエディタ。readOnly にすると表示専用になる。
import { useEffect, useRef } from "react";
import { basicSetup } from "codemirror";
import { indentWithTab } from "@codemirror/commands";
import { defaultHighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { oneDarkHighlightStyle } from "@codemirror/theme-one-dark";

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "14px", backgroundColor: "var(--editor-bg)", color: "var(--text)" },
  ".cm-scroller": { overflow: "auto", fontFamily: "var(--mono)", lineHeight: "1.55" },
  ".cm-gutters": { backgroundColor: "var(--editor-gutter)", color: "var(--muted)", borderRight: "1px solid var(--border)" },
  ".cm-activeLine": { backgroundColor: "var(--editor-active)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--editor-active)" },
  "&.cm-focused": { outline: "none" },
  ".cm-cursor": { borderLeftColor: "var(--text)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "var(--editor-selection) !important" },
});

function highlight(dark: boolean): Extension {
  return syntaxHighlighting(dark ? oneDarkHighlightStyle : defaultHighlightStyle, { fallback: true });
}

const darkQuery = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;

export interface CodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language?: Extension;
  readOnly?: boolean;
  label: string;
  className?: string;
}

export function CodeEditor({ value, onChange, language = [], readOnly = false, label, className }: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const highlightSlot = new Compartment();
    const state = EditorState.create({
      doc: value,
      extensions: [
        basicSetup,
        keymap.of([indentWithTab]),
        indentUnit.of("    "),
        EditorState.tabSize.of(4),
        theme,
        highlightSlot.of(highlight(!!darkQuery?.matches)),
        language,
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
        EditorView.contentAttributes.of({ "aria-label": label }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) onChangeRef.current?.(u.state.doc.toString());
        }),
      ],
    });
    // CodeMirror は通常 <style> を差し込むが、本番の CSP（style-src 'self'）では止められる。
    // シャドウルートの中に置くと構築可能スタイルシート（adoptedStyleSheets）を使うので、CSP を緩めずに済む。
    // 色などは CSS 変数で渡す（CSS 変数はシャドウルートの中にも継承される）。
    const shadow = host.current!.shadowRoot ?? host.current!.attachShadow({ mode: "open" });
    const v = new EditorView({ state, parent: shadow, root: shadow });
    view.current = v;
    const onScheme = (e: MediaQueryListEvent) => v.dispatch({ effects: highlightSlot.reconfigure(highlight(e.matches)) });
    darkQuery?.addEventListener("change", onScheme);
    return () => {
      darkQuery?.removeEventListener("change", onScheme);
      v.destroy();
      view.current = null;
    };
    // 言語・読み取り専用の切り替えは作り直しで対応する（頻繁には変わらない）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, readOnly, label]);

  // 外から値が変わったとき（初期コードに戻すなど）だけ、エディタの中身を置き換える。
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) {
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
    }
  }, [value]);

  return <div ref={host} className={["code-editor", className].filter(Boolean).join(" ")} />;
}
