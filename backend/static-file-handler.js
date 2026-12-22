const fs = require('fs');
const { readRepositoryFileSnapshot } = require('../scripts/lib/site-template-catalog.mjs');

// Only resources consumed by the dashboard are HTTP-addressable.
// Request text is a route key, not a filesystem path.
const index = ['curation-dashboard/index.html', '.html'];
const script = ['curation-dashboard/dashboard.js', '.js'];
const metrics = ['public/metrics/curation-metrics.json', '.json'];
const resources = new Map([
    ['/', index],
    ['/index.html', index],
    ['/curation-dashboard/index.html', index],
    ['/dashboard.js', script],
    ['/curation-dashboard/dashboard.js', script],
    ['/public/metrics/curation-metrics.json', metrics]
]);

function respond(res, status, message) {
    res.writeHead(status, { 'Content-Type': 'text/plain' });
    res.end(message);
}

function createStaticRequestHandler({ repoRoot, mimeTypes }) {
    const root = fs.realpathSync(repoRoot);
    return (req, res) => {
        let pathname;
        try {
            const raw = typeof req.url === 'string' ? req.url : '/';
            const pathOnly = raw.split('?')[0].split('#')[0] || '/';
            pathname = decodeURIComponent(pathOnly.startsWith('/') ? pathOnly : '/' + pathOnly);
        } catch {
            return respond(res, 400, 'Bad request');
        }
        if (pathname.includes('\\') || pathname.includes('\0') ||
            pathname.split('/').some(segment => segment === '.' || segment === '..')) {
            return respond(res, 403, 'Forbidden');
        }
        const resource = resources.get(pathname);
        if (!resource) {
            // The only public directory contract is the metrics endpoint.
            if (pathname.startsWith('/public/') && !pathname.startsWith('/public/metrics/')) {
                return respond(res, 403, 'Forbidden');
            }
            return respond(res, 404, 'File not found');
        }

        const [relative, type] = resource;
        try {
            // These fixed local dashboard assets use the same verified file boundary
            // as the catalog. Limit each read to 8 MiB, including concurrent growth.
            const { text } = readRepositoryFileSnapshot(root, relative, { maxBytes: 8 * 1024 * 1024 });
            res.writeHead(200, { 'Content-Type': mimeTypes[type] || 'application/octet-stream' });
            res.end(text);
        } catch (error) {
            if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
                return respond(res, 404, 'File not found');
            }
            if (error.code === 'ELOOP' || error.code === 'EACCES' || error.code === 'EPERM' ||
                /^Unsafe repository file|^Unsafe opened repository file|^Repository (?:file changed|resource exceeds)/.test(error.message)) {
                return respond(res, 403, 'Forbidden');
            }
            return respond(res, 500, 'Internal server error');
        }
    };
}

module.exports = { createStaticRequestHandler };
