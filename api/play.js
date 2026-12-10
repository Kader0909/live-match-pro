// بث فيلم/حلقة: الخادم يبني الرابط الحقيقي ولا يكشف بيانات الحساب للزائر
import { Readable } from "node:stream";
import { get } from "./_lib.js";

export const config = { maxDuration: 60 };

const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
const MAX = +process.env.MAX_STREAMS || 3;
let active = 0;

export default async function handler(req, res) {
  const { acc } = await get();
  if (!acc) return res.status(503).json({ error: "المصدر غير مهيأ" });
  const q = req.query, ty = q.t === "series" ? "series" : "movie", id = String(q.id || ""), ext = String(q.x || "mp4");
  if (!/^\d{1,12}$/.test(id) || !/^[a-z0-9]{2,5}$/i.test(ext)) return res.status(400).json({ error: "طلب غير صالح" });
  if (active >= MAX) return res.status(429).json({ error: "busy" });

  active++;
  let done = false;
  const release = () => { if (!done) { done = true; active--; } };
  const ctl = new AbortController();
  res.on("close", () => { release(); ctl.abort(); });
  try {
    const headers = { "User-Agent": UA };
    if (req.headers.range) headers.Range = req.headers.range;
    const up = await fetch(`${acc.s}/${ty}/${encodeURIComponent(acc.u)}/${encodeURIComponent(acc.p)}/${id}.${ext}`, { signal: ctl.signal, headers });
    if (!up.ok && up.status !== 206) { release(); return res.status(up.status === 404 ? 404 : 502).json({ error: "unavailable" }); }
    res.statusCode = up.status;
    for (const k of ["content-type", "content-length", "content-range", "accept-ranges"]) {
      const v = up.headers.get(k);
      if (v) res.setHeader(k, v);
    }
    res.setHeader("Cache-Control", "private, no-store");
    if (!up.body) { release(); return res.end(); }
    Readable.fromWeb(up.body).on("error", () => res.end()).pipe(res);
  } catch {
    release();
    if (!res.headersSent) res.status(502).json({ error: "unavailable" }); else res.end();
  }
}
