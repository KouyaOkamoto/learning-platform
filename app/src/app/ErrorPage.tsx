// 画面の表示中に起きた例外を受け止めて、開発者向けの既定の画面の代わりに出す。
import { Link, useRouteError } from "react-router-dom";

export function ErrorPage() {
  const error = useRouteError();
  const message = error instanceof Error ? error.message : String(error);
  return (
    <div className="card stack" role="alert">
      <h1>画面を表示できませんでした</h1>
      <p>思わぬエラーが起きました。再読み込みで直ることがあります。直らないときは、エラーの内容を添えて知らせてください。</p>
      <div className="row wrap">
        <button type="button" onClick={() => location.reload()}>
          再読み込み
        </button>
        <Link to="/" className="button secondary">
          トップへ戻る
        </Link>
      </div>
      <details>
        <summary className="small muted">エラーの内容</summary>
        <pre className="small">{message}</pre>
      </details>
    </div>
  );
}
