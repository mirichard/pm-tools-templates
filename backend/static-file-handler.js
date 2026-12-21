const fs = require('fs');
const path = require('path');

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

function sameFile(left, right) {
    return left.isFile() && right.isFile() && left.nlink === 1 && right.nlink === 1 &&
        left.dev === right.dev && left.ino === right.ino;
}

function createStaticRequestHandler({ repoRoot, mimeTypes }) {
    const root = fs.realpathSync(repoRoot);
    return async (req, res) => {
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
        const file = path.resolve(root, relative);
        let handle;
        try {
            const { O_RDONLY, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = fs.constants;
            handle = await fs.promises.open(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
            const opened = await handle.stat();
            const current = await fs.promises.lstat(file);
            if (!sameFile(opened, current) || await fs.promises.realpath(file) !== file) {
                return respond(res, 403, 'Forbidden');
            }
            const content = await handle.readFile();
            const final = await handle.stat();
            if (!sameFile(opened, final) || !sameFile(final, await fs.promises.lstat(file)) ||
                await fs.promises.realpath(file) !== file || final.size !== opened.size ||
                final.mtimeMs !== opened.mtimeMs) {
                return respond(res, 403, 'Forbidden');
            }
            res.writeHead(200, { 'Content-Type': mimeTypes[type] || 'application/octet-stream' });
            res.end(content);
        } catch (error) {
            if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
                return respond(res, 404, 'File not found');
            }
            if (error.code === 'ELOOP' || error.code === 'EACCES' || error.code === 'EPERM') {
                return respond(res, 403, 'Forbidden');
            }
            return respond(res, 500, 'Internal server error');
        } finally {
            if (handle) await handle.close();
        }
    };
}

module.exports = { createStaticRequestHandler };
