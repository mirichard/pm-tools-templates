import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import morgan from 'morgan';
import { etag } from 'etag';
import { fileURLToPath } from 'url';
import { marked } from 'marked';
import rateLimit from 'express-rate-limit';
import { readPreviewFile } from './preview-file.js';
import { allowTelemetryOrigin, createTelemetryStore } from './telemetry.js';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = process.env.PORT || 5173;

app.use(morgan('dev'));

// Rate limiter for expensive endpoints
const previewLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  standardHeaders: true, // Return rate limit info in the RateLimit-* headers
  legacyHeaders: false, // Disable the X-RateLimit-* headers
});

// Root of templates is repo root
const REPO_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(__dirname, 'src');

// Derive the only path-to-file map from enumerated repository entries, never a request path.
function listMarkdownEntries() {
  const allowedRoots = [
    'Agile', 'Hybrid', 'Traditional', 'Waterfall', 'business-stakeholder-suite',
    'docs', 'examples', 'industry_templates', 'integration_guides', 'project-lifecycle', 'quick-start-kits', 'role-based-toolkits'
  ];
  const results = new Map();
  for (const ar of allowedRoots) {
    const root = path.join(REPO_ROOT, ar);
    if (!fs.existsSync(root) || fs.lstatSync(root).isSymbolicLink()) continue;
    const stack = [root];
    while (stack.length) {
      const d = stack.pop();
      const ents = fs.readdirSync(d, { withFileTypes: true });
      for (const e of ents) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) stack.push(p);
        else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) {
          results.set(path.relative(REPO_ROOT, p), p);
        }
      }
    }
  }
  return results;
}

export function resolvePreviewPath(rel, indexedEntries = listMarkdownEntries()) {
  if (typeof rel !== 'string') return null;
  return indexedEntries.get(rel) ?? null;
}

function getFileETag({ content, stat }) {
  const hash = crypto.createHash('sha1').update(content).digest('hex');
  return etag(`${stat.size}-${stat.mtimeMs}-${hash}`);
}

app.get('/api/index', (req, res) => {
  const files = [...listMarkdownEntries().keys()].sort();
  res.json({ files });
});

app.get('/api/preview', previewLimiter, (req, res) => {
  const rel = req.query.path;
  if (!rel || typeof rel !== 'string') return res.status(400).json({ error: 'path required' });
  const abs = resolvePreviewPath(rel);
  if (!abs) return res.status(400).json({ error: 'invalid path' });
  const snapshot = readPreviewFile(abs, REPO_ROOT);
  if (!snapshot) return res.status(404).json({ error: 'not found' });
  const et = getFileETag(snapshot);
  if (et && req.headers['if-none-match'] === et) {
    res.status(304).end();
    return;
  }
  const raw = snapshot.content.toString('utf8');
  const tokens = marked.lexer(raw);
  res.setHeader('ETag', et || '');
  res.json({ path: rel, tokens });
});

// Simple opt-in telemetry: bounded anonymous counters, no arbitrary payload retention.
const telemetry = createTelemetryStore();
const telemetryLimiter = rateLimit({
  windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false
});

app.post('/api/telemetry', telemetryLimiter, (req,res,next) => {
  if (!allowTelemetryOrigin(req.get('origin'), req.get('host'), req.protocol, req.get('sec-fetch-site'))) {
    return res.status(403).json({ok:false});
  }
  if (!req.is('application/json')) return res.status(415).json({ok:false});
  next();
}, express.json({limit:'4kb'}), (req, res) => {
  const status = telemetry.record(req.body);
  return res.status(status).json({ok:status === 200});
});

app.get('/api/dashboard', (req, res) => {
  res.json(telemetry.snapshot());
});

// Static client
app.use('/', express.static(PUBLIC_DIR));

// Provide a tiny favicon to avoid 404s in logs and best-practices checks
app.get('/favicon.ico', (req, res) => {
  const b64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg=='; // 1x1 transparent PNG
  const buf = Buffer.from(b64, 'base64');
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.send(buf);
});

if (import.meta.url === `file://${process.argv[1]}`) {
  app.listen(PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`Demo server running on http://localhost:${PORT}`);
  });
}

export { app };
