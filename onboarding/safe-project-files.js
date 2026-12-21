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
    if (typeof value !== 'string' || !value.trim() || value === '.' || value === '..' || /[\\/\\\\\x00]/.test(value)) {
        throw new Error('A simple nonempty project filename is required');
    }
    return value;
}

function readTemplate(root, relative) {
    if (typeof relative !== 'string' || path.isAbsolute(relative) || path.win32.isAbsolute(relative)
        || relative.split(/[\\/\\\\]/).some(part => part === '..') || relative.includes('\0')) {
        throw new Error('Unsafe template path');
    }
    const { absolute } = requireChild(root, path.resolve(root, relative));
    try {
        ensureDirectory(root, path.dirname(absolute));
        const before = fs.lstatSync(absolute);
        if (!before.isFile() || before.nlink !== 1 || fs.realpathSync(absolute) !== absolute) throw new Error('Unsafe template file');
        const fd = fs.openSync(absolute, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
        try {
            const opened = fs.fstatSync(fd);
            if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== before.dev || opened.ino !== before.ino) {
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

function writeProjectFile(root, target, content) {
    const { absolute } = requireChild(root, target);
    const parent = ensureDirectory(root, path.dirname(absolute), true);
    let before;
    try {
        before = fs.lstatSync(absolute);
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
    }
    if (before && (!before.isFile() || before.nlink !== 1 || before.isSymbolicLink())) throw new Error('Unsafe existing project file');
    const fd = fs.openSync(absolute, fs.constants.O_WRONLY | (fs.constants.O_NOFOLLOW || 0)
        | (fs.constants.O_NONBLOCK || 0) | (before ? 0 : fs.constants.O_CREAT | fs.constants.O_EXCL), 0o666);
    try {
        const opened = fs.fstatSync(fd);
        if (!opened.isFile() || opened.nlink !== 1 || (before && (opened.dev !== before.dev || opened.ino !== before.ino))) {
            throw new Error('Unsafe opened project file');
        }
        ensureDirectory(root, parent);
        fs.ftruncateSync(fd, 0);
        fs.writeFileSync(fd, content);
    } finally {
        fs.closeSync(fd);
    }
}

module.exports = { ensureDirectory, simpleName, readTemplate, writeProjectFile };
