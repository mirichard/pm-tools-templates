const fs = require('node:fs');
const path = require('node:path');

function requireChild(root, target) {
    const absolute = path.resolve(target);
    const relative = path.relative(root, absolute);
    if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
        throw new Error('Project path escapes its permitted root');
    }
    return { absolute, relative };
}

function inspectDirectory(directory) {
    const stat = fs.lstatSync(directory);
    if (!stat.isDirectory() || fs.realpathSync(directory) !== directory) {
        throw new Error('Unsafe project directory');
    }
    return stat;
}

function sameInode(a, b) {
    return a.dev === b.dev && a.ino === b.ino;
}

function ensureDirectory(root, target, create = false) {
    const { absolute } = requireChild(root, target);
    const rootStat = inspectDirectory(root);
    let ancestor = absolute;
    for (;;) {
        try {
            inspectDirectory(ancestor);
            break;
        } catch (error) {
            if (error.code !== 'ENOENT' || !create || ancestor === root) throw error;
            ancestor = path.dirname(ancestor);
        }
    }
    if (create) fs.mkdirSync(absolute, { recursive: true });
    inspectDirectory(absolute);
    if (!sameInode(rootStat, inspectDirectory(root))) throw new Error('Project root changed');
    return absolute;
}

function simpleName(value) {
    if (typeof value !== 'string' || !value.trim() || value === '.' || value === '..' || value.includes('/') || value.includes('\\') || /^[A-Za-z]:/.test(value) || /[\x00-\x1f]/.test(value)) {
        throw new Error('A simple nonempty project filename is required');
    }
    return value;
}

// Use component-based destinations for generated project files. This enforces
// the path contract before composing a destination, so callers cannot supply
// path syntax or an implicit absolute target in a filename component.
function projectDestination(root, components) {
    if (!Array.isArray(components) || !components.length) {
        throw new Error('At least one project path component is required');
    }
    const validated = components.map(simpleName);
    return path.join(root, ...validated);
}

function createProjectDirectory(root, ...components) {
    return ensureDirectory(root, projectDestination(root, components), true);
}

function writeProjectComponents(root, components, content) {
    return writeProjectFile(root, projectDestination(root, components), content);
}

// Open and verify once; consumers that need metadata get it from the very
// descriptor that supplied the bounded bytes, not a second path-based stat.
function readTemplateRecord(root, relative, maxBytes = 4 * 1024 * 1024) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 4 * 1024 * 1024) {
        throw new Error('Invalid template byte limit');
    }
    if (typeof relative !== 'string' || path.isAbsolute(relative) || path.win32.isAbsolute(relative)
        || relative.split(/[\/\\]/).some(part => part === '..') || relative.includes('\0')) {
        throw new Error('Unsafe template path');
    }
    const { absolute } = requireChild(root, path.resolve(root, relative));
    try {
        const parent = ensureDirectory(root, path.dirname(absolute));
        const parentStat = inspectDirectory(parent);
        // Open first without following leaf links; check the descriptor and current
        // directory entry before reading, rather than trusting a check before open.
        const fd = fs.openSync(absolute, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
        try {
            const opened = fs.fstatSync(fd);
            const current = fs.lstatSync(absolute);
            if (!opened.isFile() || opened.nlink !== 1 || !current.isFile() || current.nlink !== 1
                || opened.dev !== current.dev || opened.ino !== current.ino || fs.realpathSync(absolute) !== absolute) {
                const error = new Error('Unsafe opened template file');
                error.code = 'UNSAFE_PROJECT_FILE';
                throw error;
            }
            if (!sameInode(parentStat, inspectDirectory(parent))) throw new Error('Template directory changed');
            if (opened.size > maxBytes) throw new Error(maxBytes === 4 * 1024 * 1024
                ? 'Template file exceeds 4 MiB' : 'Template file exceeds byte limit');
            const content = Buffer.alloc(opened.size);
            let offset = 0;
            while (offset < content.length) {
                const count = fs.readSync(fd, content, offset, content.length - offset, offset);
                if (count === 0) throw new Error('Template changed during read');
                offset += count;
            }
            const final = fs.fstatSync(fd);
            if (content.length !== opened.size || final.size !== opened.size || final.mtimeMs !== opened.mtimeMs ||
                !sameInode(final, fs.lstatSync(absolute)) || final.nlink !== 1 ||
                !sameInode(parentStat, inspectDirectory(parent))) throw new Error('Template changed during read');
            return { content, stats: final };
        } finally {
            fs.closeSync(fd);
        }
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
}

function readTemplate(root, relative) {
    return readTemplateRecord(root, relative)?.content ?? null;
}

function writeProjectFile(root, target, content) {
    const { absolute } = requireChild(root, target);
    const parent = ensureDirectory(root, path.dirname(absolute), true);
    const parentStat = inspectDirectory(parent);
    const flags = fs.constants.O_WRONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0);
    let fd;
    try {
        fd = fs.openSync(absolute, flags);
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        fd = fs.openSync(absolute, flags | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o666);
    }
    try {
        const opened = fs.fstatSync(fd);
        const current = fs.lstatSync(absolute);
        if (!opened.isFile() || opened.nlink !== 1 || !current.isFile() || current.nlink !== 1
            || opened.dev !== current.dev || opened.ino !== current.ino || fs.realpathSync(absolute) !== absolute) {
            throw new Error('Unsafe opened project file');
        }
        if (!sameInode(parentStat, inspectDirectory(parent))) throw new Error('Project directory changed');
        const bytes = Buffer.from(content);
        fs.ftruncateSync(fd, 0);
        let offset = 0;
        while (offset < bytes.length) {
            const written = fs.writeSync(fd, bytes, offset, bytes.length - offset, offset);
            if (written <= 0) throw new Error('Incomplete generated file write');
            offset += written;
        }
        const final = fs.fstatSync(fd);
        if (final.size !== bytes.length || final.nlink !== 1 || !sameInode(final, fs.lstatSync(absolute)) ||
            !sameInode(parentStat, inspectDirectory(parent))) throw new Error('Project output changed during write');
    } finally {
        fs.closeSync(fd);
    }
}

// The CLI permits an explicitly selected absolute or relative output location.
function initializeProjectRoot(selected) {
    const absolute = path.resolve(selected);
    return ensureDirectory(path.parse(absolute).root, absolute, true);
}

module.exports = { initializeProjectRoot, ensureDirectory, simpleName, readTemplate, readTemplateRecord, writeProjectFile, createProjectDirectory, writeProjectComponents };

