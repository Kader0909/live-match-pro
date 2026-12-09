import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import channels from "./api/channels.js";
import stream from "./api/stream.js";

const dir = path.dirname(fileURLToPath(import.meta.url));
const routes = { "/api/channels": channels, "/api/stream": stream };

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

    const handler = routes[u.pathname];
    if (handler) {
      try {
        await handler(req, res);
      } catch (e) {
        if (!res.headersSent) res.status(500).json({ error: "خطأ داخلي في الخادم" });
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
    res.statusCode = 404;
    res.end("Not found");
  })
  .listen(process.env.PORT || 3000, () => console.log("running on", process.env.PORT || 3000));
