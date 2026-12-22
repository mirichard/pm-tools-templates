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

function ensureDirectory(root, target, create = false) {
    const { relative } = requireChild(root, target);
    if (fs.realpathSync(root) !== root || !fs.lstatSync(root).isDirectory()) throw new Error('Unsafe project root');
    let current = root;
    for (const part of relative.split(path.sep).filter(Boolean)) {
        current = path.join(current, part);
        let entry;
        try {
            entry = fs.lstatSync(current);
        } catch (error) {
            if (error.code !== 'ENOENT' || !create) throw error;
            fs.mkdirSync(current);
            entry = fs.lstatSync(current);
        }
        if (!entry.isDirectory() || entry.isSymbolicLink() || fs.realpathSync(current) !== current) {
            throw new Error('Unsafe project directory');
        }
    }
    return current;
}

function simpleName(value) {
    if (typeof value !== 'string' || !value.trim() || value === '.' || value === '..' || value.includes('/') || value.includes('\\') || value.includes('\0')) {
        throw new Error('A simple nonempty project filename is required');
    }
    return value;
}

function readTemplate(root, relative) {
    if (typeof relative !== 'string' || path.isAbsolute(relative) || path.win32.isAbsolute(relative)
        || relative.split(/[\/\\]/).some(part => part === '..') || relative.includes('\0')) {
        throw new Error('Unsafe template path');
    }
    const { absolute } = requireChild(root, path.resolve(root, relative));
    try {
        ensureDirectory(root, path.dirname(absolute));
        // Open first without following leaf links; check the descriptor and current
        // directory entry before reading, rather than trusting a check before open.
        const fd = fs.openSync(absolute, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
        try {
            const opened = fs.fstatSync(fd);
            const current = fs.lstatSync(absolute);
            if (!opened.isFile() || opened.nlink !== 1 || !current.isFile() || current.nlink !== 1
                || opened.dev !== current.dev || opened.ino !== current.ino || fs.realpathSync(absolute) !== absolute) {
                throw new Error('Unsafe opened template file');
            }
            ensureDirectory(root, path.dirname(absolute));
            return fs.readFileSync(fd);
        } finally {
            fs.closeSync(fd);
        }
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
}

// A caller may choose a canonical project root, but any child path is derived
// from validated, nonempty name components. Do not expose the internal
// absolute-path directory walker as a public creation API.
function childPath(root, components) {
    if (!Array.isArray(components) || !components.length) throw new Error('Generated path requires safe path components');
    const names = components.map(value => {
        const name = simpleName(value);
        if (path.win32.parse(name).root || (process.platform === 'win32' && (name.includes(':') || /[. ]$/.test(name)))) {
            throw new Error('Unsafe generated filename component');
        }
        return name;
    });
    return requireChild(root, path.resolve(root, ...names)).absolute;
}

function createProjectDirectory(root, components) {
    return ensureDirectory(root, childPath(root, components), true);
}

function writeProjectFile(root, components, content) {
    const absolute = childPath(root, components);
    const parent = ensureDirectory(root, path.dirname(absolute), true);
    const flags = fs.constants.O_WRONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0);
    let fd;
    try {
        fd = fs.openSync(absolute, flags);
    } catch (error) {
        if (error.code === 'ELOOP') throw new Error('Unsafe existing project file');
        if (error.code !== 'ENOENT') throw error;
        fd = fs.openSync(absolute, flags | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o666);
    }
    try {
        const opened = fs.fstatSync(fd);
        const current = fs.lstatSync(absolute);
        if (!opened.isFile() || opened.nlink !== 1 || !current.isFile() || current.nlink !== 1 ||
            opened.dev !== current.dev || opened.ino !== current.ino || fs.realpathSync(absolute) !== absolute) {
            throw new Error('Unsafe opened project file');
        }
        ensureDirectory(root, parent);
        fs.ftruncateSync(fd, 0);
        fs.writeFileSync(fd, content);
    } finally {
        fs.closeSync(fd);
    }
}

module.exports = { createProjectDirectory, simpleName, readTemplate, writeProjectFile };
