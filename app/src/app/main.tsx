import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import { ProblemSourcesProvider } from "../features/problem-sources";
import { router } from "./router";
import "../shared/ui/base.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ProblemSourcesProvider>
      <RouterProvider router={router} />
    </ProblemSourcesProvider>
  </StrictMode>,
);
