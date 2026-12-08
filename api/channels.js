export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  // الرابط يؤخذ من متغير البيئة IPTV_M3U_URL فقط (لا تكتب بياناتك داخل الكود)
  // الرابط من الإعدادات داخل التطبيق (?url=) أو من متغير البيئة IPTV_M3U_URL
  const userUrl = typeof req.query.url === "string" ? req.query.url.trim() : "";
  const targetUrl = (userUrl || process.env.IPTV_M3U_URL || "").trim();

  if (!targetUrl) {
    return res.status(500).json({
      error: "أضف رابط M3U أو بيانات Xtream من زر الإعدادات"
    });
  }

  if (!targetUrl.startsWith("http://") && !targetUrl.startsWith("https://")) {
    return res.status(400).json({ error: "رابط M3U غير صالح" });
  }

  try {
    const h = new URL(targetUrl).hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".local") || h.startsWith("[") ||
        /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(h)) {
      return res.status(400).json({ error: "رابط غير مسموح" });
    }
  } catch {
    return res.status(400).json({ error: "رابط M3U غير صالح" });
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 50000);

    const response = await fetch(targetUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
        Accept: "*/*"
      }
    });

    clearTimeout(timeout);

    if (!response.ok) {
      return res.status(response.status).json({
        error: `تعذر جلب قائمة القنوات من السيرفر (HTTP ${response.status})`
      });
    }

    const rawText = await response.text();
    if (!rawText || !rawText.includes("#EXTINF")) {
      return res.status(422).json({
        error: "الاستجابة لا تحتوي على بيانات M3U صالحة أو الاشتراك غير نشط"
      });
    }

    const items = parseM3U(rawText);
    const groups = Array.from(new Set(items.map((item) => item.group).filter(Boolean)));

    res.setHeader("Cache-Control", userUrl ? "private, max-age=300" : "s-maxage=300, stale-while-revalidate=600");
    return res.status(200).json({
      total: items.length,
      groups,
      channels: items
    });
  } catch (err) {
    return res.status(502).json({
      error: err?.name === "AbortError" ? "انتهت مهلة الاتصال بسيرفر IPTV" : "فشل الاتصال بسيرفر IPTV",
      details: err?.message || ""
    });
  }
}

function parseM3U(content) {
  const lines = content.split(/\r?\n/);
  const channels = [];
  let currentMeta = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith("#EXTINF:")) {
      const attrPart = line.slice(8);
      const commaIndex = findMetadataComma(attrPart);
      const metaRaw = commaIndex >= 0 ? attrPart.slice(0, commaIndex) : attrPart;
      const name = (commaIndex >= 0 ? attrPart.slice(commaIndex + 1) : "قناة بدون اسم").trim();

      const logo = extractAttr(metaRaw, "tvg-logo");
      const group = extractAttr(metaRaw, "group-title") || "عام";
      const tvgId = extractAttr(metaRaw, "tvg-id");
      const tvgName = extractAttr(metaRaw, "tvg-name");

      currentMeta = {
        id: `ch_${channels.length + 1}`,
        name: name || tvgName || "قناة بدون اسم",
        logo: logo || "",
        group: group.trim() || "عام",
        tvgId: tvgId || "",
        kind: classifyItem(group, name)
      };
    } else if (!line.startsWith("#") && currentMeta) {
      channels.push({ ...currentMeta, url: line });
      currentMeta = null;
    }
  }

  return channels;
}

function findMetadataComma(str) {
  let inQuotes = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === "," && !inQuotes) return i;
  }
  return -1;
}

function extractAttr(metaRaw, attrName) {
  const regex = new RegExp(`${attrName}\\s*=\\s*"([^"]*)"`, "i");
  const match = metaRaw.match(regex);
  if (match && match[1]) return match[1].trim();

  const singleRegex = new RegExp(`${attrName}\\s*=\\s*'([^']*)'`, "i");
  const singleMatch = metaRaw.match(singleRegex);
  return singleMatch && singleMatch[1] ? singleMatch[1].trim() : "";
}

function classifyItem(group, name) {
  const text = `${group} ${name}`.toLowerCase();
  if (
    text.includes("series") ||
    text.includes("مسلسل") ||
    text.includes("s0") ||
    text.includes("season") ||
    /s\d{1,2}\s*e\d{1,2}/i.test(name)
  ) {
    return "series";
  }
  if (
    text.includes("vod") ||
    text.includes("movie") ||
    text.includes("movies") ||
    text.includes("film") ||
    text.includes("أفلام") ||
    text.includes("افلام")
  ) {
    return "movies";
  }
  return "live";
}
