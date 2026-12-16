import { useEffect, useRef, useState } from "react";
import { Markdown } from "../../shared/markdown";
import { Difficulty } from "../../shared/ui";
import type { CatalogItem } from "../problem-sources";
import { CodeEditor } from "./CodeEditor";
import { clearDraft, loadDraft, saveDraft } from "./draft";

export function ProblemView({ item }: { item: CatalogItem }) {
  const { repo, problem: p } = item;
  const [code, setCode] = useState(() => loadDraft(repo, p.id) ?? p.starterCode);
  const [hintsShown, setHintsShown] = useState(0);
  const [checked, setChecked] = useState<boolean[]>([]);
  const [showSolution, setShowSolution] = useState(false);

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

      <section className="card">
        <div className="row spread">
          <h2>解答</h2>
          <button
            type="button"
            className="secondary small"
            onClick={() => {
              if (confirm("初期コードに戻しますか？書いたコードは消えます。")) {
                setCode(p.starterCode);
                clearDraft(repo, p.id);
              }
            }}
          >
            初期コードに戻す
          </button>
        </div>
        <CodeEditor value={code} onChange={setCode} label="解答コード" />
        {p.grading.type === "io" && (
          <p className="small muted">ブラウザでの実行と自動採点は準備中です。今は入出力例と模範解答を見て自己判定してください。</p>
        )}
      </section>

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

      <section className="card">
        <h2>自己判定</h2>
        {criteria.length > 0 && (
          <>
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
          </>
        )}
        {showSolution ? (
          <div className="solution">
            <h3>模範解答</h3>
            <pre className="code">{p.solution.code}</pre>
            {p.solution.explanation && <Markdown source={p.solution.explanation} />}
          </div>
        ) : (
          <button type="button" className="secondary" onClick={() => setShowSolution(true)}>
            模範解答を見る
          </button>
        )}
      </section>
    </article>
  );
}
