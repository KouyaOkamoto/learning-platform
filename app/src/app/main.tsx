import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import { ProblemSourcesProvider } from "../features/problem-sources";
import { ProgressProvider } from "../features/progress";
import { router } from "./router";
import "../shared/ui/base.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ProblemSourcesProvider>
      <ProgressProvider>
        <RouterProvider router={router} />
      </ProgressProvider>
    </ProblemSourcesProvider>
  </StrictMode>,
);
