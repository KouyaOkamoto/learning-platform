import { useEffect, useMemo, useRef, useState } from "react";
import { editorLanguage, SOURCE_FILE_NAMES } from "../../languages";
import { Markdown } from "../../shared/markdown";
import { CodeEditor, ConfirmButton, Difficulty } from "../../shared/ui";
import type { CatalogItem } from "../problem-sources";
import { clearDraft, loadDraft, saveDraft } from "./draft";
import { SolutionCompare } from "./SolutionCompare";

export function ProblemView({ item }: { item: CatalogItem }) {
  const { repo, problem: p } = item;
  const [code, setCode] = useState(() => loadDraft(repo, p.id) ?? p.starterCode);
  const [hintsShown, setHintsShown] = useState(0);
  const [checked, setChecked] = useState<boolean[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const language = useMemo(() => editorLanguage(p.language), [p.language]);

  // 入力が止まってから保存する。ページを離れる・画面を切り替えるときは、待たずにすぐ保存する。
  const latest = useRef({ code, dirty: false });
  useEffect(() => {
    if (code === latest.current.code) return;
    latest.current = { code, dirty: true };
    const t = setTimeout(flush, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);
  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function flush() {
    if (!latest.current.dirty) return;
    saveDraft(repo, p.id, latest.current.code);
    latest.current.dirty = false;
  }

  const criteria = p.grading.type === "self" ? p.grading.reviewCriteria : [];
  const examples = p.grading.type === "io" ? p.grading.testCases.filter((t) => !t.hidden) : [];

  return (
    <article className="problem-view">
      {/* 左: 問題。右: エディタ（画面に固定し、問題だけをスクロールできる） */}
      <div className="problem-pane">
        <header className="card">
          <h1>{p.title}</h1>
          <div className="row wrap small muted">
            <Difficulty value={p.difficulty} />
            {p.tags.map((t) => (
              <span key={t} className="tag">
                {t}
              </span>
            ))}
            <span>約{p.estimatedMinutes}分</span>
            <span className="mono">
              {repo} @ {item.commit.slice(0, 7)}
            </span>
          </div>
          <p className="small muted">学習目的: {p.source.purpose}</p>
        </header>

        <section className="card">
          <Markdown source={p.statement} />
        </section>

        {examples.length > 0 && (
          <section className="card">
            <h2>入出力例</h2>
            {examples.map((t, i) => (
              <div key={i} className="example">
                <div className="small muted">{t.name ?? `例${i + 1}`}</div>
                <div className="example-io">
                  <div>
                    <div className="small muted">入力</div>
                    <pre>{t.input}</pre>
                  </div>
                  <div>
                    <div className="small muted">出力</div>
                    <pre>{t.expectedOutput}</pre>
                  </div>
                </div>
              </div>
            ))}
          </section>
        )}

        {p.hints.length > 0 && (
          <section className="card">
            <h2>ヒント</h2>
            <ol className="hints">
              {p.hints.slice(0, hintsShown).map((h, i) => (
                <li key={i}>
                  <Markdown source={h} />
                </li>
              ))}
            </ol>
            {hintsShown < p.hints.length ? (
              <button type="button" className="secondary" onClick={() => setHintsShown((n) => n + 1)}>
                ヒント {hintsShown + 1} / {p.hints.length} を見る
              </button>
            ) : (
              <p className="small muted">ヒントはこれですべてです。</p>
            )}
          </section>
        )}

        {criteria.length > 0 && (
          <section className="card">
            <h2>自己判定の観点</h2>
            <p className="small muted">次の観点で自分の解答を見直してください。AI にレビューを頼むときも、この観点を渡してください。</p>
            <ul className="criteria">
              {criteria.map((c, i) => (
                <li key={i}>
                  <label>
                    <input
                      type="checkbox"
                      checked={!!checked[i]}
                      onChange={(e) => setChecked((xs) => Object.assign([...xs], { [i]: e.target.checked }))}
                    />
                    {c}
                  </label>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <section className="editor-pane card" aria-label="解答">
        <div className="editor-status small muted">
          {p.grading.type === "io"
            ? "ブラウザでの実行と自動採点は準備中です。入出力例と模範解答を見て自己判定してください。"
            : "この問題は自己判定です。観点と模範解答を見て見直してください。"}
        </div>
        <div className="row spread wrap">
          <span className="mono small">{SOURCE_FILE_NAMES[p.language]}</span>
          <div className="row">
            <ConfirmButton
              label="初期コードに戻す"
              question="書いたコードは消えます。"
              confirmLabel="戻す"
              className="secondary small"
              onConfirm={() => {
                setCode(p.starterCode);
                clearDraft(repo, p.id);
              }}
            />
            <button type="button" className="small" onClick={() => setCompareOpen(true)}>
              模範解答と比べる
            </button>
          </div>
        </div>
        <CodeEditor value={code} onChange={setCode} language={language} label="解答コード" className="main-editor" />
      </section>

      <SolutionCompare
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        problem={p}
        code={code}
        onChange={setCode}
        language={language}
      />
    </article>
  );
}
