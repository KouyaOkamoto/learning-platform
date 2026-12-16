import { NavLink, Outlet } from "react-router-dom";
import { LANGUAGES } from "../languages";

export function Layout() {
  return (
    <div className="layout">
      <header className="site-header">
        <NavLink to="/" className="brand">
          useClaude 道場
        </NavLink>
        <nav>
          {LANGUAGES.filter((l) => l.available).map((l) => (
            <NavLink key={l.id} to={`/dojo/${l.id}`}>
              {l.name}道場
            </NavLink>
          ))}
          <NavLink to="/settings">設定</NavLink>
        </nav>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
