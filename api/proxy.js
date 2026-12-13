export default async function handler(req, res) {
  const rawUrl = (req.query.url || '').toString().trim();

  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
    return res.status(400).json({ error: 'Invalid or missing url parameter' });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);

    const upstream = await fetch(rawUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': 'VLC/3.0.20 LibVLC/3.0.20',
        'Accept': '*/*',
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
    const isPlaylist =
      contentType.toLowerCase().includes('mpegurl') ||
      contentType.toLowerCase().includes('text/plain') ||
      contentType.toLowerCase().includes('audio/x-mpegurl') ||
      contentType.toLowerCase().includes('application/octet-stream') ||
      /\.m3u8?(\?|$)/i.test(finalUrl) ||
      /get\.php/i.test(finalUrl);

    res.setHeader('Access-Control-Allow-Origin', '*');

    if (isPlaylist) {
      const text = await upstream.text();
      if (text.includes('#EXTM3U') || text.includes('#EXTINF')) {
        const baseUrl = new URL(finalUrl);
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
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(200).send(text);
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', contentType || 'video/mp2t');
    return res.status(200).send(buffer);
  } catch (err) {
    return res.status(502).json({ error: 'Failed to fetch stream' });
  }
}
