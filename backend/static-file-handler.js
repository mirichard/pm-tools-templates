const fs = require('fs');
const path = require('path');

const SAFE_SEGMENT_REGEX = /^[A-Za-z0-9._-]+$/;

function isContained(parentPath, childPath) {
    const relativePath = path.relative(parentPath, childPath);
    return relativePath && !relativePath.startsWith('..') && !path.isAbsolute(relativePath) || relativePath === '';
}

function validateSegments(relativePath) {
    const rawSegments = relativePath.split('/');
    const validatedSegments = [];

    for (const segment of rawSegments) {
        if (segment === '' || segment === '.' || segment === '..') {
            return null;
        }

        if (segment.includes('\0')) {
            return null;
        }

        if (segment.includes('/') || segment.includes('\\')) {
            return null;
        }

        if (path.basename(segment) !== segment) {
            return null;
        }

        if (!SAFE_SEGMENT_REGEX.test(segment)) {
            return null;
        }

        validatedSegments.push(segment);
    }

    return validatedSegments;
}

function resolveRequestTarget(repoRoot, normalizedPathname) {
    const curationRoot = path.resolve(repoRoot, 'curation-dashboard');
    const publicRoot = path.resolve(repoRoot, 'public');

    if (normalizedPathname === '/') {
        return {
            staticRoot: curationRoot,
            relativePath: 'index.html'
        };
    }

    if (normalizedPathname.startsWith('/public/')) {
        return {
            staticRoot: publicRoot,
            relativePath: normalizedPathname.slice('/public/'.length)
        };
    }

    if (normalizedPathname.startsWith('/curation-dashboard/')) {
        return {
            staticRoot: curationRoot,
            relativePath: normalizedPathname.slice('/curation-dashboard/'.length)
        };
    }

    return {
        staticRoot: curationRoot,
        relativePath: normalizedPathname.replace(/^\/+/, '')
    };
}

function createStaticRequestHandler(options) {
    const { repoRoot, mimeTypes } = options;

    return async (req, res) => {
        let decodedPathname;

        try {
            const rawUrl = typeof req.url === 'string' ? req.url : '/';
            const pathOnly = rawUrl.split('?')[0].split('#')[0] || '/';
            const pathname = pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`;
            decodedPathname = decodeURIComponent(pathname);
        } catch (error) {
            res.writeHead(400, { 'Content-Type': 'text/plain' });
            res.end('Bad request');
            return;
        }

        const normalizedPathname = decodedPathname.replace(/\\/g, '/');
        const { staticRoot, relativePath } = resolveRequestTarget(repoRoot, normalizedPathname);
        const validatedSegments = validateSegments(relativePath);

        if (!validatedSegments) {
            res.writeHead(403, { 'Content-Type': 'text/plain' });
            res.end('Forbidden');
            return;
        }

        const resolvedFilePath = path.resolve(staticRoot, ...validatedSegments);

        if (!isContained(staticRoot, resolvedFilePath)) {
            res.writeHead(403, { 'Content-Type': 'text/plain' });
            res.end('Forbidden');
            return;
        }

        const extName = path.extname(resolvedFilePath).toLowerCase();
        const contentType = mimeTypes[extName] || 'application/octet-stream';

        let handle;
        try {
            // The two configured directories themselves must be actual repository
            // directories; a symlink at the root would otherwise redefine the boundary.
            const realRepoRoot = await fs.promises.realpath(repoRoot);
            const expectedRoot = path.resolve(realRepoRoot, path.basename(staticRoot));
            const rootStat = await fs.promises.lstat(staticRoot);
            const realStaticRoot = await fs.promises.realpath(staticRoot);

            if (!rootStat.isDirectory() || rootStat.isSymbolicLink() || realStaticRoot !== expectedRoot) {
                res.writeHead(403, { 'Content-Type': 'text/plain' });
                res.end('Forbidden');
                return;
            }

            const realFilePath = await fs.promises.realpath(resolvedFilePath);
            if (!isContained(realStaticRoot, realFilePath)) {
                res.writeHead(403, { 'Content-Type': 'text/plain' });
                res.end('Forbidden');
                return;
            }

            // Read only a verified regular inode. Nonblocking open avoids waiting
            // indefinitely on a FIFO; nofollow rejects a newly substituted leaf link.
            const { O_RDONLY, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = fs.constants;
            handle = await fs.promises.open(realFilePath, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
            const opened = await handle.stat();
            const currentPath = await fs.promises.realpath(realFilePath);
            const current = await fs.promises.stat(currentPath);
            const currentRoot = await fs.promises.realpath(staticRoot);
            if (!opened.isFile() || opened.nlink !== 1 || !current.isFile() ||
                current.nlink !== 1 || opened.dev !== current.dev || opened.ino !== current.ino ||
                currentRoot !== realStaticRoot || !isContained(realStaticRoot, currentPath)) {
                res.writeHead(403, { 'Content-Type': 'text/plain' });
                res.end('Forbidden');
                return;
            }

            const content = await handle.readFile();
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(content, 'utf-8');
        } catch (error) {
            if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
                res.writeHead(404, { 'Content-Type': 'text/plain' });
                res.end('File not found');
            } else if (error.code === 'ELOOP') {
                res.writeHead(403, { 'Content-Type': 'text/plain' });
                res.end('Forbidden');
            } else {
                res.writeHead(500, { 'Content-Type': 'text/plain' });
                res.end('Internal server error');
            }
        } finally {
            if (handle) await handle.close();
        }
    };
}

module.exports = {
    createStaticRequestHandler
};
