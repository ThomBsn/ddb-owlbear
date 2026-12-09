// Petit proxy Cloudflare Worker (gratuit) pour l'extension D&D Beyond → Owlbear.
// Il ne relaie QUE ceci :
//   ?id=123456      → le JSON public du perso sur character-service.dndbeyond.com
//   ?img=<url>      → une image hébergée par D&D Beyond (avatar du perso)
//   ?token=<url>    → la même image découpée en jeton rond (SVG)
// Ce n'est pas un proxy ouvert : toute autre adresse est refusée.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Accept, Content-Type",
};

const IMG_HOSTS = ["www.dndbeyond.com", "media.dndbeyond.com", "media-waterdeep.cursecdn.com"];

/** Vérifie qu'une adresse d'image est bien hébergée par D&D Beyond. Renvoie l'URL, ou une Response d'erreur. */
function allowedImage(raw) {
  let target;
  try { target = new URL(raw); } catch { return new Response("url invalide", { status: 400, headers: CORS }); }
  if (target.protocol !== "https:" || !IMG_HOSTS.includes(target.hostname)) {
    return new Response("hôte non autorisé", { status: 403, headers: CORS });
  }
  return target;
}

/** Avatar découpé en disque avec un liseré, en SVG (l'image est intégrée, aucune ressource externe). */
function roundTokenSvg(type, buffer) {
  const bytes = new Uint8Array(buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const href = `data:${type};base64,${btoa(bin)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="512" height="512" viewBox="0 0 512 512">
<defs><clipPath id="c"><circle cx="256" cy="256" r="250"/></clipPath></defs>
<image href="${href}" xlink:href="${href}" x="0" y="0" width="512" height="512" preserveAspectRatio="xMidYMid slice" clip-path="url(#c)"/>
<circle cx="256" cy="256" r="246" fill="none" stroke="#1c1c22" stroke-width="12"/>
<circle cx="256" cy="256" r="240" fill="none" stroke="#e9e3d3" stroke-width="5"/>
</svg>`;
}

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    const url = new URL(request.url);
    const id = url.searchParams.get("id");
    const img = url.searchParams.get("img");

    if (id) {
      if (!/^\d+$/.test(id)) return new Response("id invalide", { status: 400, headers: CORS });
      const res = await fetch(`https://character-service.dndbeyond.com/character/v5/character/${id}`, {
        headers: { Accept: "application/json", "User-Agent": "ddb-owlbear-proxy" },
        cf: { cacheTtl: 5 },
      });
      return new Response(res.body, {
        status: res.status,
        headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "max-age=5" },
      });
    }

    const token = url.searchParams.get("token");
    if (token) {
      const target = allowedImage(token);
      if (target instanceof Response) return target;
      const res = await fetch(target.toString(), { cf: { cacheTtl: 86400 } });
      if (!res.ok) return new Response("image introuvable", { status: res.status, headers: CORS });
      const type = res.headers.get("Content-Type") || "image/jpeg";
      if (!type.startsWith("image/")) return new Response("pas une image", { status: 415, headers: CORS });
      return new Response(roundTokenSvg(type, await res.arrayBuffer()), {
        headers: { ...CORS, "Content-Type": "image/svg+xml", "Cache-Control": "max-age=86400" },
      });
    }

    if (img) {
      const target = allowedImage(img);
      if (target instanceof Response) return target;
      const res = await fetch(target.toString(), { cf: { cacheTtl: 86400 } });
      return new Response(res.body, {
        status: res.status,
        headers: { ...CORS, "Content-Type": res.headers.get("Content-Type") || "image/jpeg", "Cache-Control": "max-age=86400" },
      });
    }

    return new Response("Proxy D&D Beyond → Owlbear : OK", { headers: CORS });
  },
};
