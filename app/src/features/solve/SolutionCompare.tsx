// 模範解答と自分のコードを左右に並べて比べるモーダル。右側は編集でき、変更はそのまま解答に反映される
// （記録して凍結している解答は、読むだけ）。
// ファイルが複数あるときは、タブで比べるファイルを切り替える（左右は同じファイルを出す）。
import { useEffect, useMemo, useState } from "react";
import type { Extension } from "@codemirror/state";
import { Markdown } from "../../shared/markdown";
import { CodeEditor, FileTabs, Modal } from "../../shared/ui";
import type { Problem } from "../../shared/validation";
import { editableFiles, solutionFiles, type FileMap } from "./workspace";

export function SolutionCompare({
  open,
  onClose,
  problem,
  files,
  onChange,
  initialFile,
  language,
}: {
  open: boolean;
  onClose: () => void;
  problem: Problem;
  files: FileMap;
  /** 省略すると、自分のコードも読むだけにする */
  onChange?: (name: string, code: string) => void;
  initialFile?: string;
  language: Extension;
}) {
  const names = useMemo(() => editableFiles(problem).map((f) => f.name), [problem]);
  const solution = useMemo(() => solutionFiles(problem), [problem]);
  const first = names[0] ?? "";
  const [active, setActive] = useState(initialFile ?? first);
  // 開くたびに、エディタで開いていたファイルから始める
  useEffect(() => {
    if (open) setActive(initialFile ?? first);
  }, [open, initialFile, first]);

  return (
    <Modal open={open} onClose={onClose} title="模範解答と比べる" className="compare-modal">
      {names.length > 1 && <FileTabs files={names.map((name) => ({ name }))} active={active} onSelect={setActive} label="比べるファイル" idPrefix="compare" />}
      <div className="compare-grid" role={names.length > 1 ? "tabpanel" : undefined} id={`compare-panel-${active}`}>
        <section className="compare-pane">
          <h3>
            模範解答 <span className="mono small muted">{active}</span>
          </h3>
          <CodeEditor key={`solution-${active}`} value={solution[active] ?? ""} language={language} readOnly label={`模範解答 ${active}`} />
        </section>
        <section className="compare-pane">
          <h3>
            あなたのコード <span className="mono small muted">{active}</span>{" "}
            <span className="small muted">{onChange ? "（ここで直した内容は解答に反映されます）" : "（記録した解答）"}</span>
          </h3>
          <CodeEditor
            key={`mine-${active}`}
            value={files[active] ?? ""}
            onChange={onChange && ((code) => onChange(active, code))}
            readOnly={!onChange}
            language={language}
            label={`あなたのコード ${active}`}
          />
        </section>
      </div>
      {problem.solution.explanation && (
        <section className="compare-explanation">
          <h3>解説</h3>
          <Markdown source={problem.solution.explanation} />
        </section>
      )}
    </Modal>
  );
}
