#!/usr/bin/env node

import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'node:url';
import { loadSiteTemplates } from './lib/site-template-catalog.mjs';

const CHANGELOG_DIR = process.env.CHANGELOG_OUTPUT_DIR || './docs/site/public/changelog';


function getTemplateChangelog(filePath) {
  try {
    // Use git log to get the history of the specific file
    const output = execFileSync(
      'git',
      ['log', '--follow', '--pretty=format:%H|%ad|%s', '--date=short', '--', filePath],
      { encoding: 'utf8' }
    );
    
    const changes = output
      .split('\n')
      .filter(line => line.trim())
      .map(line => {
        const [hash, date, message] = line.split('|');
        return { hash, date, message };
      })
      .filter(change => {
        // Filter out merge commits and generic messages
        return !change.message.toLowerCase().includes('merge') &&
               change.message.trim().length > 0;
      });
    
    return changes;
  } catch (error) {
    console.warn('Could not get changelog for %s: %s', filePath, error.message);
    return [];
  }
}

function getTemplateId(filePath) {
  return path.basename(filePath, path.extname(filePath));
}

function checkedOutputDirectory(requested, create = false) {
  const absolute = path.resolve(requested);
  const parsed = path.parse(absolute);
  let current = parsed.root;
  for (const component of path.relative(parsed.root, absolute).split(path.sep).filter(Boolean)) {
    current = path.join(current, component);
    let entry;
    try {
      entry = fs.lstatSync(current);
    } catch (error) {
      if (error.code !== 'ENOENT' || !create) throw error;
      fs.mkdirSync(current);
      entry = fs.lstatSync(current);
    }
    if (!entry.isDirectory() || entry.isSymbolicLink() || fs.realpathSync(current) !== current) {
      throw new Error('Unsafe changelog output directory');
    }
  }
  return absolute;
}

function writeChangelog(directory, name, data) {
  if (path.basename(name) !== name || name === '.' || name === '..') throw new Error('Unsafe changelog filename');
  const output = path.join(checkedOutputDirectory(directory), name);
  try {
    const existing = fs.lstatSync(output);
    if (!existing.isFile() || existing.nlink !== 1 || existing.isSymbolicLink()) {
      throw new Error('Unsafe existing changelog output');
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const temporary = fs.mkdtempSync(path.join(directory, '.changelog-'));
  const staged = path.join(temporary, 'record.json');
  try {
    fs.writeFileSync(staged, data, { flag: 'wx', mode: 0o644 });
    checkedOutputDirectory(directory);
    checkedOutputDirectory(temporary);
    fs.renameSync(staged, output);
  } finally {
    // Do not recursively clean a directory that has been redirected.
    let safe = false;
    try { safe = checkedOutputDirectory(temporary) === temporary; } catch { /* leave an unsafe path untouched */ }
    if (safe) fs.rmSync(temporary, { recursive: true, force: true });
  }
}

export async function generateChangelogs({ outputDirectory = CHANGELOG_DIR, history = getTemplateChangelog } = {}) {
  outputDirectory = checkedOutputDirectory(outputDirectory, true);
  console.log('🔍 Finding template files...');
  const templateFiles = loadSiteTemplates().map(template => template.path);
  console.log(`📄 Found ${templateFiles.length} template files`);

  let generated = 0;
  
  for (const filePath of templateFiles) {
    const templateId = getTemplateId(filePath);

    
    console.log(`📝 Generating changelog for: ${templateId}`);
    
    const changes = history(filePath);
    
    const changelog = {
      templateId,
      filePath,
      lastUpdated: new Date().toISOString(),
      totalChanges: changes.length,
      changes
    };
    
    writeChangelog(outputDirectory, `${templateId}.json`, JSON.stringify(changelog, null, 2));
    generated++;
  }
  
  console.log(`✅ Generated ${generated} changelog files in ${outputDirectory}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  generateChangelogs().catch(error => {
    console.error('❌ Error generating changelogs:', error);
    process.exitCode = 1;
  });
}
