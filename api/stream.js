import { Readable } from "node:stream";

export const config = { maxDuration: 60 };

const PROXY = "/api/stream?url=";

const MIME_BY_EXT = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  ogg: "video/ogg",
  m3u8: "application/vnd.apple.mpegurl",
  ts: "video/mp2t",
  mkv: "video/x-matroska",
};

function isBlocked(u) {
  const h = u.hostname.toLowerCase();
  return (
    h === "localhost" ||
    h.endsWith(".local") ||
    /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(h) ||
    h === "::1" ||
    h.startsWith("[")
  );
}

function wrap(abs) {
  return PROXY + encodeURIComponent(abs);
}

function rewritePlaylist(text, base) {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith("#")) {
        return line.replace(/URI="([^"]+)"/g, (_, p) => {
          try {
            return `URI="${wrap(new URL(p, base).href)}"`;
          } catch {
            return `URI="${p}"`;
          }
        });
      }
      try {
        return wrap(new URL(t, base).href);
      } catch {
        return line;
      }
    })
    .join("\n");
}

function detectContentType(upstreamType, finalUrl) {
  if (upstreamType && !/application\/octet-stream/i.test(upstreamType)) {
    return upstreamType;
  }
  try {
    const ext = new URL(finalUrl).pathname.split(".").pop()?.toLowerCase() || "";
    if (MIME_BY_EXT[ext]) return MIME_BY_EXT[ext];
  } catch {}
  return upstreamType || "application/octet-stream";
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Range, Content-Type");
  res.setHeader(
    "Access-Control-Expose-Headers",
    "Content-Length, Content-Range, Accept-Ranges, X-Upstream-Status, X-Upstream-Type"
  );
  if (req.method === "OPTIONS") return res.status(200).end();

  let target;
  try {
    target = new URL(String(req.query.url || ""));
  } catch {
    return res.status(400).json({ error: "رابط غير صالح" });
  }
  if (!["http:", "https:"].includes(target.protocol) || isBlocked(target)) {
    return res.status(400).json({ error: "رابط غير مسموح" });
  }

  const allowed = process.env.IPTV_ALLOWED_HOST;
  if (allowed && target.hostname !== allowed) {
    return res.status(403).json({ error: "هذا السيرفر غير مسموح" });
  }

  const controller = new AbortController();
  req.on("close", () => controller.abort());

  try {
    const headers = {
      "User-Agent":
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      Accept: "*/*",
    };
    if (req.headers.range) headers.Range = req.headers.range;

    const upstream = await fetch(target.href, {
      signal: controller.signal,
      headers,
      redirect: "follow",
    });

    if (!upstream.ok && upstream.status !== 206) {
      return res
        .status(upstream.status)
        .json({ error: `خطأ من السيرفر (HTTP ${upstream.status})` });
    }

    const rawType = upstream.headers.get("content-type") || "";
    const finalUrl = upstream.url || target.href;
    const isPlaylist =
      /mpegurl/i.test(rawType) ||
      /\.m3u8(\?|$)/i.test(new URL(finalUrl).pathname + new URL(finalUrl).search);

    if (isPlaylist) {
      const body = await upstream.text();
      res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).send(rewritePlaylist(body, finalUrl));
    }

    const finalType = detectContentType(rawType, finalUrl);
    res.setHeader("X-Upstream-Status", String(upstream.status));
    res.setHeader("X-Upstream-Type", rawType || "none");
    res.status(upstream.status);
    res.setHeader("Content-Type", finalType);
    for (const h of ["content-length", "content-range", "accept-ranges"]) {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    }
    res.setHeader("Cache-Control", "no-store");

    if (!upstream.body) return res.end();
    Readable.fromWeb(upstream.body).on("error", () => res.end()).pipe(res);
  } catch (err) {
    if (!res.headersSent) {
      res.status(502).json({ error: "فشل الاتصال بسيرفر البث" });
    } else {
      res.end();
    }
  }
}
