export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const targetUrl = req.query.url;
  if (!targetUrl) {
    return res.status(400).json({ error: 'Missing url parameter' });
  }

  try {
    const response = await fetch(targetUrl, {
      signal: AbortSignal.timeout(12000),
      headers: {
        'User-Agent': 'VLC/3.0.20 LibVLC/3.0.20',
        'Accept': '*/*',
      },
      redirect: 'follow',
    });

    const contentType = response.headers.get('content-type') || 'application/octet-stream';
    const finalUrl = response.url || targetUrl;

    if (
      contentType.includes('mpegurl') ||
      contentType.includes('x-mpegurl') ||
      finalUrl.includes('.m3u8')
    ) {
      let text = await response.text();
      const baseUrl = finalUrl.substring(0, finalUrl.lastIndexOf('/') + 1);
      const proto = req.headers['x-forwarded-proto'] || 'https';
      const host = req.headers['host'];
      const proxyPrefix = `${proto}://${host}/api/proxy?url=`;

      text = text
        .split('\n')
        .map((line) => {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) {
            if (trimmed.includes('URI="')) {
              return trimmed.replace(/URI="([^"]+)"/g, (_, uri) => {
                const abs = uri.startsWith('http') ? uri : new URL(uri, baseUrl).href;
                return `URI="${proxyPrefix}${encodeURIComponent(abs)}"`;
              });
            }
            return line;
          }
          const absSegment = trimmed.startsWith('http')
            ? trimmed
            : new URL(trimmed, baseUrl).href;
          return `${proxyPrefix}${encodeURIComponent(absSegment)}`;
        })
        .join('\n');

      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      return res.status(response.status).send(text);
    }

    res.setHeader('Content-Type', contentType);
    const arrayBuffer = await response.arrayBuffer();
    return res.status(response.status).send(Buffer.from(arrayBuffer));
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return res.status(isTimeout ? 504 : 502).json({
      error: isTimeout ? 'Upstream IPTV server timed out' : 'Proxy request failed',
      details: err.message,
    });
  }
}
