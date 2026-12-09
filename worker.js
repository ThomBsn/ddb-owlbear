// Petit proxy Cloudflare Worker (gratuit) pour l'extension D&D Beyond → Owlbear.
// Il ne relaie QUE deux choses :
//   ?id=123456      → le JSON public du perso sur character-service.dndbeyond.com
//   ?img=<url>      → une image hébergée par D&D Beyond (avatar du perso)
// Ce n'est pas un proxy ouvert : toute autre adresse est refusée.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Accept, Content-Type",
};

const IMG_HOSTS = ["www.dndbeyond.com", "media.dndbeyond.com", "media-waterdeep.cursecdn.com"];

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

    if (img) {
      let target;
      try { target = new URL(img); } catch { return new Response("url invalide", { status: 400, headers: CORS }); }
      if (target.protocol !== "https:" || !IMG_HOSTS.includes(target.hostname)) {
        return new Response("hôte non autorisé", { status: 403, headers: CORS });
      }
      const res = await fetch(target.toString(), { cf: { cacheTtl: 86400 } });
      return new Response(res.body, {
        status: res.status,
        headers: { ...CORS, "Content-Type": res.headers.get("Content-Type") || "image/jpeg", "Cache-Control": "max-age=86400" },
      });
    }

    return new Response("Proxy D&D Beyond → Owlbear : OK", { headers: CORS });
  },
};
