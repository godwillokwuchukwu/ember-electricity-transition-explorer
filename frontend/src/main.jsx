import React from "react";
import { createRoot } from "react-dom/client";
import "flag-icons/css/flag-icons.min.css";
import App from "./App";
import "./styles/tokens.css";
import "./styles/global.css";
import "./styles/lightTheme.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
