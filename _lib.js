// إعدادات الخادم السرية (المصدر، المفاتيح) + حماية لوحة الإدارة. الملف لا يُعرض كمسار عام.
import fs from "node:fs";
import crypto from "node:crypto";

const RU = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const RT = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const FILE = process.env.CONFIG_FILE || "/tmp/iptv-config.json";
let mem = null;
let at = 0;

export const persistent = () => !!(RU && RT);

export function fromLink(l) {
  try {
    const raw = String(l ?? "").trim();
    if (!/^https?:\/\//i.test(raw)) return null;
    const u = new URL(raw);
    const us = u.searchParams.get("username") || u.searchParams.get("user");
    const pw = u.searchParams.get("password") || u.searchParams.get("pass");
    if (us && pw) {
      const basePath = u.pathname
        .replace(/\/(get\.php|player_api\.php|enigma2\.php)$/i, "")
        .replace(/\/+$/, "");
      return {
        s: `${u.origin}${basePath}`,
        u: us,
        p: pw
      };
    }
  } catch {}
  return null;
}

async function read() {
  if (persistent()) {
    const r = await fetch(`${RU}/get/iptvcfg`, {
      headers: { Authorization: "Bearer " + RT }
    });
    const d = await r.json();
    return d.result ? JSON.parse(d.result) : {};
  }
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    return {};
  }
}

export async function get() {
  if (!mem || Date.now() - at > 60000) {
    try {
      mem = await read();
    } catch {
      mem = mem || {};
    }
    at = Date.now();
  }
  const envAcc = fromLink(process.env.IPTV_M3U_URL || "");
  return {
    acc: envAcc || mem.acc || null,
    tmdb: process.env.TMDB_KEY || mem.tmdb || "",
    football: process.env.API_FOOTBALL_KEY || mem.football || ""
  };
}

export async function set(p) {
  const cur = { ...(mem || (await read().catch(() => ({})))), ...p };
  if (persistent()) {
    await fetch(RU, {
      method: "POST",
      headers: { Authorization: "Bearer " + RT },
      body: JSON.stringify(["SET", "iptvcfg", JSON.stringify(cur)])
    });
  } else {
    try {
      fs.writeFileSync(FILE, JSON.stringify(cur));
    } catch {}
  }
  mem = cur;
  at = Date.now();
}

const h = (x) => crypto.createHash("sha256").update(String(x ?? "")).digest();

export const okPass = (g) => {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || g == null) return false;
  const a = h(String(g));
  const b = h(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const fails = new Map();

export function throttled(ip) {
  const n = fails.get(ip) || { c: 0, t: Date.now() };
  if (Date.now() - n.t > 900000) {
    n.c = 0;
    n.t = Date.now();
  }
  fails.set(ip, n);
  return n.c >= 10;
}

export const fail = (ip) => {
  const n = fails.get(ip);
  if (n) n.c++;
};
