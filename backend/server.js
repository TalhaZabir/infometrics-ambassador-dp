import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import multer from 'multer';

const app = express();
const port = process.env.PORT || 3001;

const allowedOriginsRaw = (process.env.ALLOWED_ORIGINS || '*').trim();
const corsOptions =
  allowedOriginsRaw === '*'
    ? { origin: '*', methods: ['GET', 'POST', 'OPTIONS'] }
    : {
        origin: allowedOriginsRaw
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean),
        methods: ['GET', 'POST', 'OPTIONS'],
      };

app.use(cors(corsOptions));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.post('/api/remove-background', upload.single('image'), async (req, res) => {
  const apiKey = process.env.CLEARBACKDROP_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: 'server_misconfigured',
      message: 'Background removal API key is not configured.',
    });
  }

  if (!req.file) {
    return res.status(400).json({
      error: 'no_file',
      message: 'Please upload an image under field "image".',
    });
  }

  if (!req.file.mimetype || !req.file.mimetype.startsWith('image/')) {
    return res.status(400).json({
      error: 'invalid_file_type',
      message: 'Uploaded file must be an image.',
    });
  }

  try {
    const fd = new FormData();
    const blob = new Blob([req.file.buffer], { type: req.file.mimetype });
    fd.append('image', blob, req.file.originalname || 'photo.png');

    const upstream = await fetch('https://clearbackdrop.com/api/v1/remove-background', {
      method: 'POST',
      headers: {
        'X-API-Key': apiKey,
      },
      body: fd,
      signal: AbortSignal.timeout(60000),
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      console.error(`ClearBackdrop upstream error: ${upstream.status} ${errText.slice(0, 300)}`);
      const status = upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502;
      let message = 'Background removal failed upstream.';
      try {
        const parsed = JSON.parse(errText);
        if (parsed?.message) message = parsed.message;
      } catch {
        if (errText) message = errText.slice(0, 200);
      }
      return res.status(status).json({ error: 'upstream_error', message });
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    const contentType = upstream.headers.get('content-type') || 'image/png';
    res.set('Content-Type', contentType);
    res.set('Cache-Control', 'no-store');
    return res.status(200).send(buf);
  } catch (err) {
    console.error('Background removal error:', err);
    return res.status(502).json({
      error: 'upstream_unreachable',
      message: 'Could not reach background removal service.',
    });
  }
});

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({
      error: 'file_too_large',
      message: 'Image exceeds the 15 MB limit.',
    });
  }
  console.error('Unhandled error:', err);
  return res.status(500).json({
    error: 'internal_error',
    message: 'An unexpected error occurred.',
  });
});

app.listen(port, () => {
  console.log(`InfoMetrics DP backend listening on port ${port}`);
});
