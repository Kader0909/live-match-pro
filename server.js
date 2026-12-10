// خادم مستقل: يشغّل نفس ملفات api/ بدون حدود Vercel (مثل حد 60 ثانية)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));

function findIndex() {
  for (const p of [path.join(dir, "index.html"), path.join(dir, "public", "index.html")]) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

http
  .createServer(async (req, res) => {
    const u = new URL(req.url, "http://localhost");
    req.query = Object.fromEntries(u.searchParams);
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (o) => {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(o));
    };
    res.send = (t) => res.end(t);

    if (req.method === "POST") {
      const ch = []; let n = 0;
      for await (const c of req) { n += c.length; if (n > 1e5) { res.statusCode = 413; return res.end(); } ch.push(c); }
      try { req.body = JSON.parse(Buffer.concat(ch).toString() || "{}"); } catch { req.body = {}; }
    }
    const m = u.pathname.match(/^\/api\/([a-z]+)$/);
    if (m) {
      try {
        const mod = await import(`./api/${m[1]}.js`);
        await mod.default(req, res);
      } catch (e) {
        if (!res.headersSent) res.status(e.code === "ERR_MODULE_NOT_FOUND" ? 404 : 500).json({ error: "خطأ في الخادم" });
        else res.end();
      }
      return;
    }

    if (u.pathname === "/" || u.pathname === "/index.html") {
      const f = findIndex();
      if (f) {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        return fs.createReadStream(f).pipe(res);
      }
    }
    const hm = u.pathname.match(/^\/([a-z0-9_-]+)\.html$/i);
    if (hm && fs.existsSync(path.join(dir, hm[1] + ".html"))) {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return fs.createReadStream(path.join(dir, hm[1] + ".html")).pipe(res);
    }
    res.statusCode = 404;
    res.end("Not found");
  })
  .listen(process.env.PORT || 3000, () => console.log("running on", process.env.PORT || 3000));
