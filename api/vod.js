import { get } from "./_lib.js";
// واجهة المكتبة: تقرأ كتالوج الأفلام والمسلسلات من Xtream (player_api) وتخزنه مؤقتًا
const cache = new Map(), tcache = new Map();
const BLOCK = /^(localhost|.*\.local|\[.*|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|0\..*)$/i;
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
const TTL = 30 * 60 * 1000;

async function xt(a, action, extra = "") {
  const r = await fetch(
    `${a.s}/player_api.php?username=${encodeURIComponent(a.u)}&password=${encodeURIComponent(a.p)}&action=${action}${extra}`,
    { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(45000) }
  );
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
const year = (n, d) => (String(d || "").match(/\d{4}/) || [])[0] || (String(n).match(/\((\d{4})\)/) || [])[1] || "";

async function catalog(a, t) {
  const k = a.s + "|" + a.u, e = cache.get(k) || {};
  if (e[t] && Date.now() - e[t].at < TTL) return e[t].d;
  const raw = await xt(a, t === "vod" ? "get_vod_streams" : "get_series");
  if (!Array.isArray(raw)) throw new Error("استجابة غير صالحة، تحقق من الحساب");
  const d = raw.map((x) =>
    t === "vod"
      ? { id: x.stream_id, n: String(x.name || ""), i: x.stream_icon || "", r: +x.rating || 0, c: String(x.category_id), x: x.container_extension || "mp4", a: +x.added || 0, y: year(x.name) }
      : { id: x.series_id, n: String(x.name || ""), i: x.cover || "", r: +x.rating || 0, c: String(x.category_id), a: +x.last_modified || 0, y: year(x.name, x.releaseDate || x.release_date) }
  );
  cache.delete(k);
  cache.set(k, { ...e, [t]: { at: Date.now(), d } });
  if (cache.size > 4) cache.delete(cache.keys().next().value);
  return d;
}
const first = (v) => [].concat(v || [])[0] || "";

export default async function handler(req, res) {
    if (req.method === "OPTIONS") return res.status(200).end();
  const q = req.query;
  const { acc: a, tmdb } = await get();
  if (!a) return res.status(503).json({ error: "المكتبة غير مهيأة بعد" });
  const t = q.t === "series" ? "series" : "vod";
  try {
    if (q.a === "tmdb") {
      if (!tmdb) return res.status(200).json({});
      const ty = t === "vod" ? "movie" : "tv", lc = { ar: "ar", fr: "fr-FR", en: "en-US" }[q.l] || "en-US";
      const url = `https://api.themoviedb.org/3/search/${ty}?api_key=${encodeURIComponent(tmdb)}&language=${lc}&query=${encodeURIComponent(String(q.q || "").slice(0, 120))}` +
        (/^\d{4}$/.test(q.y || "") ? (ty === "movie" ? "&year=" : "&first_air_date_year=") + q.y : "");
      let m = tcache.get(url);
      if (!m) {
        const d = await (await fetch(url, { signal: AbortSignal.timeout(10000) })).json();
        const r = (d.results || [])[0];
        m = r ? { overview: r.overview || "", bg: r.backdrop_path ? "https://image.tmdb.org/t/p/w780" + r.backdrop_path : "" } : {};
        if (tcache.size > 500) tcache.clear();
        tcache.set(url, m);
      }
      return res.status(200).json(m);
    }
    if (q.a === "cats") {
      const [v, s] = await Promise.all([xt(a, "get_vod_categories"), xt(a, "get_series_categories")]);
      const m = (l) => (Array.isArray(l) ? l : []).map((x) => ({ id: String(x.category_id), n: x.category_name }));
      return res.status(200).json({ vod: m(v), series: m(s) });
    }
    if (q.a === "list") {
      let d = await catalog(a, t);
      const s = String(q.q || "").trim().toLowerCase();
      if (q.cat) d = d.filter((x) => x.c === String(q.cat));
      if (s) d = d.filter((x) => x.n.toLowerCase().includes(s));
      const by = q.sort === "rating" ? (x, y) => y.r - x.r : q.sort === "name" ? (x, y) => x.n.localeCompare(y.n) : (x, y) => y.a - x.a;
      d = [...d].sort(by);
      const off = Math.max(0, +q.offset || 0), lim = Math.min(+q.limit || 40, 100);
      return res.status(200).json({ total: d.length, items: d.slice(off, off + lim) });
    }
    if (q.a === "info") {
      const id = encodeURIComponent(String(q.id || ""));
      if (t === "vod") {
        const d = await xt(a, "get_vod_info", "&vod_id=" + id), i = d.info || {}, m = d.movie_data || {};
        return res.status(200).json({
          plot: i.plot || i.description || "", cast: i.cast || i.actors || "", genre: i.genre || "", dur: i.duration || "",
          rate: i.rating || "", date: i.releasedate || i.release_date || "", bg: first(i.backdrop_path), poster: i.movie_image || i.cover_big || "",
          trailer: i.youtube_trailer || "", ext: m.container_extension || "mp4"
        });
      }
      const d = await xt(a, "get_series_info", "&series_id=" + id), i = d.info || {}, eps = {};
      for (const [sn, l] of Object.entries(d.episodes || {})) {
        eps[sn] = (l || []).map((e) => ({ id: e.id, n: e.episode_num, t: e.title || "", x: e.container_extension || "mp4", d: (e.info && e.info.duration) || "" }));
      }
      return res.status(200).json({
        plot: i.plot || "", cast: i.cast || "", genre: i.genre || "", rate: i.rating || "", date: i.releaseDate || i.release_date || "",
        bg: first(i.backdrop_path), poster: i.cover || "", trailer: i.youtube_trailer || "", eps
      });
    }
    return res.status(400).json({ error: "طلب غير معروف" });
  } catch (e) {
    return res.status(502).json({ error: e.message || "فشل الاتصال بالمزوّد" });
  }
}
