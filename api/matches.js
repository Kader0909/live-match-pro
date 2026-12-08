export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,x-apisports-key");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const now = new Date();
  const fallbackDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const date = (req.query.date || fallbackDate).toString().slice(0, 10);
  const apiKey = (req.headers["x-apisports-key"] || process.env.API_FOOTBALL_KEY || "").toString().trim();

  try {
    if (apiKey) {
      const response = await fetch(`https://v3.football.api-sports.io/fixtures?date=${encodeURIComponent(date)}`, {
        headers: { "x-apisports-key": apiKey }
      });

      if (!response.ok) {
        return res.status(response.status).json({
          date,
          source: "api-football",
          hasKey: true,
          matches: [],
          error: `API-Football HTTP ${response.status}`
        });
      }

      const data = await response.json();
      const fixtures = Array.isArray(data.response) ? data.response : [];

      const matches = fixtures.slice(0, 45).map((item, idx) => {
        const shortCode = item.fixture?.status?.short || "NS";
        let status = "upcoming";
        if (["1H", "2H", "HT", "ET", "BT", "P", "LIVE"].includes(shortCode)) status = "live";
        else if (["FT", "AET", "PEN", "PST", "CANC", "ABD", "AWD", "WO"].includes(shortCode)) status = "ended";

        const kickoff = item.fixture?.date
          ? new Date(item.fixture.date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          : "--:--";
        const gA = item.goals?.home;
        const gB = item.goals?.away;
        const time = (status === "live" || status === "ended") && gA !== null && gB !== null
          ? `${gA} - ${gB}`
          : kickoff;

        return {
          id: "auto_" + (item.fixture?.id || idx),
          league: item.league?.name || "بطولة اليوم",
          teamA: item.teams?.home?.name || "فريق 1",
          teamB: item.teams?.away?.name || "فريق 2",
          time,
          status,
          channel: "API-Football"
        };
      });

      return res.status(200).json({ date, source: "api-football", hasKey: true, matches });
    }

    // مصدر مجاني احتياطي فقط في حال عدم إدخال مفتاح API-Football بعد
    const sportsDbUrl = `https://www.thesportsdb.com/api/v1/json/3/eventsday.php?d=${encodeURIComponent(date)}&s=Soccer`;
    const response = await fetch(sportsDbUrl, { headers: { "User-Agent": "Mozilla/5.0" } });
    const data = response.ok ? await response.json() : {};
    const events = Array.isArray(data.events) ? data.events : [];

    const matches = events.slice(0, 35).map((ev, idx) => {
      const s = String(ev.strStatus || "").toLowerCase();
      let status = "upcoming";
      if (s.includes("ft") || s.includes("finished") || s.includes("ended") || s.includes("aet") || s.includes("pen")) {
        status = "ended";
      } else if (s.includes("live") || s.includes("1h") || s.includes("2h") || s.includes("ht") || s.includes("progress")) {
        status = "live";
      }

      const timeStr = (ev.strTimestamp || ev.strTime || "").slice(11, 16) || (ev.strTime || "").slice(0, 5) || "--:--";
      const hasScore =
        ev.intHomeScore !== null && ev.intHomeScore !== undefined && ev.intHomeScore !== "" &&
        ev.intAwayScore !== null && ev.intAwayScore !== undefined && ev.intAwayScore !== "";

      return {
        id: "auto_" + (ev.idEvent || idx),
        league: ev.strLeague || "كرة القدم اليوم",
        teamA: ev.strHomeTeam || (ev.strEvent ? ev.strEvent.split(" vs ")[0] : "فريق 1"),
        teamB: ev.strAwayTeam || (ev.strEvent && ev.strEvent.includes(" vs ") ? ev.strEvent.split(" vs ")[1] : "فريق 2"),
        time: (status === "live" || status === "ended") && hasScore ? `${ev.intHomeScore} - ${ev.intAwayScore}` : timeStr,
        status,
        channel: ev.strTVStation || "مباريات اليوم تلقائياً"
      };
    });

    return res.status(200).json({ date, source: "thesportsdb", hasKey: false, matches });
  } catch (err) {
    return res.status(500).json({ date, error: "Server fetch failed", matches: [] });
  }
}
