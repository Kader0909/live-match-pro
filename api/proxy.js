export default async function handler(req, res) {
  const rawUrl = (req.query.url || '').toString().trim();

  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
    return res.status(400).json({ error: 'Invalid or missing url parameter' });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);

    const upstream = await fetch(rawUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
        'Accept': '*/*'
      },
      signal: controller.signal
    });

    clearTimeout(timer);

    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: `Upstream returned ${upstream.status}` });
    }

    const contentType = upstream.headers.get('content-type') || 'application/vnd.apple.mpegurl';
    const isPlaylist =
      contentType.includes('mpegurl') ||
      contentType.includes('text/') ||
      /\.m3u8?(\?|$)/i.test(rawUrl);

    res.setHeader('Access-Control-Allow-Origin', '*');

    if (isPlaylist) {
      const text = await upstream.text();
      const baseUrl = new URL(rawUrl);

      const rewritten = text
        .split('\n')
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

    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', contentType);
    return res.status(200).send(buffer);
  } catch (err) {
    return res.status(502).json({ error: 'Failed to fetch stream' });
  }
}
