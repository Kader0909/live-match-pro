// بث فيلم/حلقة: الخادم يبني الرابط الحقيقي ولا يكشف بيانات الحساب للزائر
import { Readable } from "node:stream";
import { get } from "./_lib.js";

export const config = { maxDuration: 60 };

const UA = "VLC/3.0.20 LibVLC/3.0.20";
const MAX = +process.env.MAX_STREAMS || 3;
let active = 0;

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

  if (active >= MAX) {
    return res.status(429).json({ error: "busy" });
  }

  active++;
  let done = false;
  const release = () => {
    if (!done) {
      done = true;
      active--;
    }
  };

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  res.on("close", () => {
    clearTimeout(timer);
    release();
    ctl.abort();
  });

  try {
    const baseUrl = String(acc.s).replace(/\/+$/, "");
    const targetUrl = `${baseUrl}/${ty}/${encodeURIComponent(acc.u)}/${encodeURIComponent(acc.p)}/${id}.${ext}`;

    const headers = {
      "User-Agent": UA,
      "Accept": "*/*",
      "Connection": "keep-alive"
    };
    if (req.headers.range) headers.Range = req.headers.range;

    const up = await fetch(targetUrl, {
      method: req.method === "HEAD" ? "HEAD" : "GET",
      signal: ctl.signal,
      headers,
      redirect: "follow"
    });

    clearTimeout(timer);

    if (!up.ok && up.status !== 206) {
      release();
      const status = up.status === 404 ? 404 : 502;
      return res.status(status).json({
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
      release();
      return res.end();
    }

    const nodeStream = Readable.fromWeb(up.body);
    nodeStream.on("end", release);
    nodeStream.on("error", () => {
      release();
      if (!res.writableEnded) res.end();
    });
    nodeStream.pipe(res);
  } catch (err) {
    clearTimeout(timer);
    release();
    if (!res.headersSent) {
      res.status(502).json({
        error: "unavailable",
        reason: err?.name === "AbortError" ? "timeout" : "fetch_failed"
      });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}
