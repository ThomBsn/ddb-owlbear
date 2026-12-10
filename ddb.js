// Lecture d'une fiche D&D Beyond (JSON v5 du character-service) et calcul des stats utiles en jeu.
// D&D Beyond n'a pas d'API officielle : ce calcul est une approximation fidèle pour la grande
// majorité des persos, mais certains cas exotiques (objets maison, capacités rares) peuvent différer.

export const ABILITIES = [
  { id: 1, key: "str", name: "strength", fr: "FOR" },
  { id: 2, key: "dex", name: "dexterity", fr: "DEX" },
  { id: 3, key: "con", name: "constitution", fr: "CON" },
  { id: 4, key: "int", name: "intelligence", fr: "INT" },
  { id: 5, key: "wis", name: "wisdom", fr: "SAG" },
  { id: 6, key: "cha", name: "charisma", fr: "CHA" },
];

const CONDITIONS_FR = {
  1: "Aveuglé", 2: "Charmé", 3: "Assourdi", 4: "Épuisement", 5: "Effrayé",
  6: "Agrippé", 7: "Neutralisé", 8: "Invisible", 9: "Paralysé", 10: "Pétrifié",
  11: "Empoisonné", 12: "À terre", 13: "Entravé", 14: "Étourdi", 15: "Inconscient",
};

// États D&D Beyond (id) → clé d'état utilisée pour les attachments (voir CONDITION_NAMES dans common.js)
const CONDITIONS_EN = {
  1: "Blinded", 2: "Charmed", 3: "Deafened", 4: "Exhausted", 5: "Frightened",
  6: "Grappled", 7: "Incapacitated", 8: "Invisible", 9: "Paralyzed", 10: "Petrified",
  11: "Poisoned", 12: "Prone", 13: "Restrained", 14: "Stunned", 15: "Unconscious",
};

/** Extrait l'ID numérique d'un lien D&D Beyond (ou d'un ID collé tel quel). */
export function parseCharacterId(input) {
  if (!input) return null;
  const s = String(input).trim();
  if (/^\d{4,}$/.test(s)) return s;
  const m = s.match(/characters\/(\d+)/) || s.match(/character\/v\d+\/character\/(\d+)/);
  return m ? m[1] : null;
}

const mod = (score) => Math.floor((score - 10) / 2);
const sum = (arr) => arr.reduce((a, b) => a + b, 0);

/** Rassemble les modificateurs actifs (les objets ne comptent que s'ils sont équipés / harmonisés). */
function activeModifiers(data) {
  const groups = data.modifiers || {};
  const inventory = data.inventory || [];
  const activeItemIds = new Set(
    inventory
      .filter((it) => it.equipped && (!it.definition?.canAttune || it.isAttuned))
      .map((it) => it.definition?.id)
  );
  const out = [];
  for (const [source, list] of Object.entries(groups)) {
    for (const m of list || []) {
      if (source === "item" && !activeItemIds.has(m.componentId)) continue;
      out.push(m);
    }
  }
  return out;
}

function modValue(m, abilityMods, prof) {
  if (typeof m.value === "number") return m.value;
  if (typeof m.fixedValue === "number") return m.fixedValue;
  if (m.statId && abilityMods[m.statId] !== undefined) return abilityMods[m.statId];
  if (m.subType && m.subType.includes("proficiency")) return prof;
  return 0;
}

export function computeCharacter(raw) {
  const data = raw?.data ?? raw;
  if (!data || !data.name) throw new Error("JSON D&D Beyond non reconnu.");

  const mods = activeModifiers(data);
  const find = (type, subType) => mods.filter((m) => m.type === type && m.subType === subType);
  const has = (type, subType) => find(type, subType).length > 0;

  // Niveau et bonus de maîtrise
  const classes = data.classes || [];
  const level = Math.max(1, sum(classes.map((c) => c.level || 0)));
  const prof = Math.ceil(level / 4) + 1;

  // Caractéristiques
  const scores = {};
  const abilityMods = {};
  for (const a of ABILITIES) {
    const base = (data.stats || []).find((s) => s.id === a.id)?.value ?? 10;
    const bonus = (data.bonusStats || []).find((s) => s.id === a.id)?.value ?? 0;
    const override = (data.overrideStats || []).find((s) => s.id === a.id)?.value;
    let score = base + bonus + sum(find("bonus", `${a.name}-score`).map((m) => m.value || 0));
    for (const m of find("set", `${a.name}-score`)) score = Math.max(score, m.value || 0);
    if (typeof override === "number" && override > 0) score = override;
    scores[a.key] = score;
    abilityMods[a.id] = mod(score);
  }
  const am = (key) => mod(scores[key]);

  // Points de vie
  const conMod = am("con");
  let maxHp;
  if (typeof data.overrideHitPoints === "number" && data.overrideHitPoints > 0) {
    maxHp = data.overrideHitPoints;
  } else {
    const perLevel = sum(find("bonus", "hit-points-per-level").map((m) => modValue(m, abilityMods, prof)));
    const flat = sum(find("bonus", "hit-points").map((m) => modValue(m, abilityMods, prof)));
    maxHp = (data.baseHitPoints || 0) + (data.bonusHitPoints || 0) + (conMod + perLevel) * level + flat;
  }
  const hp = Math.max(0, maxHp - (data.removedHitPoints || 0));
  const tempHp = data.temporaryHitPoints || 0;

  // Classe d'armure
  const ac = computeAC(data, mods, abilityMods, scores, prof);

  // Jets de sauvegarde
  const allSaveBonus = sum(find("bonus", "saving-throws").map((m) => modValue(m, abilityMods, prof)));
  const saves = {};
  for (const a of ABILITIES) {
    const proficient = has("proficiency", `${a.name}-saving-throws`);
    const extra = sum(find("bonus", `${a.name}-saving-throws`).map((m) => modValue(m, abilityMods, prof)));
    saves[a.key] = { value: am(a.key) + (proficient ? prof : 0) + allSaveBonus + extra, proficient };
  }

  // Compétences utiles au MJ (passifs)
  const jack = has("half-proficiency", "ability-checks");
  const allChecks = sum(find("bonus", "ability-checks").map((m) => modValue(m, abilityMods, prof)));
  const skill = (subType, abilityKey) => {
    let p = 0;
    if (has("expertise", subType)) p = prof * 2;
    else if (has("proficiency", subType)) p = prof;
    else if (jack || has("half-proficiency", subType)) p = Math.floor(prof / 2);
    return am(abilityKey) + p + allChecks + sum(find("bonus", subType).map((m) => modValue(m, abilityMods, prof)));
  };
  const passive = {
    perception: 10 + skill("perception", "wis") + sum(find("bonus", "passive-perception").map((m) => m.value || 0)),
    insight: 10 + skill("insight", "wis") + sum(find("bonus", "passive-insight").map((m) => m.value || 0)),
    investigation: 10 + skill("investigation", "int") + sum(find("bonus", "passive-investigation").map((m) => m.value || 0)),
  };

  // Initiative
  let initiative = am("dex") + allChecks + sum(find("bonus", "initiative").map((m) => modValue(m, abilityMods, prof)));
  if (has("proficiency", "initiative")) initiative += prof;
  else if (jack) initiative += Math.floor(prof / 2);

  // Vitesse
  let speed = data.race?.weightSpeeds?.normal?.walk ?? 30;
  for (const m of find("set", "innate-speed-walking")) speed = Math.max(speed, m.value || 0);
  speed += sum(find("bonus", "speed").map((m) => m.value || 0));
  speed += sum(find("bonus", "speed-walking").map((m) => m.value || 0));
  // Déplacement sans armure (moine) : seulement sans armure ni bouclier
  const wearsArmorOrShield = (data.inventory || []).some(
    (it) => it.equipped && it.definition?.filterType === "Armor" && [1, 2, 3, 4].includes(it.definition.armorTypeId)
  );
  if (!wearsArmorOrShield) speed += sum(find("bonus", "unarmored-movement").map((m) => m.value || 0));

  // Vision dans le noir
  const dv = [...find("set-base", "darkvision"), ...find("sense", "darkvision")].map((m) => m.value || 0);
  const darkvision = dv.length ? Math.max(...dv) : 0;

  // DD des sorts (par classe lanceuse)
  const spellDCs = [];
  for (const c of classes) {
    const abilityId = c.definition?.spellCastingAbilityId || c.subclassDefinition?.spellCastingAbilityId;
    if (!abilityId) continue;
    const dc = 8 + prof + (abilityMods[abilityId] ?? 0) + sum(find("bonus", "spell-save-dc").map((m) => m.value || 0));
    spellDCs.push({ className: c.definition?.name, dc });
  }

  const conditions = (data.conditions || []).map((c) =>
    c.id === 4 ? `Épuisement ${c.level || 1}` : CONDITIONS_FR[c.id] || `État ${c.id}`
  );
  // Clés d'états pour les attachments posés sur le jeton (sans le niveau d'épuisement)
  const conditionKeys = [...new Set((data.conditions || []).map((c) => CONDITIONS_EN[c.id]).filter(Boolean))];

  const classText = classes
    .map((c) => `${c.definition?.name ?? "?"}${c.subclassDefinition?.name ? ` (${c.subclassDefinition.name})` : ""} ${c.level}`)
    .join(" / ");

  let avatar = data.decorations?.avatarUrl || data.avatarUrl || null;
  if (avatar) avatar = avatar.split("?")[0];

  return {
    id: String(data.id),
    url: `https://www.dndbeyond.com/characters/${data.id}`,
    name: data.name,
    race: data.race?.fullName || data.race?.baseName || "",
    sizeId: data.race?.sizeId ?? 4,
    classText,
    level,
    prof,
    maxHp,
    hp,
    tempHp,
    ac,
    initiative,
    speed,
    darkvision,
    scores,
    saves,
    passive,
    spellDCs,
    conditions,
    conditionKeys,
    avatar,
    updatedAt: Date.now(),
  };
}

function computeAC(data, mods, abilityMods, scores, prof) {
  const dex = mod(scores.dex);
  const find = (type, subType) => mods.filter((m) => m.type === type && m.subType === subType);
  const values = data.characterValues || [];
  const override = values.find((v) => v.typeId === 1 && typeof v.value === "number");
  if (override) return override.value;

  const equipped = (data.inventory || []).filter((it) => it.equipped && it.definition?.filterType === "Armor");
  const armor = equipped.find((it) => [1, 2, 3].includes(it.definition.armorTypeId));
  const shield = equipped.find((it) => it.definition.armorTypeId === 4);

  let ac;
  if (armor) {
    const base = armor.definition.armorClass || 10;
    const type = armor.definition.armorTypeId;
    const medMax = Math.max(2, ...find("set", "ac-max-dex-modifier").map((m) => m.value || 0));
    ac = type === 1 ? base + dex : type === 2 ? base + Math.min(dex, medMax) : base;
    ac += mods.filter((m) => m.type === "bonus" && m.subType === "armored-armor-class").reduce((a, m) => a + (m.value || 0), 0);
  } else {
    ac = 10 + dex;
    // Défense sans armure (barbare CON, moine SAG, résilience draconique, etc.) : on garde la meilleure
    let best = 0;
    for (const m of find("set", "unarmored-armor-class")) {
      let v = 0;
      if (m.statId && abilityMods[m.statId] !== undefined) v += abilityMods[m.statId];
      if (typeof m.value === "number") v += m.value;
      best = Math.max(best, v);
    }
    ac += best;
    ac += mods.filter((m) => m.type === "bonus" && m.subType === "unarmored-armor-class").reduce((a, m) => a + (m.value || 0), 0);
  }
  if (shield) ac += shield.definition.armorClass || 2;
  ac += mods.filter((m) => m.type === "bonus" && m.subType === "armor-class").reduce((a, m) => a + (m.value || 0), 0);
  ac += values.filter((v) => (v.typeId === 2 || v.typeId === 3) && typeof v.value === "number").reduce((a, v) => a + v.value, 0);
  return ac;
}

/** Récupère le JSON d'un perso public : d'abord en direct, puis via le proxy configuré. */
export async function fetchCharacterJson(id, proxyUrl) {
  const direct = `https://character-service.dndbeyond.com/character/v5/character/${id}`;
  const attempts = [];
  if (proxyUrl) {
    const p = proxyUrl.includes("{id}") ? proxyUrl.replace("{id}", id) : `${proxyUrl.replace(/\/$/, "")}/?id=${id}`;
    attempts.push(p);
  }
  attempts.push(direct);
  // Une réponse de D&D Beyond (perso privé, introuvable…) est définitive : on la remonte telle quelle.
  // Seule une erreur réseau / CORS (TypeError) fait passer à la tentative suivante.
  let networkError = false;
  for (const url of attempts) {
    let res;
    try {
      res = await fetch(url, { headers: { Accept: "application/json" } });
    } catch {
      networkError = true;
      continue;
    }
    if (res.status === 403 || res.status === 404) {
      throw new Error("Perso introuvable ou privé. Mets sa confidentialité sur « Public » dans D&D Beyond.");
    }
    if (!res.ok) throw new Error(`D&D Beyond a répondu ${res.status}.`);
    let json;
    try {
      json = await res.json();
    } catch {
      throw new Error("Réponse illisible. Vérifie l'adresse du proxy dans les réglages.");
    }
    if (json && json.success === false) {
      throw new Error("Perso privé. Mets sa confidentialité sur « Public » dans D&D Beyond.");
    }
    return json;
  }
  if (networkError) {
    throw new Error(
      proxyUrl
        ? "Impossible de joindre le proxy ni D&D Beyond. Vérifie l'adresse du proxy dans les réglages."
        : "Le navigateur bloque l'accès direct à D&D Beyond. Configure le proxy dans les réglages (voir le README)."
    );
  }
  throw new Error("Impossible de récupérer le perso.");
}
