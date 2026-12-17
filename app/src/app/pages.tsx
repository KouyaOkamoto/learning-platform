import { Link, useParams } from "react-router-dom";
import { getLanguage, LANGUAGES } from "../languages";
import {
  findNeighbors,
  RepositoryManager,
  useCatalogItem,
  useProblemCatalog,
  useProblemSources,
  type CatalogItem,
} from "../features/problem-sources";
import { ProblemList } from "../features/problems";
import { Dashboard } from "../features/dashboard";
import { DataTransfer } from "../features/data-transfer";
import { useHistory } from "../features/history";
import { ProgressSettings } from "../features/progress";
import { ReviewDetail, ReviewList } from "../features/reviews";
import { TokenSettings } from "../features/settings";
import { ProblemView } from "../features/solve";
import type { Language } from "../shared/validation";

export function HomePage() {
  return (
    <div className="stack">
      <h1>統合学習プラットフォーム</h1>
      <FirstSteps />
      <section className="dojo-grid" aria-label="道場">
        {LANGUAGES.map((l) => (
          <DojoCard key={l.id} language={l.id} name={l.name} available={l.available} />
        ))}
      </section>
      <Dashboard />
    </div>
  );
}

/** まだ何も登録していないときだけ、始め方を出す。 */
function FirstSteps() {
  const { repos } = useProblemSources();
  const { source } = useHistory();
  if (repos.length > 0 && source.kind !== "local") return null;
  return (
    <section className="card">
      <p className="muted">
        問題はあなたの GitHub リポジトリから取り込み、解答の記録は進捗管理リポジトリにプッシュします。まず <Link to="/settings">設定</Link>{" "}
        で問題リポジトリと進捗管理リポジトリを登録してください。
      </p>
    </section>
  );
}

export function ReviewsPage() {
  return (
    <div className="stack">
      <h1>週次総評</h1>
      <ReviewList />
    </div>
  );
}

export function ReviewPage() {
  const { week } = useParams();
  const { reviews, ready } = useHistory();
  const review = reviews.find((r) => r.week === week);
  if (!ready) return <p className="muted">読み込み中…</p>;
  if (!review) {
    return (
      <div className="card empty">
        <p>{week} の週次総評は見つかりませんでした。</p>
        <Link to="/reviews">総評の一覧へ</Link>
      </div>
    );
  }
  return (
    <div className="stack">
      <Link to="/reviews" className="small">
        ← 総評の一覧
      </Link>
      <ReviewDetail review={review} />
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
  const catalog = useProblemCatalog(lang?.id ?? "java");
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
      <ProblemNav catalog={catalog} item={item} langId={lang.id} langName={lang.name} placement="top" />
      {/* 問題が変わったら解答欄などの状態を作り直す */}
      <ProblemView
        key={`${item.repo}/${item.problem.id}`}
        item={item}
        footer={<ProblemNav catalog={catalog} item={item} langId={lang.id} langName={lang.name} placement="bottom" />}
      />
    </div>
  );
}

/** 一覧へ戻る・次の問題へ進むリンク。順番は問題一覧と同じ。 */
function ProblemNav({
  catalog,
  item,
  langId,
  langName,
  placement,
}: {
  catalog: CatalogItem[];
  item: CatalogItem;
  langId: string;
  langName: string;
  placement: "top" | "bottom";
}) {
  const { index, total, next } = findNeighbors(catalog, item.repo, item.problem.id);
  const href = (c: CatalogItem) => `/dojo/${langId}/${c.repo}/${c.problem.id}`;
  return (
    <nav className={`problem-nav problem-nav-${placement}`} aria-label={placement === "top" ? "問題の移動" : "問題の移動（下）"}>
      <Link to={`/dojo/${langId}`} className={placement === "top" ? "small" : "button secondary"}>
        ← {placement === "top" ? `${langName}道場の問題一覧` : "一覧へ"}
      </Link>
      {index >= 0 && <span className="small muted">{index + 1} / {total} 問</span>}
      {next ? (
        <Link to={href(next)} className={placement === "top" ? "small" : "button"} title={next.problem.title}>
          次の問題{placement === "bottom" && <span className="problem-nav-title">: {next.problem.title}</span>} →
        </Link>
      ) : (
        <span className="small muted">最後の問題です</span>
      )}
    </nav>
  );
}

export function SettingsPage() {
  return (
    <div className="stack">
      <h1>設定</h1>
      <RepositoryManager />
      <ProgressSettings />
      <TokenSettings />
      <DataTransfer />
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
