import { OBR, META, addTokenToScene, linkItems, loadCharacter, getDdbItems, refreshAll, getSettings, saveSettings, fmt,
  CONDITION_ASSETS, CONDITION_NAMES, chooseConditionAttachments, describeError } from "./common.js";
import { parseCharacterId } from "./ddb.js";
import { applyTheme } from "./theme.js";

// À changer à chaque mise en ligne : permet de voir en bas du panneau si le navigateur a pris le nouveau code
const BUILD = "2026-12-10e";
const $ = (id) => document.getElementById(id);
const msg = (text, kind = "") => { $("msg").textContent = text; $("msg").className = `msg ${kind}`; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

async function withBusy(btn, fn) {
  btn.disabled = true;
  try { await fn(); } finally { btn.disabled = false; }
}

async function addFromLink() {
  const id = parseCharacterId($("link").value);
  if (!id) return msg("Colle un lien du type dndbeyond.com/characters/123456789", "err");
  msg("Récupération du perso…");
  try {
    if (!(await OBR.scene.isReady())) throw new Error("Ouvre d'abord une scène.");
    const c = await loadCharacter(id);
    const { libraryError } = await addTokenToScene(c);
    $("link").value = "";
    if (libraryError) msg(`${c.name} ajouté à la carte, mais pas à tes personnages Owlbear : ${libraryError}`, "err");
    else msg(`${c.name} ajouté à la carte.`, "ok");
  } catch (e) {
    msg(e.message, "err");
    // Problème de proxy : on déplie les réglages pour que le MJ le corrige
    if (/proxy/i.test(e.message) && !$("gm").hidden) $("gm").open = true;
  }
}

/** Rattache la fiche au jeton sélectionné sur la carte (son image est conservée). */
async function linkSelection() {
  const id = parseCharacterId($("link").value);
  if (!id) return msg("Colle un lien du type dndbeyond.com/characters/123456789", "err");
  try {
    if (!(await OBR.scene.isReady())) throw new Error("Ouvre d'abord une scène.");
    const selection = (await OBR.player.getSelection()) || [];
    const items = selection.length ? await OBR.scene.items.getItems(selection) : [];
    const images = items.filter((it) => it.type === "IMAGE");
    if (images.length !== 1) throw new Error("Sélectionne un seul jeton sur la carte, puis clique sur « Lier à la sélection ».");
    msg("Récupération du perso…");
    const c = await loadCharacter(id);
    const warnings = await linkItems([images[0].id], c);
    $("link").value = "";
    msg(`Jeton lié à ${c.name}.${warnings.length ? " " + warnings.join(" ") : ""}`, warnings.length ? "err" : "ok");
  } catch (e) {
    msg(e.message, "err");
  }
}

function card(c, itemIds) {
  const low = c.maxHp && c.hp / c.maxHp <= 0.25;
  const cond = c.conditions?.length ? c.conditions.map((x) => `<span class="pill cond">${esc(x)}</span>`).join("") : "";
  const age = Math.round((Date.now() - c.updatedAt) / 60000);
  return `
    <div class="card">
      <img src="${esc(c.avatar || "./token.png")}" alt="" />
      <div class="main">
        <div class="name">${esc(c.name)}</div>
        <div class="sub">${esc(c.race)} · ${esc(c.classText)}</div>
        <div class="pills">
          <span class="pill hp ${low ? "low" : ""}">PV ${c.hp}/${c.maxHp}${c.tempHp ? ` +${c.tempHp}` : ""}</span>
          <span class="pill ac">CA ${c.ac}</span>
          <span class="pill">Init ${fmt(c.initiative)}</span>
          <span class="pill">Perc. passive ${c.passive.perception}</span>
          ${cond}
        </div>
        <div class="sub" title="Dernière synchro">${age < 1 ? "à jour" : `synchro il y a ${age} min`}</div>
      </div>
      <div style="display:flex;flex-direction:column">
        <button class="icon" data-act="focus" data-ids="${itemIds.join(",")}" title="Centrer sur le jeton">⌖</button>
        <button class="icon" data-act="refresh" data-ids="${itemIds.join(",")}" title="Actualiser">↻</button>
        <button class="icon" data-act="open" data-url="${esc(c.url)}" title="Ouvrir sur D&D Beyond">↗</button>
      </div>
    </div>`;
}

async function renderList() {
  if (!(await OBR.scene.isReady())) { $("list").innerHTML = `<div class="empty">Aucune scène ouverte.</div>`; return; }
  const items = await getDdbItems();
  const byChar = new Map();
  for (const it of items) {
    const c = it.metadata[META];
    if (!byChar.has(c.id)) byChar.set(c.id, { c, ids: [] });
    byChar.get(c.id).ids.push(it.id);
  }
  $("list").innerHTML = byChar.size
    ? [...byChar.values()].sort((a, b) => a.c.name.localeCompare(b.c.name)).map(({ c, ids }) => card(c, ids)).join("")
    : `<div class="empty">Aucun perso D&amp;D Beyond sur cette scène.</div>`;
}

$("list").addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const ids = btn.dataset.ids?.split(",");
  if (btn.dataset.act === "open") window.open(btn.dataset.url, "_blank");
  if (btn.dataset.act === "focus") {
    const bounds = await OBR.scene.items.getItemBounds(ids);
    await OBR.viewport.animateToBounds(bounds);
    await OBR.player.select(ids);
  }
  if (btn.dataset.act === "refresh") {
    await withBusy(btn, async () => {
      const { errors, warnings } = await refreshAll(ids);
      if (errors.length) msg(errors[0], "err");
      else if (warnings.length) msg(`Perso actualisé. ${warnings.join(" ")}`, "err");
      else msg("Perso actualisé.", "ok");
    });
  }
});

OBR.onReady(async () => {
  $("version").textContent = `version ${BUILD}`;
  await applyTheme();
  $("add").onclick = () => withBusy($("add"), addFromLink);
  $("linkSel").onclick = () => withBusy($("linkSel"), linkSelection);
  $("link").addEventListener("keydown", (e) => e.key === "Enter" && $("add").click());
  $("refreshAll").onclick = () => withBusy($("refreshAll"), async () => {
    const { ok, errors, warnings } = await refreshAll();
    if (errors.length) msg(`${ok} perso(s) actualisé(s). Erreur : ${errors[0]}`, "err");
    else if (warnings.length) msg(`${ok} perso(s) actualisé(s). ${warnings.join(" ")}`, "err");
    else msg(`${ok} perso(s) actualisé(s).`, "ok");
  });

  if ((await OBR.player.getRole()) === "GM") {
    $("gm").hidden = false;
    const s = await getSettings();
    $("proxy").value = s.proxyUrl;
    if (!s.proxyUrl) $("gm").open = true; // premier lancement : le proxy reste à configurer
    $("autoSync").checked = s.autoSync;
    $("saveProxy").onclick = async () => { await saveSettings({ proxyUrl: $("proxy").value.trim() }); msg("Proxy enregistré.", "ok"); };
    $("autoSync").onchange = () => saveSettings({ autoSync: $("autoSync").checked });
    $("autoLight").checked = s.autoLight;
    $("autoLight").onchange = () => saveSettings({ autoLight: $("autoLight").checked });
    $("roundTokens").checked = s.roundTokens;
    $("roundTokens").onchange = () => saveSettings({ roundTokens: $("roundTokens").checked });
    $("saveToLibrary").checked = s.saveToLibrary;
    $("saveToLibrary").onchange = () => saveSettings({ saveToLibrary: $("saveToLibrary").checked });
    $("autoLinkByName").checked = s.autoLinkByName;
    $("autoLinkByName").onchange = () => saveSettings({ autoLinkByName: $("autoLinkByName").checked });
    const total = Object.keys(CONDITION_NAMES).length;
    const showConds = (meta) => {
      const n = Object.keys(meta[CONDITION_ASSETS] || {}).length;
      $("condStatus").textContent = n ? `${n}/${total} états configurés` : "Aucun état configuré";
    };
    showConds(await OBR.room.getMetadata());
    OBR.room.onMetadataChange(showConds);
    // Message affiché sous le bouton : celui du haut du panneau est hors de vue quand on a défilé jusqu'ici
    const condMsg = (text, kind = "") => { $("condMsg").textContent = text; $("condMsg").className = `msg ${kind}`; };
    $("chooseConds").onclick = () => withBusy($("chooseConds"), async () => {
      condMsg("Ouverture du sélecteur d'Owlbear…");
      let result;
      try {
        result = await chooseConditionAttachments();
      } catch (e) {
        console.error("[D&D Beyond Players] sélecteur :", e);
        return condMsg(`Owlbear refuse d'ouvrir le sélecteur : ${describeError(e)}`, "err");
      }
      const { matched, ignored, total: n } = result;
      if (!matched.length && !ignored.length) return condMsg("Aucune image choisie.");
      const missing = Object.keys(CONDITION_NAMES).length - n;
      let text = `${matched.length} état(s) reconnu(s).`;
      if (ignored.length) text += ` Ignoré(s) : ${ignored.join(", ")}.`;
      if (missing > 0) text += ` Il en manque ${missing}.`;
      condMsg(text, matched.length ? "ok" : "err");
      if (matched.length) await refreshAll(); // pose tout de suite les états actuels
    });
  }

  await renderList();
  OBR.scene.items.onChange(renderList);
  OBR.scene.onReadyChange(renderList);
  setInterval(renderList, 60000); // rafraîchit le « il y a X min »
});
