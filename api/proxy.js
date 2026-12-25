const PRIVATE_HOST_RE =
  /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|::1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/i;

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
}

function toProxyUrl(targetUrl, baseUrl) {
  try {
    const resolved = new URL(targetUrl, baseUrl).toString();
    return `/api/proxy?url=${encodeURIComponent(resolved)}`;
  } catch {
    return targetUrl;
  }
}

function rewriteM3u8(body, finalUrl) {
  return body
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${toProxyUrl(uri, finalUrl)}"`);
      }
      return toProxyUrl(trimmed, finalUrl);
    })
    .join('\n');
}

module.exports = async function handler(req, res) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const targetUrl = Array.isArray(req.query.url) ? req.query.url[0] : req.query.url;
  if (!targetUrl) {
    return res.status(400).json({ error: 'Missing url query parameter' });
  }

  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return res.status(400).json({ error: 'Invalid URL' });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return res.status(400).json({ error: 'Unsupported protocol' });
  }

  if (PRIVATE_HOST_RE.test(parsed.hostname)) {
    return res.status(403).json({ error: 'Host not allowed' });
  }

  try {
    const upstream = await fetch(parsed.toString(), {
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: '*/*',
      },
    });

    if (!upstream.ok) {
      return res.status(upstream.status).send(upstream.statusText || 'Upstream error');
    }

    const finalUrl = upstream.url || parsed.toString();
    const contentType = upstream.headers.get('content-type') || '';
    const isPlaylist =
      /mpegurl|x-mpegurl/i.test(contentType) ||
      /\.m3u8?(\?|$)/i.test(finalUrl);

    if (isPlaylist) {
      const text = await upstream.text();
      const rewritten = text.trimStart().startsWith('#EXTM3U')
        ? rewriteM3u8(text, finalUrl)
        : text;
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      return res.status(200).send(rewritten);
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', contentType || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    return res.status(200).send(buffer);
  } catch (err) {
    return res.status(502).json({
      error: 'Failed to fetch upstream stream',
      details: err && err.message ? err.message : 'Unknown error',
    });
  }
};
