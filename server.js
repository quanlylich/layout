const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.STUDIOLAYOUT_PORT || 8787);
const HOST = '127.0.0.1';
const APP_FILE = path.join(__dirname, 'studiolayout.html');
const MAX_IMAGE_BYTES = 40 * 1024 * 1024;

function send(res, status, body, type = 'text/plain; charset=utf-8', extra = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(body);
}

function sniffImage(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buffer.length >= 6 && /^GIF8[79]a$/.test(buffer.toString('ascii', 0, 6))) return 'image/gif';
  return null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
  if (req.method === 'OPTIONS') return send(res, 204, '', 'text/plain; charset=utf-8', cors);

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return send(res, 200, JSON.stringify({ ok: true }), 'application/json; charset=utf-8', cors);
  }

  if (req.method === 'GET' && url.pathname === '/api/drive-image') {
    const id = url.searchParams.get('id') || '';
    if (!/^[A-Za-z0-9_-]{10,200}$/.test(id)) return send(res, 400, 'ID Google Drive không hợp lệ.', 'text/plain; charset=utf-8', cors);
    try {
      const upstream = await fetch(`https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`, {
        redirect: 'follow',
        headers: { 'User-Agent': 'StudioLayout/1.0 (local image import)' },
        signal: AbortSignal.timeout(30000)
      });
      if (!upstream.ok) return send(res, 502, `Google Drive trả về lỗi HTTP ${upstream.status}. Hãy kiểm tra quyền chia sẻ của ảnh.`, 'text/plain; charset=utf-8', cors);
      const declaredLength = Number(upstream.headers.get('content-length') || 0);
      if (declaredLength > MAX_IMAGE_BYTES) return send(res, 413, 'Ảnh lớn hơn giới hạn 40 MB.', 'text/plain; charset=utf-8', cors);
      const buffer = Buffer.from(await upstream.arrayBuffer());
      if (buffer.length > MAX_IMAGE_BYTES) return send(res, 413, 'Ảnh lớn hơn giới hạn 40 MB.', 'text/plain; charset=utf-8', cors);
      const imageType = sniffImage(buffer);
      if (!imageType) return send(res, 415, 'Link không trả về ảnh trực tiếp. Hãy bật quyền “Bất kỳ ai có đường liên kết” và dùng link tới một tệp JPG, PNG, WebP hoặc GIF.', 'text/plain; charset=utf-8', cors);
      res.writeHead(200, {
        'Content-Type': imageType,
        'Content-Length': buffer.length,
        'Cache-Control': 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
        ...cors
      });
      return res.end(buffer);
    } catch (error) {
      return send(res, 502, `Không tải được ảnh Drive: ${error.message}`, 'text/plain; charset=utf-8', cors);
    }
  }

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/studiolayout.html')) {
    try {
      const html = fs.readFileSync(APP_FILE);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': html.length, 'Cache-Control': 'no-store' });
      return res.end(html);
    } catch {
      return send(res, 500, 'Không tìm thấy studiolayout.html cạnh server.js.');
    }
  }

  return send(res, 404, 'Không tìm thấy đường dẫn.');
});

server.listen(PORT, HOST, () => {
  console.log(`StudioLayout đang chạy tại http://localhost:${PORT}`);
  console.log('Giữ cửa sổ này mở khi nhập ảnh Google Drive. Nhấn Ctrl+C để dừng.');
});
