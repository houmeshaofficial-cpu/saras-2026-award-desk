import { createRoot } from "react-dom/client";
import App from "./App";
import "@fontsource-variable/baloo-2";
import "@fontsource/hind/latin-400.css";
import "@fontsource/hind/latin-600.css";
import "./styles.css";
createRoot(document.getElementById("root")!).render(<App />);
if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("./sw.js");
