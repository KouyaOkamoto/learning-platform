// プッシュの状態と、プッシュ待ちの件数。失敗したときは理由と再送ボタンを出す。
import { Link } from "react-router-dom";
import { useProgress } from "./ProgressProvider";

export function PushStatus({ compact = false }: { compact?: boolean }) {
  const { push, pending, pushNow } = useProgress();
  if (push.kind === "pushing") return <p className="small muted" role="status">進捗管理リポジトリにプッシュしています…</p>;
  if (push.kind === "error") {
    return (
      <div className="notice error small" role="alert">
        <p>
          プッシュできませんでした: {push.message}（{pending} 件はブラウザに保存してあります）
        </p>
        {push.details.length > 0 && (
          <ul>
            {push.details.slice(0, 5).map((d, i) => (
              <li key={i} className="mono">
                {d}
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="small" onClick={() => void pushNow()}>
          再送する
        </button>
      </div>
    );
  }
  if (push.kind === "not-configured" && pending > 0) {
    return (
      <p className="notice small" role="status">
        {push.message} プッシュ待ち {pending} 件（ブラウザに保存してあります）。<Link to="/settings">設定を開く</Link>
      </p>
    );
  }
  if (pending > 0) {
    return (
      <p className="small muted" role="status">
        プッシュ待ち {pending} 件{" "}
        <button type="button" className="link" onClick={() => void pushNow()}>
          今すぐ送る
        </button>
      </p>
    );
  }
  if (push.kind === "done" && !compact) {
    return (
      <p className="small ok-text" role="status">
        進捗管理リポジトリにプッシュしました（{new Date(push.at).toLocaleTimeString()}）
      </p>
    );
  }
  return null;
}
