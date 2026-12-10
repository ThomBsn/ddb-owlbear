import { OBR, META, refreshAll, fmt } from "./common.js";
import { ABILITIES } from "./ddb.js";
import { applyTheme } from "./theme.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
let itemId = null;

function render(c) {
  const abilities = ABILITIES.map((a) => {
    const score = c.scores[a.key];
    const m = Math.floor((score - 10) / 2);
    const s = c.saves[a.key];
    return `<div><b>${a.fr}</b>${score}<br><span style="font-size:11px">${fmt(m)}</span><div class="save ${s.proficient ? "prof" : ""}" title="Jet de sauvegarde">JS ${fmt(s.value)}</div></div>`;
  }).join("");
  const dc = c.spellDCs?.length ? c.spellDCs.map((d) => `${esc(d.className)} <b>${d.dc}</b>`).join(" · ") : null;
  document.getElementById("root").className = "";
  document.getElementById("root").innerHTML = `
    <div class="head">
      ${c.avatar ? `<img src="${esc(c.avatar)}" alt="">` : ""}
      <div style="min-width:0;flex:1">
        <div class="name" style="font-weight:600">${esc(c.name)}</div>
        <div class="sub" style="color:var(--muted);font-size:11px">${esc(c.race)} · ${esc(c.classText)}</div>
      </div>
      <button class="icon" id="refresh" title="Actualiser">↻</button>
      <a class="icon" href="${esc(c.url)}" target="_blank" title="Ouvrir sur D&D Beyond" style="text-decoration:none">↗</a>
    </div>
    <div class="big">
      <div><b>${c.hp}/${c.maxHp}${c.tempHp ? `<small> +${c.tempHp}</small>` : ""}</b><span>PV</span></div>
      <div><b>${c.ac}</b><span>CA</span></div>
      <div><b>${fmt(c.initiative)}</b><span>Init</span></div>
      <div><b>${c.speed}</b><span>Vit. (ft)</span></div>
    </div>
    <div class="grid6">${abilities}</div>
    <div class="line">Passifs : Perception <b>${c.passive.perception}</b> · Perspicacité <b>${c.passive.insight}</b> · Investigation <b>${c.passive.investigation}</b></div>
    <div class="line">Maîtrise <b>${fmt(c.prof)}</b>${c.darkvision ? ` · Vision dans le noir <b>${c.darkvision} ft</b>` : ""}${dc ? ` · DD sorts : ${dc}` : ""}</div>
    ${c.conditions?.length ? `<div class="line">États : <b>${c.conditions.map(esc).join(", ")}</b></div>` : ""}
  `;
  document.getElementById("refresh").onclick = async (e) => {
    e.target.disabled = true;
    const { errors, warnings } = await refreshAll([itemId]);
    if (errors.length || warnings.length) OBR.notification.show(errors[0] || warnings[0], errors.length ? "ERROR" : "WARNING");
    e.target.disabled = false;
  };
}

OBR.onReady(async () => {
  await applyTheme();
  const sel = await OBR.player.getSelection();
  itemId = sel?.[0];
  if (!itemId) return;
  const [item] = await OBR.scene.items.getItems([itemId]);
  if (item?.metadata[META]) render(item.metadata[META]);
  OBR.scene.items.onChange((items) => {
    const it = items.find((i) => i.id === itemId);
    if (it?.metadata[META]) render(it.metadata[META]);
  });
});
