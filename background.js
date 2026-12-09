import { OBR, ID, META, refreshAll, getSettings, getDdbItems } from "./common.js";

const linked = { key: ["metadata", META], value: undefined, operator: "!=" };
const notLinked = { key: ["metadata", META], value: undefined };
const tokenLayer = { key: "layer", value: "CHARACTER" };
const mountLayer = { key: "layer", value: "MOUNT" };

// Adresses absolues calculées depuis ce fichier : un chemin « /icon.svg » viserait la racine du domaine
// et casserait si l'extension est hébergée dans un sous-dossier (GitHub Pages : pseudo.github.io/ddb-owlbear/).
const here = (path) => new URL(path, import.meta.url).href;
const ICON = here("./icon.svg");

OBR.onReady(async () => {
  // Clic droit sur un jeton lié : fiche compacte directement dans le menu
  await OBR.contextMenu.create({
    id: `${ID}/sheet`,
    icons: [{ icon: ICON, label: "Fiche D&D Beyond", filter: { max: 1, every: [linked] } }],
    embed: { url: here("./sheet.html"), height: 300 },
  });

  // Actualiser un ou plusieurs jetons
  await OBR.contextMenu.create({
    id: `${ID}/refresh`,
    icons: [{ icon: ICON, label: "Actualiser depuis D&D Beyond", filter: { min: 2, every: [linked] } }],
    onClick: async (ctx) => {
      const { errors } = await refreshAll(ctx.items.map((i) => i.id));
      OBR.notification.show(errors.length ? errors[0] : "Persos actualisés.", errors.length ? "ERROR" : "SUCCESS");
    },
  });

  // Lier un jeton existant (garder ton propre visuel) à un perso D&D Beyond
  await OBR.contextMenu.create({
    id: `${ID}/link`,
    icons: [{
      icon: ICON,
      label: "Lier à D&D Beyond",
      filter: { max: 1, every: [notLinked], some: [tokenLayer, mountLayer] },
    }],
    embed: { url: here("./link.html"), height: 110 },
  });

  // Synchro automatique des PV : un seul poste s'en charge (le MJ)
  if ((await OBR.player.getRole()) !== "GM") return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const s = await getSettings();
      if (s.autoSync && (await OBR.scene.isReady()) && (await getDdbItems()).length) await refreshAll();
    } catch { /* on réessaie au prochain tour */ }
    running = false;
  };
  setInterval(tick, 30000);
});
