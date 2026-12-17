import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import { HistoryProvider } from "../features/history";
import { ProblemSourcesProvider } from "../features/problem-sources";
import { ProgressProvider } from "../features/progress";
import { router } from "./router";
import "../shared/ui/base.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ProblemSourcesProvider>
      <ProgressProvider>
        <HistoryProvider>
          <RouterProvider router={router} />
        </HistoryProvider>
      </ProgressProvider>
    </ProblemSourcesProvider>
  </StrictMode>,
);
