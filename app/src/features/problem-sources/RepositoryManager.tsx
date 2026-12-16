import { useState } from "react";
import { useProblemSources, type RepoState } from "./ProblemSourcesProvider";

export function RepositoryManager() {
  const { ready, persistent, repos, addRepo, syncAll } = useProblemSources();
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = addRepo(input);
    if (r.ok) {
      setInput("");
      setError(null);
    } else {
      setError(r.error);
    }
  }

  return (
    <section className="card">
      <div className="row spread">
        <h2>問題リポジトリ</h2>
        {repos.length > 0 && (
          <button type="button" className="secondary" onClick={() => void syncAll()} disabled={repos.some((r) => r.syncing)}>
            すべて更新
          </button>
        )}
      </div>
      <p className="muted">
        問題リポジトリのテンプレートから作った GitHub リポジトリを登録すると、<code>dojo-manifest.json</code> にある問題を検証して取り込みます。複数登録できます。
      </p>
      {!persistent && <p className="notice warn">このブラウザでは問題を保存できないため、ページを開くたびに取り込み直します。</p>}
      <form className="row" onSubmit={submit}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="owner/repo または https://github.com/owner/repo"
          aria-label="問題リポジトリ"
          spellCheck={false}
        />
        <button type="submit" disabled={!ready || !input.trim()}>
          登録
        </button>
      </form>
      {error && <p className="notice error">{error}</p>}
      {repos.length === 0 ? (
        <p className="muted">まだ登録されていません。</p>
      ) : (
        <ul className="repo-list">
          {repos.map((r) => (
            <RepoRow key={r.repo} state={r} />
          ))}
        </ul>
      )}
    </section>
  );
}

function RepoRow({ state }: { state: RepoState }) {
  const { syncRepo, removeRepo } = useProblemSources();
  const { repo, cache, syncing, error } = state;
  const [showInvalid, setShowInvalid] = useState(false);

  return (
    <li className="repo">
      <div className="row spread">
        <div>
          <a href={`https://github.com/${repo}`} target="_blank" rel="noopener noreferrer" className="repo-name">
            {repo}
          </a>
          <div className="muted small">
            {syncing
              ? "更新を確認中…"
              : cache
                ? `${cache.problems.length} 問を取り込み済み · コミット ${cache.commit.slice(0, 7)} · ${formatTime(cache.syncedAt)} に取り込み`
                : error
                  ? "取り込めていません"
                  : "未取り込み"}
          </div>
        </div>
        <div className="row">
          <button type="button" className="secondary" onClick={() => void syncRepo(repo)} disabled={syncing}>
            更新
          </button>
          <button
            type="button"
            className="danger"
            onClick={() => {
              if (confirm(`${repo} の登録を解除しますか？（GitHub 上のリポジトリは消えません）`)) removeRepo(repo);
            }}
          >
            解除
          </button>
        </div>
      </div>
      {error && (
        <div className="notice error">
          {error.message}
          {error.details.length > 0 && (
            <ul className="small mono">
              {error.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
          {cache && <div className="small">前回取り込んだ問題をそのまま使っています。</div>}
        </div>
      )}
      {cache?.warnings.map((w) => (
        <p key={w} className="notice warn small">
          {w}
        </p>
      ))}
      {cache && cache.invalid.length > 0 && (
        <div className="notice warn">
          <button type="button" className="link" onClick={() => setShowInvalid((v) => !v)}>
            検証を通らなかった問題が {cache.invalid.length} 問あります（取り込んでいません）{showInvalid ? " ▲" : " ▼"}
          </button>
          {showInvalid && (
            <ul className="invalid-list">
              {cache.invalid.map((p) => (
                <li key={p.path}>
                  <span className="mono">{p.path}</span>
                  <ul className="small mono">
                    {p.errors.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
