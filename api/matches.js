export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const now = new Date();
  const fallbackDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const date = (req.query.date || fallbackDate).toString().slice(0, 10);
  const apiKey = (req.headers["x-apisports-key"] || process.env.API_FOOTBALL_KEY || "").toString().trim();

  function parseKoooraHtml(htmlText) {
    const cleanText = String(htmlText || "")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, "\n")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/\r/g, "");

    const lines = cleanText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    const extracted = [];
    for (let i = 0; i < lines.length - 2; i++) {
      const timeMatch = lines[i].match(/^(\d{1,2}:\d{2})$/);
      if (timeMatch) {
        const teamA = lines[i + 1];
        const teamB = lines[i + 2];
        if (
          teamA &&
          teamB &&
          teamA.length > 1 &&
          teamB.length > 1 &&
          teamA.length < 45 &&
          teamB.length < 45 &&
          !/^\d{1,2}:\d{2}$/.test(teamA) &&
          !/^\d{1,2}:\d{2}$/.test(teamB)
        ) {
          extracted.push({
            id: `auto_koora_${i}`,
            league: "مباريات اليوم - كووورة",
            teamA,
            teamB,
            time: timeMatch[1],
            status: "upcoming",
            channel: "Kooora"
          });
        }
      }
    }
    return extracted.slice(0, 35);
  }

  try {
    if (apiKey) {
      const response = await fetch(`https://v3.football.api-sports.io/fixtures?date=${encodeURIComponent(date)}`, {
        headers: { "x-apisports-key": apiKey }
      });

      if (!response.ok) {
        return res.status(response.status).json({ date, source: "api-football", matches: [] });
      }

      const data = await response.json();
      const fixtures = Array.isArray(data.response) ? data.response : [];

      const matches = fixtures.slice(0, 40).map((item, idx) => {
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
          channel: "مباريات اليوم تلقائياً"
        };
      });

      return res.status(200).json({ date, source: "api-football", matches });
    }

    // 1. المحاولة الأولى: TheSportsDB
    const sportsDbUrl = `https://www.thesportsdb.com/api/v1/json/3/eventsday.php?d=${encodeURIComponent(date)}&s=Soccer`;
    const response = await fetch(sportsDbUrl, { headers: { "User-Agent": "Mozilla/5.0" } });
    const data = response.ok ? await response.json() : {};
    const events = Array.isArray(data.events) ? data.events : [];

    let matches = events.slice(0, 40).map((ev, idx) => {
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

    // 2. المحاولة الثانية: الدوريات الكبرى في TheSportsDB
    if (matches.length === 0) {
      const majorLeagues = ["4328", "4335", "4332", "4331", "4334", "4480"];
      const leagueResults = await Promise.all(
        majorLeagues.map(async (leagueId) => {
          try {
            const r = await fetch(`https://www.thesportsdb.com/api/v1/json/3/eventsseason.php?id=${leagueId}`, {
              headers: { "User-Agent": "Mozilla/5.0" }
            });
            if (!r.ok) return [];
            const j = await r.json();
            return Array.isArray(j.events) ? j.events.filter((ev) => String(ev.dateEvent || "") === date) : [];
          } catch (_) {
            return [];
          }
        })
      );

      const combined = leagueResults.flat();
      matches = combined.slice(0, 35).map((ev, idx) => {
        const timeStr = (ev.strTimestamp || ev.strTime || "").slice(11, 16) || (ev.strTime || "").slice(0, 5) || "--:--";
        const hasScore =
          ev.intHomeScore !== null && ev.intHomeScore !== undefined && ev.intHomeScore !== "" &&
          ev.intAwayScore !== null && ev.intAwayScore !== undefined && ev.intAwayScore !== "";
        const status = hasScore ? "ended" : "upcoming";

        return {
          id: "auto_lg_" + (ev.idEvent || idx),
          league: ev.strLeague || "بطولة اليوم",
          teamA: ev.strHomeTeam || "فريق 1",
          teamB: ev.strAwayTeam || "فريق 2",
          time: hasScore ? `${ev.intHomeScore} - ${ev.intAwayScore}` : timeStr,
          status,
          channel: ev.strTVStation || "مباريات اليوم تلقائياً"
        };
      });
    }

    // 3. المحاولة الثالثة: www.kooora.com
    if (matches.length === 0) {
      try {
        const kooraRes = await fetch("https://www.kooora.com/", {
          headers: {
            "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
            "Accept-Language": "ar,en-US;q=0.9,en;q=0.8"
          }
        });
        if (kooraRes.ok) {
          const html = await kooraRes.text();
          const kooraMatches = parseKoooraHtml(html);
          if (kooraMatches.length > 0) {
            return res.status(200).json({ date, source: "kooora", matches: kooraMatches });
          }
        }
      } catch (_) {}
    }

    return res.status(200).json({ date, source: "thesportsdb", matches });
  } catch (err) {
    return res.status(500).json({ date, error: "Server fetch failed", matches: [] });
  }
}
