import OBR, { buildImage, buildImageUpload } from "https://cdn.jsdelivr.net/npm/@owlbear-rodeo/sdk@3.1.0/+esm";
import { computeCharacter, fetchCharacterJson } from "./ddb.js";

export { OBR };
export const ID = "fr.ddb-owlbear";
export const META = `${ID}/character`;
export const SETTINGS = `${ID}/settings`;
// Format lu par l'extension « Stat Bubbles for D&D » : barre de PV + CA directement sur le jeton
export const BUBBLES = "com.owlbear-rodeo-bubbles-extension/metadata";

export async function getSettings() {
  const meta = await OBR.room.getMetadata();
  return {
    proxyUrl: "", autoSync: true, syncSeconds: 30, autoLight: true, roundTokens: true,
    saveToLibrary: true, autoLinkByName: true,
    ...(meta[SETTINGS] || {}),
  };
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
  await syncConditionMarkers([item.id], c).catch(() => {});
  await rememberCharacter(c);

  // Copie dans « mes personnages » d'Owlbear : réutilisable dans toute scène, image modifiable dans Owlbear
  let libraryError = null;
  if ((await getSettings()).saveToLibrary) {
    try {
      await saveToLibrary(c, url, cells);
    } catch (e) {
      console.error("[D&D Beyond Players] bibliothèque :", e);
      libraryError = describeError(e);
    }
  }
  return { item, libraryError };
}

// --- Persos connus de la room et liaison par nom --------------------------------------------------------
// La room retient les persos D&D Beyond déjà ajoutés ou liés (id → nom). Un jeton qui porte le même nom
// (posé depuis la bibliothèque, venu d'une autre scène, ou image personnelle renommée) est lié tout seul.
export const ROSTER = `${ID}/roster`;
const rosterName = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");

export async function rememberCharacter(c) {
  const roster = { ...((await OBR.room.getMetadata())[ROSTER] || {}) };
  if (roster[c.id]?.name === c.name) return;
  roster[c.id] = { name: c.name };
  await OBR.room.setMetadata({ [ROSTER]: roster });
}

/** Id du perso dont le nom correspond au jeton (nom de l'objet ou texte affiché), ou null. */
export function rosterMatch(roster, item) {
  const names = [item.name, item.text?.plainText].map(rosterName).filter(Boolean);
  for (const [id, entry] of Object.entries(roster || {})) {
    if (names.includes(rosterName(entry.name))) return id;
  }
  return null;
}

/** Lie des jetons existants (leur image est conservée) à un perso D&D Beyond. */
export async function linkItems(itemIds, c) {
  const warnings = (await applyToItems(itemIds, c)) || [];
  await OBR.scene.items.updateItems(itemIds, (items) => { for (const it of items) it.name = c.name; });
  await rememberCharacter(c);
  return warnings;
}

/** Envoie l'image du jeton dans « mes personnages » d'Owlbear, convertie en PNG (format sûr pour Owlbear). */
async function saveToLibrary(c, url, cells) {
  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.crossOrigin = "anonymous";
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("image du jeton illisible"));
    i.src = url;
  });
  const size = Math.min(512, Math.max(img.naturalWidth, img.naturalHeight) || 512);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  // Recadrage centré en carré, comme le jeton posé
  const side = Math.min(img.naturalWidth, img.naturalHeight) || size;
  ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("conversion PNG impossible"))), "image/png")
  );
  const upload = buildImageUpload(blob)
    .name(c.name)
    .dpi(size / cells)
    .plainText(c.name)
    .textItemType("LABEL")
    .build();
  await OBR.assets.uploadImages([upload], "CHARACTER");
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
  // Les PV sont à jour même si les états échouent : on renvoie le problème au lieu de lever une erreur
  try {
    return await syncConditionMarkers(itemIds, c);
  } catch (e) {
    console.error("[D&D Beyond Players] états :", e);
    return [`${c.name} : impossible de poser les états (${e?.message || e}).`];
  }
}

// --- Attachments d'états (bibliothèque intégrée d'Owlbear) ----------------------------------------------
// Le SDK ne permet pas de lister la bibliothèque : le MJ choisit une fois les attachments d'états dans le
// sélecteur d'Owlbear (chooseConditionAttachments), on les reconnaît par leur nom et on les mémorise dans la room.
// Ensuite, à chaque synchro, on pose / retire nous-mêmes ces attachments sur les jetons.
export const CONDITION_ASSETS = `${ID}/condition-assets`;
const CONDITION_TAG = `${ID}/condition`; // marque les attachments posés par l'extension (jamais ceux posés à la main)

// Noms reconnus pour chaque état, en anglais et en français, sans accents ni casse
export const CONDITION_NAMES = {
  Blinded: ["blinded", "blind", "aveugle"],
  Charmed: ["charmed", "charme"],
  Deafened: ["deafened", "deaf", "assourdi", "sourd"],
  Exhausted: ["exhausted", "exhaustion", "epuise", "epuisement"],
  Frightened: ["frightened", "afraid", "fear", "effraye", "terrorise"],
  Grappled: ["grappled", "agrippe", "empoigne"],
  Incapacitated: ["incapacitated", "neutralise", "hors de combat"],
  Invisible: ["invisible"],
  Paralyzed: ["paralyzed", "paralysed", "paralyse"],
  Petrified: ["petrified", "petrifie"],
  Poisoned: ["poisoned", "empoisonne"],
  Prone: ["prone", "a terre"],
  Restrained: ["restrained", "entrave"],
  Stunned: ["stunned", "etourdi"],
  Unconscious: ["unconscious", "inconscient"],
};
const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Reconnaît l'état correspondant au nom d'une image (ou null). « Incapacitated » est testé avant « Paralyzed »,
 *  etc. : on garde le premier état dont un des noms apparaît comme mot dans le nom de l'image. */
export function conditionForName(name) {
  const n = ` ${norm(name).replace(/[^a-z]+/g, " ")} `;
  for (const [key, names] of Object.entries(CONDITION_NAMES)) {
    if (names.some((x) => n.includes(` ${x} `))) return key;
  }
  return null;
}

/** Ouvre le sélecteur d'Owlbear sur les attachments ; mémorise ceux qui correspondent à un état.
 *  Renvoie { matched: [clés], ignored: [noms non reconnus] }. */
export async function chooseConditionAttachments() {
  // Owlbear peut refuser certains paramètres : on essaie du plus précis au plus simple.
  const attempts = [
    () => OBR.assets.downloadImages(true, undefined, "ATTACHMENT"),
    () => OBR.assets.downloadImages(true),
    () => OBR.assets.downloadImages(),
  ];
  let picked;
  const failures = [];
  for (const attempt of attempts) {
    try {
      picked = await attempt();
      break;
    } catch (e) {
      failures.push(describeError(e));
    }
  }
  if (picked === undefined) throw new Error(failures.join(" | "));
  const current = (await OBR.room.getMetadata())[CONDITION_ASSETS] || {};
  const next = { ...current };
  const matched = [];
  const ignored = [];
  for (const a of picked || []) {
    const key = conditionForName(a.name);
    if (!key) { ignored.push(a.name); continue; }
    next[key] = { name: a.name, image: a.image, grid: a.grid, scale: a.scale, rotation: a.rotation };
    matched.push(key);
  }
  if (matched.length) await OBR.room.setMetadata({ [CONDITION_ASSETS]: next });
  return { matched, ignored, total: Object.keys(next).length };
}

/** Texte lisible pour une erreur d'Owlbear (souvent un objet, pas une Error). */
export function describeError(e) {
  if (!e) return "erreur inconnue";
  if (typeof e === "string") return e;
  const m = e.message || e.error?.message || e.error || e.name;
  if (typeof m === "string") return m;
  try { return JSON.stringify(e); } catch { return String(e); }
}

/** Taille d'une image posée, en cases de grille. */
const cellsOf = (img) => (img.image.width / img.grid.dpi) * Math.abs(img.scale?.x ?? 1);

/** Aligne les attachments d'états des jetons sur les états de la fiche D&D Beyond. */
async function syncConditionMarkers(itemIds, c) {
  const assets = (await OBR.room.getMetadata())[CONDITION_ASSETS] || {};
  const wanted = (c.conditionKeys || []).filter((k) => assets[k]);
  const warnings = [];
  const unconfigured = (c.conditionKeys || []).filter((k) => !assets[k]);
  if (unconfigured.length) {
    warnings.push(`${c.name} : aucun attachment choisi pour ${unconfigured.join(", ")} (Réglages MJ → Attachments d'états).`);
  }
  const tokens = await OBR.scene.items.getItems(itemIds);
  const ours = await OBR.scene.items.getItems((it) => it.attachedTo && itemIds.includes(it.attachedTo) && it.metadata[CONDITION_TAG]);

  const toDelete = [];
  const toAdd = [];
  for (const token of tokens) {
    const mine = ours.filter((a) => a.attachedTo === token.id);
    const present = new Set();
    for (const a of mine) {
      const key = a.metadata[CONDITION_TAG].key;
      if (!wanted.includes(key) || present.has(key)) toDelete.push(a.id); // état disparu, ou doublon
      else present.add(key);
    }
    for (const key of wanted) {
      if (present.has(key)) continue;
      const asset = assets[key];
      // Même proportion par rapport au jeton que si l'attachment était posé sur un jeton d'une case
      const ratio = token.image && token.grid ? cellsOf(token) : 1;
      const s = ratio * (asset.scale?.x ?? 1);
      toAdd.push(
        buildImage(asset.image, asset.grid)
          .name(asset.name)
          .layer("ATTACHMENT")
          .attachedTo(token.id)
          .position(token.position)
          .rotation(token.rotation || 0)
          .scale({ x: s, y: s })
          .visible(token.visible)
          .locked(true)
          .disableHit(true) // le clic passe au jeton
          .disableAttachmentBehavior(["COPY"]) // copier le jeton ne copie pas ses états
          .metadata({ [CONDITION_TAG]: { key } })
          .build()
      );
    }
  }
  if (toDelete.length) await OBR.scene.items.deleteItems(toDelete);
  if (toAdd.length) await OBR.scene.items.addItems(toAdd);
  return warnings;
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
  const warnings = [];
  for (const [cid, ids] of byChar) {
    try {
      const c = await loadCharacter(cid);
      warnings.push(...((await applyToItems(ids, c)) || []));
      ok++;
    } catch (e) {
      errors.push(e.message);
    }
  }
  return { ok, errors, warnings };
}

export const fmt = (n) => (n >= 0 ? `+${n}` : `${n}`);
