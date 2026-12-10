import { get, set, fromLink, persistent, okPass, throttled, fail } from "./_lib.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!process.env.ADMIN_PASSWORD) return res.status(503).json({ error: "عيّن المتغير ADMIN_PASSWORD في إعدادات الخادم أولًا" });
  const ip = String(req.headers["x-forwarded-for"] || (req.socket && req.socket.remoteAddress) || "").split(",")[0].trim();
  if (throttled(ip)) return res.status(429).json({ error: "محاولات كثيرة، انتظر 15 دقيقة" });
  if (!okPass(req.headers["x-admin"])) { fail(ip); return res.status(401).json({ error: "كلمة المرور خاطئة" }); }

  if (req.method === "POST") {
    let b = req.body || {};
    if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = {}; } }
    const p = {};
    if (b.link || b.server) {
      let a = fromLink(b.link || "");
      if (!a && b.server && b.user && b.pass) {
        try { a = { s: new URL(/^https?:/i.test(b.server) ? b.server : "http://" + b.server).origin, u: String(b.user), p: String(b.pass) }; } catch {}
      }
      if (!a) return res.status(400).json({ error: "حساب غير صالح: استخدم رابط get.php أو السيرفر مع المستخدم وكلمة المرور" });
      p.acc = a;
    }
    if (typeof b.tmdb === "string" && b.tmdb.trim()) p.tmdb = b.tmdb.trim();
    if (typeof b.football === "string" && b.football.trim()) p.football = b.football.trim();
    await set(p);
    return res.status(200).json({ ok: true });
  }
  const c = await get();
  return res.status(200).json({
    host: c.acc ? new URL(c.acc.s).host : "", user: c.acc ? c.acc.u.slice(0, 2) + "***" : "",
    tmdb: !!c.tmdb, football: !!c.football, persistent: persistent()
  });
}
