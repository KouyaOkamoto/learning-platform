import { NavLink, Outlet, ScrollRestoration } from "react-router-dom";
import { IS_DEMO } from "../shared/github";

export function Layout() {
  return (
    <div className="layout">
      {IS_DEMO && <div className="demo-banner">デモ用ビルド: GitHub には接続せず、記入例の問題リポジトリを表示しています</div>}
      <header className="site-header">
        <NavLink to="/" className="brand">
          Dojo
        </NavLink>
        <nav>
          <NavLink to="/reviews">総評</NavLink>
          <NavLink to="/settings">設定</NavLink>
        </nav>
      </header>
      <main className="content">
        <Outlet />
      </main>
      {/* 画面を移ったら先頭から表示する（戻るボタンでは元の位置に戻す） */}
      <ScrollRestoration />
    </div>
  );
}
