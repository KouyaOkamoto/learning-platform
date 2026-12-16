import { Link, useParams } from "react-router-dom";
import { getLanguage, LANGUAGES } from "../languages";
import { RepositoryManager, useCatalogItem, useProblemCatalog, useProblemSources } from "../features/problem-sources";
import { ProblemList } from "../features/problems";
import { TokenSettings } from "../features/settings";
import { ProblemView } from "../features/solve";
import type { Language } from "../shared/validation";

export function HomePage() {
  return (
    <div className="stack">
      <section className="card">
        <h1>統合学習プラットフォーム</h1>
        <p className="muted">
          問題はあなたの GitHub リポジトリから取り込みます。まず <Link to="/settings">設定</Link> で問題リポジトリを登録してください。
        </p>
      </section>
      <section className="dojo-grid">
        {LANGUAGES.map((l) => (
          <DojoCard key={l.id} language={l.id} name={l.name} available={l.available} />
        ))}
      </section>
    </div>
  );
}

function DojoCard({ language, name, available }: { language: Language; name: string; available: boolean }) {
  const count = useProblemCatalog(language).length;
  if (!available) {
    return (
      <div className="card dojo-card disabled">
        <h2>{name}道場</h2>
        <p className="muted small">準備中</p>
      </div>
    );
  }
  return (
    <Link to={`/dojo/${language}`} className="card dojo-card">
      <h2>{name}道場</h2>
      <p className="muted small">{count} 問</p>
    </Link>
  );
}

export function DojoPage() {
  const lang = getLanguage(useParams().language);
  if (!lang || !lang.available) return <NotFoundPage />;
  return (
    <div className="stack">
      <h1>{lang.name}道場</h1>
      <ProblemList language={lang.id} />
    </div>
  );
}

export function ProblemPage() {
  const { language, owner, repo, id } = useParams();
  const lang = getLanguage(language);
  const item = useCatalogItem(`${owner}/${repo}`, id ?? "");
  const { ready } = useProblemSources();
  if (!lang || !lang.available) return <NotFoundPage />;
  if (!ready) return <p className="muted">読み込み中…</p>;
  if (!item || item.problem.language !== lang.id) {
    return (
      <div className="card empty">
        <p>この問題は見つかりませんでした。問題リポジトリから削除されたか、まだ取り込まれていない可能性があります。</p>
        <Link to={`/dojo/${lang.id}`}>問題一覧へ戻る</Link>
      </div>
    );
  }
  return (
    <div className="stack">
      <Link to={`/dojo/${lang.id}`} className="small">
        ← {lang.name}道場の問題一覧
      </Link>
      {/* 問題が変わったら解答欄などの状態を作り直す */}
      <ProblemView key={`${item.repo}/${item.problem.id}`} item={item} />
    </div>
  );
}

export function SettingsPage() {
  return (
    <div className="stack">
      <h1>設定</h1>
      <RepositoryManager />
      <TokenSettings />
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="card empty">
      <p>ページが見つかりません。</p>
      <Link to="/">トップへ戻る</Link>
    </div>
  );
}
