// 模範解答と自分のコードを左右に並べて比べるモーダル。右側は編集でき、変更はそのまま解答に反映される。
import type { Extension } from "@codemirror/state";
import { Markdown } from "../../shared/markdown";
import { CodeEditor, Modal } from "../../shared/ui";
import type { Problem } from "../../shared/validation";

export function SolutionCompare({
  open,
  onClose,
  problem,
  code,
  onChange,
  language,
}: {
  open: boolean;
  onClose: () => void;
  problem: Problem;
  code: string;
  onChange: (code: string) => void;
  language: Extension;
}) {
  return (
    <Modal open={open} onClose={onClose} title="模範解答と比べる" className="compare-modal">
      <div className="compare-grid">
        <section className="compare-pane">
          <h3>模範解答</h3>
          <CodeEditor value={problem.solution.code} language={language} readOnly label="模範解答" />
        </section>
        <section className="compare-pane">
          <h3>
            あなたのコード <span className="small muted">（ここで直した内容は解答に反映されます）</span>
          </h3>
          <CodeEditor value={code} onChange={onChange} language={language} label="あなたのコード" />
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
