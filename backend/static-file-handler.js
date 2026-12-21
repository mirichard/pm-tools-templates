const fs = require('fs');
const path = require('path');

// The dashboard is not a general-purpose file server. These are its only
// published resources; the request can select a resource, never a filesystem path.
function createStaticRequestHandler({ repoRoot, mimeTypes }) {
    const root = path.resolve(repoRoot);
    const index = { file: path.join(root, 'curation-dashboard', 'index.html'), type: '.html' };
    const script = { file: path.join(root, 'curation-dashboard', 'dashboard.js'), type: '.js' };
    const metrics = { file: path.join(root, 'public', 'metrics', 'curation-metrics.json'), type: '.json' };
    const routes = new Map([
        ['/', index], ['/index.html', index], ['/curation-dashboard/index.html', index],
        ['/dashboard.js', script], ['/curation-dashboard/dashboard.js', script],
        ['/public/metrics/curation-metrics.json', metrics]
    ]);

    const respond = (res, status, message) => {
        res.writeHead(status, { 'Content-Type': 'text/plain' });
        res.end(message);
    };

    return async (req, res) => {
        let pathname;
        try {
            const raw = typeof req.url === 'string' ? req.url : '/';
            pathname = decodeURIComponent(raw.split('?')[0].split('#')[0] || '/');
        } catch {
            return respond(res, 400, 'Bad request');
        }

        if (pathname.includes('\\') || pathname.includes('\0') ||
            pathname.split('/').some(segment => segment === '.' || segment === '..')) {
            return respond(res, 403, 'Forbidden');
        }

        const target = routes.get(pathname);
        if (!target) return respond(res, 404, 'File not found');

        let handle;
        try {
            // Read from the verified open descriptor, never reopen by path.
            const { O_RDONLY, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = fs.constants;
            handle = await fs.promises.open(target.file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
            const opened = await handle.stat();
            const realRoot = await fs.promises.realpath(root);
            const intended = path.join(realRoot, path.relative(root, target.file));
            const actual = await fs.promises.realpath(target.file);
            const current = await fs.promises.lstat(target.file);
            if (actual !== intended || !opened.isFile() || opened.nlink !== 1 ||
                !current.isFile() || current.nlink !== 1 ||
                opened.dev !== current.dev || opened.ino !== current.ino) {
                return respond(res, 403, 'Forbidden');
            }
            const content = await handle.readFile();
            res.writeHead(200, { 'Content-Type': mimeTypes[target.type] || 'application/octet-stream' });
            res.end(content);
        } catch (error) {
            if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
                return respond(res, 404, 'File not found');
            }
            if (error.code === 'ELOOP') return respond(res, 403, 'Forbidden');
            return respond(res, 500, 'Internal server error');
        } finally {
            if (handle) await handle.close();
        }
    };
}

module.exports = { createStaticRequestHandler };
