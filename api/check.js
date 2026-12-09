// فحص قائمة M3U: يعدّ القنوات دون تحميلها في الذاكرة (يقرأ البث سطرًا بسطر)
export const config = { maxDuration: 60 };

const BLOCK = /^(localhost|.*\.local|\[.*|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|0\..*)$/i;
const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") return res.status(200).end();

  let u;
  try { u = new URL(String(req.query.url || "")); } catch { return res.status(400).json({ ok: false, error: "رابط غير صالح" }); }
  if (!/^https?:$/.test(u.protocol) || BLOCK.test(u.hostname)) {
    return res.status(400).json({ ok: false, error: "رابط غير مسموح" });
  }

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25000);
  const t0 = Date.now();
  try {
    const r = await fetch(u.href, { signal: ctl.signal, headers: { "User-Agent": UA, Accept: "*/*" } });
    if (!r.ok) return res.status(200).json({ ok: false, error: "HTTP " + r.status });

    const dec = new TextDecoder();
    let buf = "", total = 0, movies = 0, series = 0, head = false, bytes = 0, bad = false;
    const feed = (raw) => {
      const l = raw.replace(/^\uFEFF/, "").trim();
      if (!l) return;
      if (!head) {
        head = true;
        if (!l.startsWith("#EXTM3U") && !l.startsWith("#EXTINF")) { bad = true; return; }
      }
      if (l.startsWith("#EXTINF")) total++;
      else if (l[0] !== "#") {
        if (l.includes("/movie/")) movies++;
        else if (l.includes("/series/")) series++;
      }
    };
    for await (const chunk of r.body) {
      bytes += chunk.length;
      if (bytes > 120e6) break;
      buf += dec.decode(chunk, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const raw of lines) { feed(raw); if (bad) break; }
      if (bad) break;
    }
    if (!bad) feed(buf);
    if (bad) return res.status(200).json({ ok: false, error: "ليست قائمة M3U (الاشتراك منتهٍ أو الرابط خاطئ)" });
    return res.status(200).json({
      ok: total > 0, error: total ? undefined : "لا توجد قنوات",
      total, live: Math.max(0, total - movies - series), movies, series, ms: Date.now() - t0
    });
  } catch (e) {
    return res.status(200).json({ ok: false, error: e.name === "AbortError" ? "انتهت المهلة" : "فشل الاتصال" });
  } finally {
    clearTimeout(timer);
  }
}
