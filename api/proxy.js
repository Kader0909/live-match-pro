export const config = {
  runtime: 'edge',
};

export default async function handler(req) {
  // السماح بجميع طلبات CORS
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': '*',
      },
    });
  }

  const { searchParams } = new URL(req.url);
  const targetUrl = searchParams.get('url');

  if (!targetUrl) {
    return new Response(JSON.stringify({ error: 'Missing url parameter' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  }

  try {
    const response = await fetch(targetUrl, {
      headers: {
        'User-Agent': 'IPTVSmartersPro/1.1.1 (iPad; iOS 16.6; Scale/2.00)',
        'Accept': '*/*',
      },
      redirect: 'follow',
    });

    const contentType = response.headers.get('content-type') || '';
    const finalUrl = response.url || targetUrl;

    // إعادة كتابة الروابط الداخلية داخل ملفات قوائم التشغيل m3u8 لتمر عبر الوسيط أيضاً
    if (
      contentType.includes('mpegurl') ||
      contentType.includes('x-mpegurl') ||
      finalUrl.includes('.m3u8')
    ) {
      const text = await response.text();
      const baseUrl = finalUrl.substring(0, finalUrl.lastIndexOf('/') + 1);
      const proxyPrefix = `${new URL(req.url).origin}/api/proxy?url=`;

      const rewritten = text
        .split('\n')
        .map((line) => {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) {
            // معالجة روابط المفاتيح URI="..." داخل الوسوم
            if (trimmed.includes('URI="')) {
              return trimmed.replace(/URI="([^"]+)"/g, (_, uri) => {
                const abs = uri.startsWith('http') ? uri : new URL(uri, baseUrl).href;
                return `URI="${proxyPrefix}${encodeURIComponent(abs)}"`;
              });
            }
            return line;
          }
          const absoluteSegmentUrl = trimmed.startsWith('http')
            ? trimmed
            : new URL(trimmed, baseUrl).href;
          return `${proxyPrefix}${encodeURIComponent(absoluteSegmentUrl)}`;
        })
        .join('\n');

      return new Response(rewritten, {
        status: response.status,
        headers: {
          'Content-Type': 'application/vnd.apple.mpegurl',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-cache',
        },
      });
    }

    // تمرير بيانات JSON أو مقاطع الفيديو .ts مباشرة
    const headers = new Headers();
    headers.set('Access-Control-Allow-Origin', '*');
    if (contentType) headers.set('Content-Type', contentType);

    return new Response(response.body, {
      status: response.status,
      headers,
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: 'Proxy fetch failed', details: err.message }), {
      status: 502,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  }
}
