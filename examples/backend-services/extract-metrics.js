const fs = require('fs');
const path = require('path');
const { readTemplateRecord } = require('../../tools/template-generator-cli/src/safe-project-files');

// The legacy and canonical entrypoints select their own existing scan roots.
function runMetrics(baseDirectory = path.join(__dirname, '..')) {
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

    function findMarkdownFiles(dir, baseDir = dir, depth = 0) {
        if (depth > maxDepth) throw new Error('Metrics directory depth limit exceeded');
        let results = [];
        if (!safeDirectory(dir)) return results;
        const list = fs.readdirSync(dir, { withFileTypes: true });
        
        visitedEntries += list.length;
        if (visitedEntries > maxEntries) throw new Error('Metrics directory entry limit exceeded');
        list.forEach(entry => {
            const file = entry.name;
            const filePath = path.join(dir, file);
            if (entry.isSymbolicLink()) return;
            
            if (entry.isDirectory()) {
                results = results.concat(findMarkdownFiles(filePath, baseDir, depth + 1));
            } else if (entry.isFile() && file.endsWith('.md') && !file.startsWith('README')) {
                const relativePath = path.relative(baseDir, filePath);
                results.push({ filePath, relativePath });
            }
        });
        
        return results;
    }

    function gatherTemplateData() {
        let allTemplates = [];
        
        templateDirs.forEach(dir => {
            const fullPath = path.join(rootDir, dir);
            if (safeDirectory(fullPath)) {
                console.log(`Scanning directory: ${dir}`);
                const files = findMarkdownFiles(fullPath, rootDir);
                const templates = files.map(({ filePath, relativePath }) => 
                    extractMetadata(filePath, relativePath)
                ).filter(Boolean);
                allTemplates = allTemplates.concat(templates);
                console.log(`Found ${templates.length} templates in ${dir}`);
            } else {
                console.log(`Directory not found: ${dir}`);
            }
        });
        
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
