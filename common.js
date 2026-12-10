import OBR, { buildImage } from "https://cdn.jsdelivr.net/npm/@owlbear-rodeo/sdk@3.1.0/+esm";
import { computeCharacter, fetchCharacterJson } from "./ddb.js";

export { OBR };
export const ID = "fr.ddb-owlbear";
export const META = `${ID}/character`;
export const SETTINGS = `${ID}/settings`;
// Format lu par l'extension « Stat Bubbles for D&D » : barre de PV + CA directement sur le jeton
export const BUBBLES = "com.owlbear-rodeo-bubbles-extension/metadata";

export async function getSettings() {
  const meta = await OBR.room.getMetadata();
  return { proxyUrl: "", autoSync: true, syncSeconds: 30, autoLight: true, roundTokens: true, ...(meta[SETTINGS] || {}) };
}

export async function saveSettings(update) {
  const current = await getSettings();
  await OBR.room.setMetadata({ [SETTINGS]: { ...current, ...update } });
}

export async function loadCharacter(id) {
  const { proxyUrl } = await getSettings();
  const json = await fetchCharacterJson(id, proxyUrl);
  return computeCharacter(json);
}

// Format lu par l'extension « Battle Board » (Missing Link Dev). Leur format est figé (ADR-0002 de leur dépôt) :
// si le jeton porte déjà cette fiche complète, Battle Board la reprend au lieu de ses valeurs par défaut.
export const BATTLE_BOARD = "com.missing-link-dev.battle-board/metadata";
const TRACKERS_SYNCED = `${ID}/trackers-synced`;

// Format lu par l'extension officielle « Dynamic Fog » : une lumière attachée au jeton (rayon en unités de scène).
export const FOG_LIGHT = "rodeo.owlbear.dynamic-fog/light";
const LIGHT_SET = `${ID}/light-set`;

/** Lumière Dynamic Fog dont le rayon correspond à la vision dans le noir du perso.
 *  null si l'option est désactivée ou si le perso n'a pas de vision dans le noir. */
async function lightFor(c) {
  const { autoLight } = await getSettings();
  if (!autoLight || !(c.darkvision > 0)) return null;
  const [dpi, scale] = await Promise.all([OBR.scene.grid.getDpi(), OBR.scene.grid.getScale()]);
  const { multiplier, unit } = scale.parsed || {};
  // Taille d'une case en pieds : 5 ft par défaut, 1,5 m = 5 ft pour les grilles en mètres
  const feetPerCell = multiplier > 0 ? (/^m$/i.test(unit) ? multiplier / 0.3 : multiplier) : 5;
  // falloff 1.5 = « Edge : Soft » (bord flou) dans le menu de Dynamic Fog ; 0.2 serait « Hard » (cercle net)
  return { attenuationRadius: (c.darkvision / feetPerCell) * dpi, sourceRadius: 25, falloff: 1.5 };
}

function bubblesFor(c) {
  return { health: c.hp, "max health": c.maxHp, "temporary health": c.tempHp, "armor class": c.ac };
}

/** Fiche Battle Board complète pour un jeton qui n'en a pas encore. Le jeton n'entre pas en combat tout seul :
 *  le MJ l'ajoute avec le clic droit de Battle Board (« Add to initiative »), qui conserve ces stats. */
function battleBoardFor(c, name, visible) {
  return {
    name, visible, initiative: 0, active: false,
    ac: c.ac, currentHP: c.hp, maxHP: c.maxHp, tempHP: c.tempHp,
    movement: c.speed, attackRange: 60, elevation: 0,
    playerCharacter: true, conditions: [],
    movementColor: "#519e00", rangeColor: "#fe4c50", movementWeight: 12, rangeWeight: 12,
    movementPattern: "dash", rangePattern: "dash", movementOpacity: 1, rangeOpacity: 1,
    dmPreview: false, inInitiative: false,
    groupId: null, groupName: null, groupStaged: false, concentrating: false,
  };
}

// Champs de la fiche D&D Beyond → champs Battle Board et Stat Bubbles
const SYNCED = [
  { from: "hp", bb: "currentHP", bubbles: "health" },
  { from: "maxHp", bb: "maxHP", bubbles: "max health" },
  { from: "tempHp", bb: "tempHP", bubbles: "temporary health" },
  { from: "ac", bb: "ac", bubbles: "armor class" },
  { from: "speed", bb: "movement" },
];

/** Recopie dans Battle Board et Stat Bubbles les stats qui ont changé sur D&D Beyond depuis la dernière synchro.
 *  Une valeur inchangée côté D&D Beyond n'est pas réécrite : des dégâts saisis dans Battle Board ne sont pas
 *  écrasés toutes les 30 s, seulement quand le joueur modifie ses PV sur D&D Beyond. */
function writeTrackers(item, c, light) {
  // Première synchro de ce jeton (ou jeton ajouté à Battle Board avant cette version, avec ses 10 PV / CA 10
  // par défaut) : on écrase tout avec la fiche. Ensuite, seulement ce qui change sur D&D Beyond.
  const firstSync = item.metadata[TRACKERS_SYNCED] !== true;
  const prev = item.metadata[META];
  const changed = (key) => firstSync || !prev || prev[key] !== c[key];
  item.metadata[TRACKERS_SYNCED] = true;
  // Lumière posée une seule fois par jeton : si le MJ la modifie ou la retire ensuite, on n'y touche plus
  if (light && item.metadata[LIGHT_SET] !== true) {
    if (!item.metadata[FOG_LIGHT]) item.metadata[FOG_LIGHT] = light;
    item.metadata[LIGHT_SET] = true;
  }

  const bb = item.metadata[BATTLE_BOARD];
  const bbFresh = !bb || typeof bb !== "object" || typeof bb.currentHP !== "number";
  const nextBb = bbFresh ? battleBoardFor(c, item.text?.plainText || item.name || c.name, item.visible ?? true) : { ...bb };

  const nextBubbles = { ...(item.metadata[BUBBLES] || {}) };
  for (const f of SYNCED) {
    if (!bbFresh && changed(f.from)) nextBb[f.bb] = c[f.from];
    if (f.bubbles && (nextBubbles[f.bubbles] === undefined || changed(f.from))) nextBubbles[f.bubbles] = c[f.from];
  }
  item.metadata[BATTLE_BOARD] = nextBb;
  item.metadata[BUBBLES] = nextBubbles;
}

function loadImageSize(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous"; // Owlbear affiche les jetons en WebGL : l'image doit autoriser le CORS
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

const SIZE_CELLS = { 2: 0.5, 3: 1, 4: 1, 5: 2, 6: 3, 7: 4 }; // Très petit → Gigantesque

/** Pose un nouveau jeton au centre de l'écran. */
export async function addTokenToScene(c) {
  const { proxyUrl, roundTokens } = await getSettings();
  const candidates = [];
  if (c.avatar && proxyUrl) {
    const base = proxyUrl.split("?")[0].replace(/\/$/, "");
    // Jeton rond : le proxy renvoie l'avatar découpé en disque (SVG), Owlbear ne sachant pas masquer une image
    if (roundTokens) candidates.push({ url: `${base}/?token=${encodeURIComponent(c.avatar)}`, mime: "image/svg+xml" });
    candidates.push({ url: `${base}/?img=${encodeURIComponent(c.avatar)}` });
  }
  if (c.avatar) candidates.push({ url: c.avatar });
  let url = null;
  let mime = null;
  let size = null;
  for (const cand of candidates) {
    size = await loadImageSize(cand.url);
    if (size) { url = cand.url; mime = cand.mime; break; }
  }
  if (!size) {
    url = new URL("./token.png", import.meta.url).href;
    size = { width: 300, height: 300 };
  }
  if (!mime) {
    const path = decodeURIComponent(url).split("?").pop();
    mime = /\.png$/i.test(path) ? "image/png" : /\.webp$/i.test(path) ? "image/webp" : /\.gif$/i.test(path) ? "image/gif" : "image/jpeg";
  }
  const cells = SIZE_CELLS[c.sizeId] ?? 1;
  const dpi = Math.max(size.width, size.height) / cells;

  const light = await lightFor(c);
  const [w, h] = await Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight()]);
  const center = await OBR.viewport.inverseTransformPoint({ x: w / 2, y: h / 2 });
  const position = await OBR.scene.grid.snapPosition(center);

  const item = buildImage({ url, mime, width: size.width, height: size.height }, { dpi, offset: { x: size.width / 2, y: size.height / 2 } })
    .name(c.name)
    .plainText(c.name)
    .textItemType("LABEL")
    .layer("CHARACTER")
    .position(position)
    .metadata({
      [META]: c,
      [BUBBLES]: bubblesFor(c),
      [BATTLE_BOARD]: battleBoardFor(c, c.name, true),
      [TRACKERS_SYNCED]: true,
      ...(light ? { [FOG_LIGHT]: light, [LIGHT_SET]: true } : {}),
    })
    .build();
  await OBR.scene.items.addItems([item]);
  await OBR.player.select([item.id]);
  syncConditionMarkers([item.id], c).catch(() => {}); // sans attendre : jusqu'à 3 s si l'extension est absente
  return item;
}

/** Met à jour les stats d'un ou plusieurs jetons déjà posés. */
export async function applyToItems(itemIds, c) {
  const light = await lightFor(c);
  await OBR.scene.items.updateItems(itemIds, (items) => {
    for (const it of items) {
      writeTrackers(it, c, light); // avant d'écraser META : compare avec la synchro précédente
      it.metadata[META] = c;
    }
  });
  try {
    await syncConditionMarkers(itemIds, c);
  } catch { /* les PV sont à jour ; les marqueurs seront retentés à la prochaine synchro */ }
}

// --- Marqueurs d'états via l'extension « Condition Markers » (Keegan / Seamus Finlayson) -----------------
// Elle expose une API par messages locaux : on lui demande d'ajouter / retirer un marqueur sur un jeton,
// elle se charge de l'icône et de la placer autour du jeton.
const CM_REQUEST = "keegan.dev.condition-markers/api.request";
const CM_RESPONSE = "keegan.dev.condition-markers/api.response";
const CM_TIMEOUT_MS = 3000;
// Marqueurs posés par cette extension, mémorisés sur le jeton : on ne retire jamais un marqueur posé à la main.
const MANAGED_MARKERS = `${ID}/condition-markers`;

/** Envoie une requête à Condition Markers et attend sa réponse (null si l'extension ne répond pas). */
function conditionMarkersRequest(action, tokenId, condition) {
  return new Promise((resolve) => {
    let off = () => {};
    const timer = setTimeout(() => { off(); resolve(null); }, CM_TIMEOUT_MS);
    off = OBR.broadcast.onMessage(CM_RESPONSE, (e) => {
      const m = e.data;
      if (m?.action !== action || m.data?.tokenId !== tokenId || m.data?.condition !== condition) return;
      clearTimeout(timer);
      off();
      resolve(m);
    });
    OBR.broadcast.sendMessage(CM_REQUEST, { action, data: { tokenId, condition } }, { destination: "LOCAL" });
  });
}

/** Aligne les marqueurs d'états des jetons sur les états de la fiche D&D Beyond. */
async function syncConditionMarkers(itemIds, c) {
  const wanted = c.conditionKeys || [];
  const items = await OBR.scene.items.getItems(itemIds);
  const managedAfter = new Map();
  for (const it of items) {
    const managed = new Set(it.metadata[MANAGED_MARKERS] || []);
    const toAdd = wanted.filter((k) => !managed.has(k));
    const toRemove = [...managed].filter((k) => !wanted.includes(k));
    if (!toAdd.length && !toRemove.length) continue;
    let unreachable = false;
    // Une requête à la fois : Condition Markers replace tous les marqueurs du jeton après chaque ajout
    for (const k of toAdd) {
      const res = await conditionMarkersRequest("addCondition", it.id, k);
      if (!res) { unreachable = true; break; } // extension absente : on réessaiera à la prochaine synchro
      // « déjà présent » : posé à la main, on le prend en charge pour le retirer quand l'état disparaît
      if (res.success || /already exists/i.test(res.message || "")) managed.add(k);
    }
    for (const k of unreachable ? [] : toRemove) {
      const res = await conditionMarkersRequest("removeCondition", it.id, k);
      if (!res) break;
      managed.delete(k); // retiré, ou déjà supprimé à la main
    }
    managedAfter.set(it.id, [...managed]);
  }
  if (!managedAfter.size) return;
  await OBR.scene.items.updateItems([...managedAfter.keys()], (list) => {
    for (const it of list) it.metadata[MANAGED_MARKERS] = managedAfter.get(it.id);
  });
}

export async function getDdbItems() {
  return OBR.scene.items.getItems((it) => it.metadata && it.metadata[META]);
}

/** Recharge depuis D&D Beyond tous les jetons liés au même perso. Renvoie le nombre de persos mis à jour. */
export async function refreshAll(onlyIds) {
  const items = await getDdbItems();
  const byChar = new Map();
  for (const it of items) {
    if (onlyIds && !onlyIds.includes(it.id)) continue;
    const cid = it.metadata[META].id;
    if (!byChar.has(cid)) byChar.set(cid, []);
    byChar.get(cid).push(it.id);
  }
  let ok = 0;
  const errors = [];
  for (const [cid, ids] of byChar) {
    try {
      const c = await loadCharacter(cid);
      await applyToItems(ids, c);
      ok++;
    } catch (e) {
      errors.push(e.message);
    }
  }
  return { ok, errors };
}

export const fmt = (n) => (n >= 0 ? `+${n}` : `${n}`);
