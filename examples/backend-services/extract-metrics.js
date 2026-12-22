const fs = require('fs');
const path = require('path');

// The legacy and canonical entrypoints select their own existing scan roots.
async function runMetrics(baseDirectory = path.join(__dirname, '..')) {
    const rootDir = fs.realpathSync(baseDirectory);
    // Fail without replacing existing metrics when the input exceeds the supported budget.
    const maxTemplateBytes = 2 * 1024 * 1024;
    const maxEntries = 20000;
    const maxDepth = 64;
    let visitedEntries = 0;
    let totalBytes = 0;
    const maxTotalBytes = 128 * 1024 * 1024;
    const outputFilePath = path.join(rootDir, 'public', 'metrics', 'curation-metrics.json');

    // Reject redirected directory components, including the top-level scan roots.
    function safeDirectory(dir, create = false) {
        const relative = path.relative(rootDir, dir);
        if (path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep)) {
            throw new Error('Metrics directory outside repository root');
        }
        let current = rootDir;
        for (const component of relative.split(path.sep).filter(Boolean)) {
            current = path.join(current, component);
            let entry;
            try {
                entry = fs.lstatSync(current);
            } catch (error) {
                if (error.code !== 'ENOENT') throw error;
                if (!create) return false;
                fs.mkdirSync(current);
                entry = fs.lstatSync(current);
            }
            if (!entry.isDirectory() || entry.isSymbolicLink() || fs.realpathSync(current) !== current) return false;
        }
        return true;
    }

    // The content reader accepts no filename: revalidate the already-open
    // inode, then enforce the byte budget even if the file grows.
    async function readVerifiedTemplate(handle, expected) {
        const stats = await handle.stat();
        if (!stats.isFile() || stats.nlink !== 1 ||
            stats.dev !== expected.dev || stats.ino !== expected.ino) return null;
        if (stats.size > maxTemplateBytes) throw new Error('Metrics template exceeds byte limit');
        const buffer = Buffer.alloc(Math.min(maxTemplateBytes + 1, Math.max(stats.size + 1, 4096)));
        const chunks = [];
        let bytes = 0;
        for (;;) {
            const { bytesRead: count } = await handle.read(buffer, 0, Math.min(buffer.length, maxTemplateBytes + 1 - bytes), null);
            if (!count) break;
            bytes += count;
            totalBytes += count;
            if (bytes > maxTemplateBytes || totalBytes > maxTotalBytes) {
                throw new Error('Metrics input exceeds byte limit');
            }
            chunks.push(Buffer.from(buffer.subarray(0, count)));
        }
        return { content: Buffer.concat(chunks).toString('utf8'), stats };
    }

    async function readTemplate(filePath) {
        if (!safeDirectory(path.dirname(filePath))) return null;
        // Open without following leaf links or waiting on special files, then validate
        // the opened object and the current path. No earlier file-type check is trusted.
        let handle;
        try {
            handle = await fs.promises.open(filePath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
        } catch (error) {
            if (error.code === 'ELOOP' || error.code === 'ENOENT' || error.code === 'ENXIO') return null;
            throw error;
        }
        try {
            const stats = await handle.stat();
            const current = fs.lstatSync(filePath);
            if (!stats.isFile() || stats.nlink !== 1 || !current.isFile() || current.nlink !== 1
                || stats.dev !== current.dev || stats.ino !== current.ino
                || !safeDirectory(path.dirname(filePath)) || fs.realpathSync(filePath) !== filePath) return null;
            return await readVerifiedTemplate(handle, stats);
        } finally {
            await handle.close();
        }
    }

    function writeMetrics(metrics) {
        const outputDir = path.dirname(outputFilePath);
        if (!safeDirectory(outputDir, true)) throw new Error('Unsafe metrics output directory');
        try {
            const existing = fs.lstatSync(outputFilePath);
            if (!existing.isFile() || existing.nlink !== 1 || existing.isSymbolicLink()) {
                throw new Error('Unsafe metrics output file');
            }
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }
        const temporary = fs.mkdtempSync(path.join(outputDir, '.metrics-'));
        try {
            const staged = path.join(temporary, 'metrics.json');
            fs.writeFileSync(staged, JSON.stringify(metrics, null, 2), { flag: 'wx', mode: 0o644 });
            if (!safeDirectory(outputDir) || !safeDirectory(temporary)) throw new Error('Metrics output redirected');
            fs.renameSync(staged, outputFilePath);
        } finally {
            if (safeDirectory(temporary)) fs.rmSync(temporary, { recursive: true, force: true });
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

    async function extractMetadata(filePath, relativePath) {
        const opened = await readTemplate(filePath);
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

    async function findMarkdownFiles(dir, baseDir = dir, depth = 0) {
        if (depth > maxDepth) throw new Error('Metrics directory depth limit exceeded');
        const results = [];
        if (!safeDirectory(dir)) return results;
        // Stream entries rather than allocating the entire directory listing.
        // The async directory iterator closes its handle on exit and errors.
        const directory = await fs.promises.opendir(dir);
        for await (const entry of directory) {
            if (++visitedEntries > maxEntries) throw new Error('Metrics directory entry limit exceeded');
            const file = entry.name;
            const filePath = path.join(dir, file);
            if (entry.isSymbolicLink()) continue;
            if (entry.isDirectory()) {
                results.push(...await findMarkdownFiles(filePath, baseDir, depth + 1));
            } else if (entry.isFile() && file.endsWith('.md') && !file.startsWith('README')) {
                results.push({ filePath, relativePath: path.relative(baseDir, filePath) });
            }
        }
        return results;
    }

    async function gatherTemplateData() {
        const allTemplates = [];
        for (const dir of templateDirs) {
            const fullPath = path.join(rootDir, dir);
            if (safeDirectory(fullPath)) {
                console.log(`Scanning directory: ${dir}`);
                const files = await findMarkdownFiles(fullPath, rootDir);
                let count = 0;
                for (const { filePath, relativePath } of files) {
                    const template = await extractMetadata(filePath, relativePath);
                    if (template) { allTemplates.push(template); count++; }
                }
                console.log(`Found ${count} templates in ${dir}`);
            } else {
                console.log(`Directory not found: ${dir}`);
            }
        }
        return allTemplates;
    }

    async function generateMetricsJson() {
        const templates = await gatherTemplateData();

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

    await generateMetricsJson();
}

if (require.main === module) {
    runMetrics().catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { runMetrics };
