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
  return { proxyUrl: "", autoSync: true, syncSeconds: 30, ...(meta[SETTINGS] || {}) };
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

function bubblesFor(c) {
  return { health: c.hp, "max health": c.maxHp, "temporary health": c.tempHp, "armor class": c.ac };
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
  const { proxyUrl } = await getSettings();
  const candidates = [];
  if (c.avatar && proxyUrl) {
    const base = proxyUrl.split("?")[0].replace(/\/$/, "");
    candidates.push(`${base}/?img=${encodeURIComponent(c.avatar)}`);
  }
  if (c.avatar) candidates.push(c.avatar);
  let url = null;
  let size = null;
  for (const cand of candidates) {
    size = await loadImageSize(cand);
    if (size) { url = cand; break; }
  }
  if (!size) {
    url = new URL("./token.png", import.meta.url).href;
    size = { width: 300, height: 300 };
  }
  const path = decodeURIComponent(url).split("?").pop();
  const mime = /\.png$/i.test(path) ? "image/png" : /\.webp$/i.test(path) ? "image/webp" : /\.gif$/i.test(path) ? "image/gif" : "image/jpeg";
  const cells = SIZE_CELLS[c.sizeId] ?? 1;
  const dpi = Math.max(size.width, size.height) / cells;

  const [w, h] = await Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight()]);
  const center = await OBR.viewport.inverseTransformPoint({ x: w / 2, y: h / 2 });
  const position = await OBR.scene.grid.snapPosition(center);

  const item = buildImage({ url, mime, width: size.width, height: size.height }, { dpi, offset: { x: size.width / 2, y: size.height / 2 } })
    .name(c.name)
    .plainText(c.name)
    .textItemType("LABEL")
    .layer("CHARACTER")
    .position(position)
    .metadata({ [META]: c, [BUBBLES]: bubblesFor(c) })
    .build();
  await OBR.scene.items.addItems([item]);
  await OBR.player.select([item.id]);
  return item;
}

/** Met à jour les stats d'un ou plusieurs jetons déjà posés. */
export async function applyToItems(itemIds, c) {
  await OBR.scene.items.updateItems(itemIds, (items) => {
    for (const it of items) {
      const prevBubbles = it.metadata[BUBBLES] || {};
      it.metadata[META] = c;
      it.metadata[BUBBLES] = { ...prevBubbles, ...bubblesFor(c) };
    }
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
