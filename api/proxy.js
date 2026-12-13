export default async function handler(req, res) {
  const rawUrl = (req.query.url || '').toString().trim();

  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
    return res.status(400).json({ error: 'Invalid or missing url parameter' });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);

    const upstream = await fetch(rawUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': 'IPTVSmartersPlayer',
        'Accept': '*/*',
        'Accept-Encoding': 'identity',
        'Connection': 'keep-alive'
      },
      signal: controller.signal
    });

    clearTimeout(timer);

    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: `Upstream returned ${upstream.status}` });
    }

    const finalUrl = upstream.url || rawUrl;
    const contentType = upstream.headers.get('content-type') || '';
    const buffer = Buffer.from(await upstream.arrayBuffer());
    const textPreview = buffer.toString('utf8', 0, Math.min(buffer.length, 4096));

    const looksLikePlaylist =
      textPreview.includes('#EXTM3U') ||
      textPreview.includes('#EXTINF') ||
      contentType.toLowerCase().includes('mpegurl') ||
      contentType.toLowerCase().includes('text/') ||
      /\.m3u8?(\?|$)/i.test(finalUrl) ||
      /get\.php/i.test(finalUrl);

    res.setHeader('Access-Control-Allow-Origin', '*');

    if (looksLikePlaylist) {
      const fullText = buffer.toString('utf8');
      if (fullText.includes('#EXTM3U') || fullText.includes('#EXTINF')) {
        const baseUrl = new URL(finalUrl);
        const rewritten = fullText
          .split(/\r?\n/)
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) return line;
            try {
              const abs = new URL(trimmed, baseUrl).toString();
              return `/api/proxy?url=${encodeURIComponent(abs)}`;
            } catch (e) {
              return line;
            }
          })
          .join('\n');

        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        return res.status(200).send(rewritten);
      }

      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(200).send(fullText);
    }

    res.setHeader('Content-Type', contentType || 'video/mp2t');
    return res.status(200).send(buffer);
  } catch (err) {
    return res.status(502).json({ error: 'Failed to fetch stream' });
  }
}
