// エディタを全画面のモーダルで開く。エディタ・標準入力・標準出力を縦に 6 : 2 : 2 で並べ、
// 標準入力と標準出力は開閉できる。モーダル自体はスクロールせず、それぞれの欄の中だけがスクロールする。
import { useId, useState, type ReactNode } from "react";
import type { Extension } from "@codemirror/state";
import type { Problem } from "../../shared/validation";
import { CodeEditor, FileTabs, Modal } from "../../shared/ui";
import { customInputLabel, graderStatusText, GraderNotices, GraderOutput, type Grader } from "./GradePanel";
import type { FileMap } from "./workspace";

/**
 * ファイルごとのエディタ。見えていないものは隠す（タブを切り替えても元に戻す履歴が残る）。
 * idPrefix は同じ画面に2組あっても id がぶつからないように、FileTabs と同じものを渡す。
 */
export function EditorPanels({
  problem,
  files,
  active,
  frozen,
  language,
  onChange,
  idPrefix,
}: {
  problem: Problem;
  files: FileMap;
  active: string;
  frozen: boolean;
  language: Extension;
  onChange: (name: string, code: string) => void;
  idPrefix: string;
}) {
  return (
    <>
      {problem.files.map((f) => (
        <div
          key={f.name}
          role="tabpanel"
          id={`${idPrefix}-panel-${f.name}`}
          aria-labelledby={`${idPrefix}-tab-${f.name}`}
          className="editor-panel"
          hidden={f.name !== active}
        >
          {f.readOnly ? (
            <CodeEditor value={f.code} language={language} readOnly label={`${f.name}（読み取り専用）`} className="main-editor" />
          ) : frozen ? (
            <CodeEditor value={files[f.name] ?? ""} language={language} readOnly label={`${f.name}（記録済み・凍結中）`} className="main-editor" />
          ) : (
            <CodeEditor
              value={files[f.name] ?? ""}
              onChange={(code) => onChange(f.name, code)}
              language={language}
              label={f.name}
              className="main-editor"
            />
          )}
        </div>
      ))}
    </>
  );
}

export function EditorFullscreen({
  open,
  onClose,
  problem,
  files,
  modified,
  active,
  onSelect,
  frozen,
  language,
  onChange,
  grader,
  note,
}: {
  open: boolean;
  onClose: () => void;
  problem: Problem;
  files: FileMap;
  modified: Set<string>;
  active: string;
  onSelect: (name: string) => void;
  frozen: boolean;
  language: Extension;
  onChange: (name: string, code: string) => void;
  /** 採点の状態。自動採点でない問題や、記録済みで凍結しているときは null（エディタだけを出す） */
  grader: Grader | null;
  /** エディタの上に出す説明（凍結中であることなど） */
  note?: string;
}) {
  const [inputOpen, setInputOpen] = useState(true);
  const [outputOpen, setOutputOpen] = useState(true);
  const g = grader;
  const runnable = !!g && !g.unavailable && !!g.runtime;

  function run(kind: "grade" | "custom") {
    if (!g) return;
    setOutputOpen(true); // 結果が見えるように開く
    void (kind === "grade" ? g.run() : g.runCustom());
  }

  return (
    <Modal open={open} onClose={onClose} title={`${problem.title}（全画面）`} className="editor-fullscreen" closeButton={false}>
      <div className="fs-toolbar">
        <FileTabs
          files={problem.files.map((f) => ({ name: f.name, readOnly: f.readOnly, modified: modified.has(f.name) }))}
          active={active}
          onSelect={onSelect}
          label="ファイル"
          idPrefix="fullscreen"
        />
        <div className="row fs-actions">
          {g && runnable && (
            <>
              <span className="small muted fs-status" aria-live="polite">
                {graderStatusText(g)}
              </span>
              <button type="button" className="secondary small" onClick={() => run("custom")} disabled={!!g.running || !g.canRun}>
                {g.running === "custom" ? "実行中…" : "実行"}
              </button>
              <button type="button" className="small" onClick={() => run("grade")} disabled={!!g.running || !g.canRun}>
                {g.running === "grade" ? "採点中…" : "採点する"}
              </button>
            </>
          )}
          <button type="button" className="secondary small" onClick={onClose}>
            全画面を閉じる
          </button>
        </div>
      </div>
      {note && <p className="small muted fs-note">{note}</p>}
      {g && !runnable && <p className="small muted fs-note">{g.unavailable ?? "この言語のブラウザでの実行はまだ準備中です。"}</p>}

      <div className="fs-layout">
        <div className="fs-editor">
          <EditorPanels
            problem={problem}
            files={files}
            active={active}
            frozen={frozen}
            language={language}
            onChange={onChange}
            idPrefix="fullscreen"
          />
        </div>
        {g && runnable && (
          <>
            <Accordion
              title={g.isIo ? "標準入力（自分で入力）" : "呼び出しの式（自分で入力）"}
              open={inputOpen}
              onToggle={() => setInputOpen((v) => !v)}
              actions={
                <button type="button" className="secondary small" onClick={g.resetCustomInput} disabled={!!g.running}>
                  例に戻す
                </button>
              }
            >
              <textarea
                className="mono fs-input"
                value={g.customInput}
                onChange={(e) => g.setCustomInput(e.target.value)}
                spellCheck={false}
                maxLength={100000}
                aria-label={customInputLabel(g)}
              />
            </Accordion>
            <Accordion title={g.isIo ? "標準出力" : "戻り値・標準出力"} open={outputOpen} onToggle={() => setOutputOpen((v) => !v)}>
              <GraderNotices g={g} />
              <GraderOutput g={g} />
              {!g.running && !g.result && !g.custom && !g.failure && (
                <p className="small muted">「実行」で自分の入力を試した結果と、「採点する」の結果がここに出ます。</p>
              )}
            </Accordion>
          </>
        )}
      </div>
    </Modal>
  );
}

/** 見出しのボタンで開閉する欄。閉じているときは見出しだけになり、その分エディタが広がる。 */
function Accordion({
  title,
  open,
  onToggle,
  actions,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const bodyId = useId();
  return (
    <section className={`fs-section${open ? " open" : ""}`} aria-label={title}>
      <div className="fs-section-header">
        <button type="button" className="fs-section-toggle" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
          <span aria-hidden="true" className="fs-chevron">
            {open ? "▾" : "▸"}
          </span>
          {title}
        </button>
        {open && actions}
      </div>
      <div id={bodyId} className="fs-section-body" hidden={!open}>
        {children}
      </div>
    </section>
  );
}
