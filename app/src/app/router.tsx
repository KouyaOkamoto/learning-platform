import { createHashRouter } from "react-router-dom";
import { ErrorPage } from "./ErrorPage";
import { Layout } from "./Layout";
import { DojoPage, HomePage, NotFoundPage, ProblemPage, ReviewPage, ReviewsPage, SettingsPage } from "./pages";

// どこに置いても動くように、ハッシュでルーティングする（サーバー側の設定が要らない）。
export const router = createHashRouter([
  {
    element: <Layout />,
    children: [
      {
        // ヘッダーを残したまま、中身だけをエラー表示に差し替える
        errorElement: <ErrorPage />,
        children: [
          { path: "/", element: <HomePage /> },
          { path: "/settings", element: <SettingsPage /> },
          { path: "/reviews", element: <ReviewsPage /> },
          { path: "/reviews/:week", element: <ReviewPage /> },
          { path: "/dojo/:language", element: <DojoPage /> },
          { path: "/dojo/:language/:owner/:repo/:id", element: <ProblemPage /> },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
