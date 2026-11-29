import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { initTheme } from "./theme/theme";
import "./styles.css";

initTheme();

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
