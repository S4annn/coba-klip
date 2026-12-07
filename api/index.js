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

function isUpstreamDeadOrTunnelError(upstream) {
  const status = upstream.status;
  const ct = String(upstream.headers.get('content-type') || '').toLowerCase();
  const loc = String(upstream.headers.get('location') || '').toLowerCase();
  const servedBy = String(upstream.headers.get('x-served-by') || '').toLowerCase();

  // GitHub Codespaces port masih Private (redirect ke login GitHub)
  if (status >= 300 && status < 400 && (loc.includes('github.com/login') || loc.includes('pf-signin') || loc.includes('signin'))) {
    return 'private-port';
  }
  // GitHub Dev Tunnel / reverse proxy mati, tidur, atau port 3000 belum berjalan (404 kosong / 502 / 503 / 504 non-JSON)
  if ((status === 404 || status === 502 || status === 503 || status === 504) && !ct.includes('application/json')) {
    if (servedBy.includes('tunnel') || status !== 404 || !ct || ct.includes('text/html') || ct.includes('text/plain')) {
      return `upstream-${status}`;
    }
  }
  return null;
}

function fallbackToVercelApp(req, res, bodyBuf, reason) {
  if (bodyBuf && bodyBuf.length > 0 && !req._body) {
    const ct = String(req.headers['content-type'] || '').toLowerCase();
    if (ct.includes('application/json')) {
      try {
        req.body = JSON.parse(bodyBuf.toString('utf8'));
        req._body = true;
      } catch {
        req.body = {};
        req._body = true;
      }
    }
  }
  res.setHeader('X-CobaKlip-Fallback', reason || 'vercel-serverless');
  return app(req, res);
}

export default async function handler(req, res) {
  const reqPath = req.url || '/';

  // 0) Relay Google Gemini API via region Vercel (US/SG) agar VPS di region geo-blocked (mis. Hong Kong) tetap bisa memanggil Gemini!
  if (reqPath.startsWith('/api/_gemini/')) {
    const subPath = reqPath.slice('/api/_gemini'.length);
    if (!subPath.startsWith('/v1beta/models/') && !subPath.startsWith('/v1/models/')) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Invalid Gemini relay path' }));
      return;
    }
    const relaySecret = String(process.env.GEMINI_RELAY_SECRET || '').trim();
    if (relaySecret && req.headers['x-relay-secret'] !== relaySecret) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Relay ditolak' }));
      return;
    }
    try {
      const hasBody = !['GET', 'HEAD'].includes(String(req.method || 'GET').toUpperCase());
      const bodyBuf = hasBody ? await readRawBody(req) : undefined;
      const fwdHeaders = { 'content-type': req.headers['content-type'] || 'application/json' };
      if (req.headers['x-goog-api-key']) fwdHeaders['x-goog-api-key'] = req.headers['x-goog-api-key'];
      const upstream = await fetch(`https://generativelanguage.googleapis.com${subPath}`, {
        method: req.method,
        headers: fwdHeaders,
        body: hasBody && bodyBuf?.length ? bodyBuf : undefined,
        signal: AbortSignal.timeout(56000),
      });
      res.statusCode = upstream.status;
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
      const outBuf = Buffer.from(await upstream.arrayBuffer());
      res.end(outBuf);
      return;
    } catch (err) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: `Gemini relay gagal: ${err.message}` }));
      return;
    }
  }

  // Jika BACKEND_URL tidak diset di Vercel, jalankan mode Vercel Serverless bawaan
  if (!BACKEND_URL) {
    return app(req, res);
  }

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
        redirect: 'manual',
        signal: AbortSignal.timeout(12000),
      });
      if (isUpstreamDeadOrTunnelError(checkRes)) {
        return fallbackToVercelApp(req, res, null, 'backend-offline');
      }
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
    } catch {
      return fallbackToVercelApp(req, res, null, 'backend-unreachable');
    }
  }

  // 3) Proxy semua panggilan API JSON (/api/*) ke BACKEND_URL sambil menjaga cookie tetap first-party di domain Vercel!
  const hasBody = !['GET', 'HEAD'].includes(String(req.method || 'GET').toUpperCase());
  let bodyBuf;
  try {
    const fwdHeaders = {};
    for (const k of ['content-type', 'cookie', 'authorization', 'accept', 'accept-language']) {
      if (req.headers[k]) fwdHeaders[k] = req.headers[k];
    }
    // IP asli pengunjung, supaya batas permintaan di backend berlaku per orang (bukan per IP Vercel bersama)
    const clientIp = String(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || '').trim();
    if (clientIp) fwdHeaders['x-forwarded-for'] = clientIp;

    bodyBuf = hasBody ? await readRawBody(req) : undefined;

    const upstream = await fetch(`${BACKEND_URL}${reqPath}`, {
      method: req.method,
      headers: fwdHeaders,
      body: hasBody && bodyBuf?.length ? bodyBuf : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(55000),
    }).catch((err) => {
      // Backend lambat: JANGAN ulangi permintaan di Vercel (bisa membuat proyek/render ganda)
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        const e = new Error('upstream-timeout');
        e.upstreamTimeout = true;
        throw e;
      }
      throw err;
    });

    // Jika Codespace / server backend eksternal sedang tidur, mati (404/502/503), atau port masih Private (302 login),
    // OTOMATIS fallback ke Vercel Serverless agar website tetap bisa login, analisa, preview, subtitle & auto-track!
    const deadReason = isUpstreamDeadOrTunnelError(upstream);
    if (deadReason) {
      return fallbackToVercelApp(req, res, bodyBuf, deadReason);
    }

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
    if (err?.upstreamTimeout) {
      res.statusCode = 504;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: 'Server butuh waktu lebih lama dari biasanya. Muat ulang halaman sebentar lagi; prosesnya tetap berjalan.',
        })
      );
      return;
    }
    return fallbackToVercelApp(req, res, bodyBuf, 'backend-unreachable');
  }
}
