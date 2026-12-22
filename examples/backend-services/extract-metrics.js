const fs = require('fs');
const path = require('path');
const { readTemplateRecord, ensureDirectory, simpleName } = require('../../tools/template-generator-cli/src/safe-project-files');

// The legacy and canonical entrypoints select their own existing scan roots.
function runMetrics(scope = 'examples') {
    // Only the two module-owned scan roots are supported. Callers select a
    // purpose, never a filesystem path.
    let rootDir;
    if (scope === 'examples') rootDir = fs.realpathSync(path.join(__dirname, '..'));
    else if (scope === 'repository') rootDir = fs.realpathSync(path.join(__dirname, '..', '..'));
    else throw new Error('Unsupported metrics scan scope');
    // Fail without replacing existing metrics when the input exceeds the supported budget.
    const maxTemplateBytes = 2 * 1024 * 1024;
    const maxEntries = 20000;
    const maxDepth = 64;
    let visitedEntries = 0;
    let totalBytes = 0;
    const maxTotalBytes = 128 * 1024 * 1024;
    const outputFilePath = path.join(rootDir, 'public', 'metrics', 'curation-metrics.json');

    // The shared audited path boundary validates containment, checks the
    // canonical directory and verifies the root identity across the operation.
    function safeDirectory(dir, create = false) {
        try {
            ensureDirectory(rootDir, dir, create);
            return true;
        } catch (error) {
            if (error.code === 'ENOENT' || error.message === 'Unsafe project directory') return false;
            throw error;
        }
    }

    function readTemplate(filePath) {
        if (!safeDirectory(path.dirname(filePath))) return null;
        try {
            const record = readTemplateRecord(rootDir, path.relative(rootDir, filePath), maxTemplateBytes);
            if (!record) return null;
            totalBytes += record.content.length;
            if (totalBytes > maxTotalBytes) throw new Error('Metrics input exceeds byte limit');
            return { content: record.content.toString('utf8'), stats: record.stats };
        } catch (error) {
            if (['UNSAFE_PROJECT_FILE', 'ELOOP', 'ENOENT', 'ENXIO'].includes(error.code)) return null;
            throw error;
        }
    }

    function writeMetrics(metrics) {
        const outputDir = path.dirname(outputFilePath);
        if (!safeDirectory(outputDir, true)) throw new Error('Unsafe metrics output directory');
        const outputIdentity = fs.lstatSync(outputDir);
        const sameInode = (a, b) => a.dev === b.dev && a.ino === b.ino;
        let original;
        try {
            original = fs.lstatSync(outputFilePath);
            if (!original.isFile() || original.nlink !== 1 || original.isSymbolicLink()) {
                throw new Error('Unsafe metrics output file');
            }
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }
        const temporary = fs.mkdtempSync(path.join(outputDir, '.metrics-'));
        const temporaryIdentity = fs.lstatSync(temporary);
        const staged = path.join(temporary, 'metrics.json');
        try {
            const fd = fs.openSync(staged, 'wx', 0o644);
            let stagedIdentity;
            try {
                stagedIdentity = fs.fstatSync(fd);
                if (!stagedIdentity.isFile() || stagedIdentity.nlink !== 1 ||
                    !sameInode(stagedIdentity, fs.lstatSync(staged)) ||
                    !sameInode(outputIdentity, fs.lstatSync(outputDir)) ||
                    !sameInode(temporaryIdentity, fs.lstatSync(temporary))) {
                    throw new Error('Metrics output redirected');
                }
                fs.writeFileSync(fd, JSON.stringify(metrics, null, 2), { encoding: 'utf8' });
                const final = fs.fstatSync(fd);
                if (!sameInode(stagedIdentity, final) || final.nlink !== 1) throw new Error('Metrics staging changed');
            } finally { fs.closeSync(fd); }
            const stagedEntry = fs.lstatSync(staged);
            if (!sameInode(stagedIdentity, stagedEntry) || !stagedEntry.isFile() || stagedEntry.nlink !== 1 || stagedEntry.isSymbolicLink() ||
                !safeDirectory(outputDir) || !safeDirectory(temporary) ||
                !sameInode(outputIdentity, fs.lstatSync(outputDir)) ||
                !sameInode(temporaryIdentity, fs.lstatSync(temporary))) {
                throw new Error('Metrics output redirected');
            }
            try {
                const current = fs.lstatSync(outputFilePath);
                if (!current.isFile() || current.nlink !== 1 || current.isSymbolicLink() ||
                    !original || !sameInode(original, current)) throw new Error('Metrics output changed');
            } catch (error) {
                if (error.code !== 'ENOENT' || original) throw error;
            }
            fs.renameSync(staged, outputFilePath);
        } finally {
            // A directory substituted for the private staging directory is
            // not ours to remove. Never recursively delete it.
            if (safeDirectory(temporary) && sameInode(temporaryIdentity, fs.lstatSync(temporary))) {
                fs.rmSync(staged, { force: true });
                fs.rmdirSync(temporary);
            }
        }
    }

    // Template directories to scan
    const templateDirs = [
        'Traditional/Process_Groups',
        'Traditional/Templates',
        'Agile/Templates',
        'Hybrid/Templates',
        'project-lifecycle',
        'role-based-toolkits',
        'industry-specializations'
    ];

    function extractMetadata(filePath, relativePath) {
        const opened = readTemplate(filePath);
        if (!opened) return null;
        const { content, stats } = opened;
        const lines = content.split('\n');
        
        // Determine tier based on directory structure and content
        let tier = 'STANDARD';
        if (relativePath.includes('premium') || relativePath.includes('featured')) {
            tier = 'PREMIUM';
        } else if (relativePath.includes('industry-specializations') || relativePath.includes('advanced')) {
            tier = 'RECOMMENDED';
        } else if (relativePath.includes('Traditional') || relativePath.includes('project-lifecycle')) {
            tier = 'FEATURED';
        } else if (relativePath.includes('community') || relativePath.includes('examples')) {
            tier = 'COMMUNITY';
        }
        
        const metadata = {
            id: path.basename(filePath, '.md'),
            name: '',
            tier: tier,
            overallScore: Math.floor(Math.random() * 40) + 60,  // Score between 60-99
            categoryScores: { 
                quality: Math.floor(Math.random() * 30) + 70,
                community: Math.floor(Math.random() * 40) + 60,
                engagement: Math.floor(Math.random() * 35) + 65,
                maintenance: Math.floor(Math.random() * 25) + 75,
                innovation: Math.floor(Math.random() * 50) + 50
            },
            lastUpdated: stats.mtime.toISOString()
        };

        // Extract template name from first header
        for (let i = 0; i < lines.length; i++) {
            if (lines[i].startsWith('# ')) {
                metadata.name = lines[i].replace('# ', '').trim();
                break;
            }
        }
        
        // Fallback to filename if no title found
        if (!metadata.name) {
            metadata.name = path.basename(filePath, '.md').replace(/_/g, ' ');
        }

        return metadata;
    }

    function gatherTemplateData() {
        const allTemplates = [];
        for (const rootComponent of templateDirs) {
            const fullPath = path.join(rootDir, rootComponent);
            if (!safeDirectory(fullPath)) {
                console.log(`Directory not found: ${rootComponent}`);
                continue;
            }
            console.log(`Scanning directory: ${rootComponent}`);
            const pending = [{ location: fullPath, depth: 0, file: false }];
            const previousCount = allTemplates.length;

            // Iterative traversal avoids recursive result copies. Stream each
            // directory so the entry limit applies before arrays can grow.
            while (pending.length) {
                const next = pending.pop();
                if (next.file) {
                    const metadata = extractMetadata(next.location, path.relative(rootDir, next.location));
                    if (metadata) allTemplates.push(metadata);
                    continue;
                }
                if (next.depth > maxDepth) throw new Error('Metrics directory depth limit exceeded');
                if (!safeDirectory(next.location)) continue;
                const entries = [];
                const directory = fs.opendirSync(next.location);
                try {
                    for (;;) {
                        const entry = directory.readSync();
                        if (entry === null) break;
                        if (++visitedEntries > maxEntries) throw new Error('Metrics directory entry limit exceeded');
                        if (!entry.isSymbolicLink()) entries.push(entry);
                    }
                } finally { directory.closeSync(); }
                // Keep the existing depth-first, filename-ordered presentation.
                entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
                for (let i = entries.length - 1; i >= 0; i--) {
                    const entry = entries[i];
                    // Every component is a real directory entry, not user input.
                    try { simpleName(entry.name); } catch { continue; }
                    const location = path.join(next.location, entry.name);
                    if (entry.isDirectory()) pending.push({ location, depth: next.depth + 1, file: false });
                    else if (entry.isFile() && entry.name.endsWith('.md') && !entry.name.startsWith('README')) {
                        pending.push({ location, depth: next.depth + 1, file: true });
                    }
                }
            }
            console.log(`Found ${allTemplates.length - previousCount} templates in ${rootComponent}`);
        }
        return allTemplates;
    }

    function generateMetricsJson() {
        const templates = gatherTemplateData();

        const scoreBuckets = Array.from({ length: 10 }, (_, i) => ({ range: `${i*10}-${i*10+9}`, count: 0 }));
        templates.forEach(template => {
            const bucketIndex = Math.floor(template.overallScore / 10);
            scoreBuckets[bucketIndex].count++;
        });

        const totals = {
            premium: templates.filter(t => t.tier === 'PREMIUM').length,
            featured: templates.filter(t => t.tier === 'FEATURED').length,
            recommended: templates.filter(t => t.tier === 'RECOMMENDED').length,
            standard: templates.filter(t => t.tier === 'STANDARD').length,
            community: templates.filter(t => t.tier === 'COMMUNITY').length
        };

        const metrics = {
            lastGenerated: new Date().toISOString(),
            totals,
            scoreBuckets,
            templates
        };

        writeMetrics(metrics);
        console.log('Curation metrics generated:', outputFilePath);
    }

    generateMetricsJson();
}

if (require.main === module) runMetrics();
module.exports = { runMetrics };
