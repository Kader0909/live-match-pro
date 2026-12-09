// جلب مباريات اليوم من API-Football مع تخزين مؤقت لحماية الحد اليومي (100 طلب)
const cache = new Map();
const used = { d: "", n: 0 };
const LIVE = ["1H", "2H", "ET", "BT", "P", "LIVE", "HT"];

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-football-key");
  if (req.method === "OPTIONS") return res.status(200).end();

  const key = String(req.headers["x-football-key"] || process.env.API_FOOTBALL_KEY || "").trim();
  if (!/^[A-Za-z0-9]{16,64}$/.test(key)) {
    return res.status(400).json({ error: "أضف مفتاح API-Football من زر الإعدادات ⚙" });
  }
  const q = String(req.query.tz || "");
  const tz = /^[A-Za-z_]+(\/[A-Za-z_+\-0-9]+){0,2}$/.test(q) ? q : "Africa/Algiers";
  let date;
  try {
    date = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  } catch {
    return res.status(400).json({ error: "منطقة زمنية غير صالحة" });
  }

  const ck = tz + "|" + date;
  const hit = cache.get(ck);
  if (hit && Date.now() - hit.at < hit.ttl) return res.status(200).json(hit.body);

  const day = new Date().toISOString().slice(0, 10);
  if (used.d !== day) { used.d = day; used.n = 0; }
  const fail = (msg, code = 502) =>
    hit ? res.status(200).json({ ...hit.body, stale: true }) : res.status(code).json({ error: msg });
  if (used.n >= 95) return fail("استُهلك الحد اليومي لمفتاح API-Football");

  try {
    used.n++;
    const r = await fetch(
      `https://v3.football.api-sports.io/fixtures?date=${date}&timezone=${encodeURIComponent(tz)}`,
      { headers: { "x-apisports-key": key } }
    );
    const d = await r.json();
    const errs = Array.isArray(d.errors) ? d.errors : Object.values(d.errors || {});
    if (!r.ok || errs.length) return fail("API-Football: " + (errs.join(", ") || "HTTP " + r.status));

    const matches = (d.response || []).map((x) => ({
      id: x.fixture.id, ts: x.fixture.timestamp, st: x.fixture.status.short, el: x.fixture.status.elapsed,
      lg: x.league.name, co: x.league.country,
      h: x.teams.home.name, a: x.teams.away.name, hl: x.teams.home.logo, al: x.teams.away.logo,
      hg: x.goals.home, ag: x.goals.away
    }));
    const body = { fetchedAt: Date.now(), matches };
    const live = matches.some((m) => LIVE.includes(m.st));
    cache.set(ck, { at: Date.now(), ttl: live ? 6 * 60000 : 30 * 60000, body });
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json(body);
  } catch {
    return fail("تعذر الاتصال بـ API-Football");
  }
}
