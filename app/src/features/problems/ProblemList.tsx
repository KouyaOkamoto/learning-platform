import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Difficulty } from "../../shared/ui";
import type { Language } from "../../shared/validation";
import { useProblemCatalog, useProblemSources } from "../problem-sources";
import { useProgress } from "../progress";
import { EMPTY_FILTER, applyFilter, collectTags, solveStatus, type ProblemFilter, type SolveStatus } from "./filter";

const STATUS_LABEL: Record<SolveStatus, string> = { new: "未着手", trying: "途中", solved: "解答済み" };
const GRADING_LABEL = { io: "入出力で判定", function: "戻り値で判定", self: "自己判定" } as const;

export function ProblemList({ language }: { language: Language }) {
  const { ready, repos } = useProblemSources();
  const items = useProblemCatalog(language);
  const [filter, setFilter] = useState<ProblemFilter>(EMPTY_FILTER);
  const tags = useMemo(() => collectTags(items), [items]);
  const { statusOf } = useProgress();
  const shown = useMemo(() => applyFilter(items, filter, statusOf), [items, filter, statusOf]);

  if (!ready) return <p className="muted">読み込み中…</p>;
  if (repos.length === 0) {
    return (
      <div className="card empty">
        <p>問題リポジトリがまだ登録されていません。</p>
        <Link to="/settings" className="button">
          問題リポジトリを登録する
        </Link>
      </div>
    );
  }
  if (items.length === 0) {
    const syncing = repos.some((r) => r.syncing);
    return (
      <div className="card empty">
        <p>{syncing ? "問題を取り込んでいます…" : "この言語の問題はまだありません。"}</p>
        {!syncing && (
          <Link to="/settings" className="button secondary">
            問題リポジトリの状態を見る
          </Link>
        )}
      </div>
    );
  }

  const toggleDifficulty = (d: number) =>
    setFilter((f) => ({
      ...f,
      difficulties: f.difficulties.includes(d) ? f.difficulties.filter((x) => x !== d) : [...f.difficulties, d],
    }));

  return (
    <div className="problem-list">
      <div className="filters card">
        <input
          type="search"
          placeholder="タイトル・タグで検索"
          value={filter.query}
          onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
          aria-label="検索"
        />
        <div className="row wrap" role="group" aria-label="状態">
          <span className="muted small">状態</span>
          {(["new", "trying", "solved"] as const).map((st) => (
            <button
              key={st}
              type="button"
              className={`chip ${filter.status === st ? "active" : ""}`}
              aria-pressed={filter.status === st}
              onClick={() => setFilter((f) => ({ ...f, status: f.status === st ? null : st }))}
            >
              {STATUS_LABEL[st]}
            </button>
          ))}
        </div>
        <div className="row wrap" role="group" aria-label="難易度">
          <span className="muted small">難易度</span>
          {[1, 2, 3, 4, 5].map((d) => (
            <button
              key={d}
              type="button"
              className={`chip ${filter.difficulties.includes(d) ? "active" : ""}`}
              aria-pressed={filter.difficulties.includes(d)}
              onClick={() => toggleDifficulty(d)}
            >
              {d}
            </button>
          ))}
        </div>
        {tags.length > 0 && (
          <div className="row wrap" role="group" aria-label="タグ">
            <span className="muted small">タグ</span>
            {tags.map(({ tag, count }) => (
              <button
                key={tag}
                type="button"
                className={`chip ${filter.tag === tag ? "active" : ""}`}
                aria-pressed={filter.tag === tag}
                onClick={() => setFilter((f) => ({ ...f, tag: f.tag === tag ? null : tag }))}
              >
                {tag} <span className="muted">{count}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="muted small">
        {shown.length} / {items.length} 問
      </p>
      <ul className="problems">
        {shown.map(({ repo, problem: p }) => {
          const st = solveStatus(statusOf, repo, p.id);
          return (
            <li key={`${repo}/${p.id}`}>
              <Link to={`/dojo/${language}/${repo}/${p.id}`} className="problem-item">
                <div className="row spread">
                  <span className="row">
                    {st !== "new" && <span className={`status status-${st}`}>{STATUS_LABEL[st]}</span>}
                    <span className="problem-title">{p.title}</span>
                  </span>
                  <Difficulty value={p.difficulty} />
                </div>
                <div className="row wrap small muted">
                  {p.tags.map((t) => (
                    <span key={t} className="tag">
                      {t}
                    </span>
                  ))}
                  <span>約{p.estimatedMinutes}分</span>
                  <span>{GRADING_LABEL[p.grading.type]}</span>
                  {repos.length > 1 && <span className="mono">{repo}</span>}
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
