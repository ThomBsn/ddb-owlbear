import { OBR, ID, META, ROSTER, refreshAll, getSettings, getDdbItems, loadCharacter, linkItems, rosterMatch } from "./common.js";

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

  // Liaison automatique : un jeton non lié qui porte le nom d'un perso connu de la room est relié à sa fiche
  // (jeton posé depuis la bibliothèque d'Owlbear, copié d'une autre scène, ou image perso renommée).
  const tried = new Set(); // une seule tentative par jeton, pour ne pas boucler sur une erreur
  let queue = Promise.resolve();
  const autoLink = (items) => {
    queue = queue.then(async () => {
      const s = await getSettings();
      if (!s.autoLinkByName) return;
      const roster = (await OBR.room.getMetadata())[ROSTER] || {};
      if (!Object.keys(roster).length) return;
      const byChar = new Map();
      for (const it of items) {
        if (it.type !== "IMAGE" || !["CHARACTER", "MOUNT"].includes(it.layer)) continue;
        if (it.metadata[META] || tried.has(it.id)) continue;
        const cid = rosterMatch(roster, it);
        if (!cid) continue;
        tried.add(it.id);
        if (!byChar.has(cid)) byChar.set(cid, []);
        byChar.get(cid).push(it.id);
      }
      for (const [cid, ids] of byChar) {
        try {
          const c = await loadCharacter(cid);
          await linkItems(ids, c);
          OBR.notification.show(`Jeton lié automatiquement à ${c.name}`, "SUCCESS");
        } catch (e) {
          console.error("[D&D Beyond Players] liaison auto :", e);
        }
      }
    }).catch(() => {});
  };
  OBR.scene.items.onChange(autoLink);
  const scanScene = async (ready) => { if (ready) autoLink(await OBR.scene.items.getItems()); };
  OBR.scene.onReadyChange(scanScene);
  scanScene(await OBR.scene.isReady());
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
