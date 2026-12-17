// 週次総評の一覧（新しい週から）。
import { Link } from "react-router-dom";
import { useHistory } from "../history";
import { DECISION_LABEL, periodLabel, suggestedTotal } from "./labels";

export function ReviewList() {
  const { reviews, source, ready } = useHistory();
  if (!ready) return <p className="muted">読み込み中…</p>;
  if (reviews.length === 0) {
    return (
      <div className="card empty">
        <p>週次総評はまだありません。</p>
        <p className="small muted">
          {source.kind === "local"
            ? "設定で進捗管理リポジトリを登録すると、AIが書いた総評がここに出ます。"
            : "AIエージェントが進捗管理リポジトリの reviews/ に総評を書くと、ここに出ます。"}
        </p>
      </div>
    );
  }
  return (
    <ul className="review-list">
      {reviews.map((r) => (
        <li key={r.week}>
          <Link to={`/reviews/${r.week}`} className="card review-item">
            <div className="row spread wrap">
              <strong>
                {r.week}（{periodLabel(r)}）
              </strong>
              <span className={`badge decision-${r.decision.status}`}>{DECISION_LABEL[r.decision.status]}</span>
            </div>
            <p className="small muted">
              {r.stats.totalSolved} 問 · {r.stats.activeDays} 日 · 次週の提案 {suggestedTotal(r)} 問
            </p>
            <p className="small review-policy">{r.nextWeek.policy}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
