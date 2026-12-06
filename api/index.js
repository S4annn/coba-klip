import app from '../server/index.js';

const BACKEND_URL = String(process.env.BACKEND_URL || '').trim().replace(/\/+$/, '');

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export default async function handler(req, res) {
  // Jika BACKEND_URL tidak diset di Vercel, jalankan mode Vercel Serverless bawaan
  if (!BACKEND_URL) {
    return app(req, res);
  }

  const reqPath = req.url || '/';

  // 1) File media MP4/thumbnail dialihkan langsung ke backend (lewati batas 4.5MB Vercel + dukung HTTP Range seeking!)
  if (reqPath.startsWith('/media/')) {
    res.statusCode = 307;
    res.setHeader('Location', `${BACKEND_URL}${reqPath}`);
    res.end();
    return;
  }

  // 2) Download MP4: verifikasi sesi ke backend, lalu 307 redirect langsung ke file MP4 di backend (bebas batas 4.5MB!)
  const dlMatch = reqPath.match(/^\/api\/clips\/([^/?]+)\/download(\?.*)?$/);
  if (dlMatch && req.method === 'GET') {
    try {
      const checkRes = await fetch(`${BACKEND_URL}/api/clips/${dlMatch[1]}/download?redirect=1`, {
        headers: {
          cookie: req.headers.cookie || '',
          authorization: req.headers.authorization || '',
        },
        signal: AbortSignal.timeout(15000),
      });
      if (!checkRes.ok) {
        const errTxt = await checkRes.text();
        res.statusCode = checkRes.status;
        res.setHeader('Content-Type', checkRes.headers.get('content-type') || 'application/json');
        res.end(errTxt);
        return;
      }
      const info = await checkRes.json();
      if (info?.url) {
        res.statusCode = 307;
        res.setHeader('Location', `${BACKEND_URL}${info.url}`);
        res.end();
        return;
      }
    } catch (err) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: `Backend FFmpeg tidak terjangkau (${err.message}). Pastikan Codespace / server aktif.` }));
      return;
    }
  }

  // 3) Proxy semua panggilan API JSON (/api/*) ke BACKEND_URL sambil menjaga cookie tetap first-party di domain Vercel!
  try {
    const fwdHeaders = {};
    for (const k of ['content-type', 'cookie', 'authorization', 'accept', 'accept-language']) {
      if (req.headers[k]) fwdHeaders[k] = req.headers[k];
    }

    const hasBody = !['GET', 'HEAD'].includes(String(req.method || 'GET').toUpperCase());
    const bodyBuf = hasBody ? await readRawBody(req) : undefined;

    const upstream = await fetch(`${BACKEND_URL}${reqPath}`, {
      method: req.method,
      headers: fwdHeaders,
      body: hasBody && bodyBuf?.length ? bodyBuf : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(58000),
    });

    res.statusCode = upstream.status;

    // Teruskan header respons (dan hapus atribut Domain pada Set-Cookie agar valid di coba-klip.vercel.app)
    const setCookies = typeof upstream.headers.getSetCookie === 'function' ? upstream.headers.getSetCookie() : [];
    if (setCookies.length > 0) {
      res.setHeader(
        'Set-Cookie',
        setCookies.map((c) => c.replace(/;\s*Domain=[^;]+/gi, ''))
      );
    }
    for (const [k, v] of upstream.headers.entries()) {
      const low = k.toLowerCase();
      if (['set-cookie', 'transfer-encoding', 'content-encoding', 'content-length', 'connection'].includes(low)) continue;
      res.setHeader(k, v);
    }

    const outBuf = Buffer.from(await upstream.arrayBuffer());
    res.end(outBuf);
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        error: `Backend FFmpeg (${BACKEND_URL}) sedang tidur atau tidak terjangkau. Pastikan Codespace / server backend menyala.`,
      })
    );
  }
}
