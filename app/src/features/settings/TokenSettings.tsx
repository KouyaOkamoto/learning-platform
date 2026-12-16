import { useState } from "react";
import { updateSettings, useSettings } from "./store";

export function TokenSettings() {
  const { token } = useSettings();
  const [draft, setDraft] = useState("");

  function save(e: React.FormEvent) {
    e.preventDefault();
    const value = draft.trim();
    if (!value) return;
    updateSettings({ token: value });
    setDraft("");
  }

  return (
    <section className="card">
      <h2>GitHub アクセストークン</h2>
      <p className="muted">
        公開リポジトリだけを使うなら不要です。非公開リポジトリを読むときや、利用回数の上限（トークンなしは1時間60回）を上げたいときに設定します。
      </p>
      <ul className="muted small">
        <li>Fine-grained Personal Access Token を使い、対象リポジトリを登録するものだけに絞ってください。</li>
        <li>権限は Contents の Read-only で足ります（進捗のプッシュを使うときは、進捗管理リポジトリだけ Read and write）。</li>
        <li>有効期限を設定してください。トークンはこのブラウザにだけ保存され、エクスポートには含まれません。</li>
      </ul>
      {token ? (
        <div className="row">
          <span className="badge ok">設定済み（…{token.slice(-4)}）</span>
          <button type="button" className="danger" onClick={() => updateSettings({ token: null })}>
            トークンを削除
          </button>
        </div>
      ) : (
        <form className="row" onSubmit={save}>
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="github_pat_..."
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label="アクセストークン"
          />
          <button type="submit" disabled={!draft.trim()}>
            保存
          </button>
        </form>
      )}
    </section>
  );
}
