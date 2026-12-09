import { OBR } from "./common.js";

/** Applique les couleurs du thème Owlbear (clair / sombre) aux pages de l'extension. */
export async function applyTheme() {
  const set = (t) => {
    const r = document.documentElement.style;
    r.setProperty("--text", t.text.primary);
    r.setProperty("--muted", t.text.secondary);
    r.setProperty("--primary", t.primary.main);
    r.setProperty("--paper", t.background.paper);
    r.setProperty("--border", t.mode === "DARK" ? "rgba(255,255,255,.12)" : "rgba(0,0,0,.12)");
  };
  set(await OBR.theme.getTheme());
  OBR.theme.onChange(set);
}
