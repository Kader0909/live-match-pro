// بث فيلم/حلقة: الخادم يبني الرابط الحقيقي ولا يكشف بيانات الحساب للزائر
import { Readable } from "node:stream";
import { get } from "./_lib.js";

export const config = { maxDuration: 60 };

const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";

export default async function handler(req, res) {
  const { acc } = await get();
  if (!acc || !acc.s || !acc.u || !acc.p) {
    return res.status(503).json({ error: "المصدر غير مهيأ" });
  }

  const q = req.query || {};
  const ty = q.t === "series" ? "series" : "movie";
  const id = String(q.id || "").trim();
  const ext = String(q.x || "mp4").trim().toLowerCase();

  if (!/^\d{1,12}$/.test(id) || !/^[a-z0-9]{2,5}$/.test(ext)) {
    return res.status(400).json({ error: "طلب غير صالح" });
  }

  const ctl = new AbortController();
  const finish = () => {
    ctl.abort();
  };
  res.on("close", finish);

  try {
    const baseUrl = String(acc.s).replace(/\/+$/, "");
    const targetUrl = `${baseUrl}/${ty}/${encodeURIComponent(acc.u)}/${encodeURIComponent(acc.p)}/${id}.${ext}`;

    const headers = { "User-Agent": UA };
    if (req.headers.range) headers.Range = req.headers.range;

    const up = await fetch(targetUrl, {
      method: req.method === "HEAD" ? "HEAD" : "GET",
      signal: ctl.signal,
      headers,
      redirect: "follow"
    });

    if (!up.ok && up.status !== 206) {
      return res.status(up.status === 404 ? 404 : 502).json({
        error: "unavailable",
        upstreamStatus: up.status
      });
    }

    res.statusCode = up.status;
    for (const k of ["content-type", "content-length", "content-range", "accept-ranges"]) {
      const val = up.headers.get(k);
      if (val) res.setHeader(k, val);
    }
    res.setHeader("Cache-Control", "private, no-store");

    if (req.method === "HEAD" || !up.body) {
      return res.end();
    }

    Readable.fromWeb(up.body)
      .on("error", () => {
        if (!res.writableEnded) res.end();
      })
      .pipe(res);
  } catch {
    if (!res.headersSent) {
      res.status(502).json({ error: "unavailable" });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}
