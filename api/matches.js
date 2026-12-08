export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-apisports-key");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const now = new Date();
  const fallbackDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;

  const rawDate = typeof req.query?.date === "string" ? req.query.date.trim() : "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : fallbackDate;

  const headerKey =
    typeof req.headers["x-apisports-key"] === "string" ? req.headers["x-apisports-key"].trim() : "";
  const apiKey = headerKey || (process.env.API_FOOTBALL_KEY || "").trim();

  if (!apiKey) {
    return res.status(200).json({
      date,
      matches: [],
      requiresKey: true,
      message: "أضف مفتاح API-Football لتفعيل الجلب التلقائي."
    });
  }

  try {
    const endpoint = `https://v3.football.api-sports.io/fixtures?date=${encodeURIComponent(date)}`;
    const response = await fetch(endpoint, {
      method: "GET",
      headers: {
        "x-apisports-key": apiKey
      }
    });

    if (!response.ok) {
      return res.status(response.status).json({
        date,
        matches: [],
        error: `API-Football responded with status ${response.status}`
      });
    }

    const payload = await response.json();
    const fixtures = Array.isArray(payload?.response) ? payload.response : [];

    const matches = fixtures.map((fx, idx) => {
      const shortCode = String(fx.fixture?.status?.short || "").toUpperCase();
      let status = "upcoming";
      if (["1H", "2H", "HT", "ET", "P", "LIVE", "BT"].includes(shortCode)) {
        status = "live";
      } else if (["FT", "AET", "PEN", "PST", "CANC", "ABD", "AWD", "WO"].includes(shortCode)) {
        status = "ended";
      }

      const homeGoals = fx.goals?.home;
      const awayGoals = fx.goals?.away;
      const hasScore = typeof homeGoals === "number" && typeof awayGoals === "number";
      const scoreStr = hasScore ? `${homeGoals} - ${awayGoals}` : "";

      let localTime = "--:--";
      if (fx.fixture?.date) {
        const dt = new Date(fx.fixture.date);
        if (!Number.isNaN(dt.getTime())) {
          localTime = dt.toLocaleTimeString("fr-FR", {
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "Europe/Paris"
          });
        }
      }

      return {
        id: "auto_" + (fx.fixture?.id || idx),
        league: fx.league?.name || "بطولة اليوم",
        teamA: fx.teams?.home?.name || "فريق 1",
        teamB: fx.teams?.away?.name || "فريق 2",
        teamALogo: fx.teams?.home?.logo || "",
        teamBLogo: fx.teams?.away?.logo || "",
        time: scoreStr || localTime,
        status,
        channel: "API-Football"
      };
    });

    return res.status(200).json({
      date,
      count: matches.length,
      matches
    });
  } catch (err) {
    return res.status(500).json({
      date,
      matches: [],
      error: err?.message || "Failed to fetch matches"
    });
  }
}
