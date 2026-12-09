import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES = 50 * 1024 * 1024;
const MAX_FILES = 5000;
const MAX_DEPTH = 8;
const IGNORED_DIRS = new Set(['.git', 'dist', 'out', 'build', 'coverage', '.cache', '.next', 'node_modules']);

function stripJsonc(text) {
    return text
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/.*$/gm, '$1')
        .replace(/,(\s*[}\]])/g, '$1');
}

function readJsonSafe(filePath) {
    try {
        if (!fs.existsSync(filePath)) return null;
        return JSON.parse(stripJsonc(fs.readFileSync(filePath, 'utf8')));
    } catch (e) {
        return null;
    }
}

export async function scan(root) {
    const result = { tsconfig: null, packageJson: null, files: [], skipped: 0, bytes: 0 };
    if (!root) return result;

    const rootLower = path.resolve(root).toLowerCase();
    const tsconfigPath = path.join(root, 'tsconfig.json');
    const jsconfigPath = path.join(root, 'jsconfig.json');
    result.tsconfig = readJsonSafe(fs.existsSync(tsconfigPath) ? tsconfigPath : jsconfigPath);
    result.packageJson = readJsonSafe(path.join(root, 'package.json'));

    const files = [];
    const seenReal = new Set();
    let totalBytes = 0;

    const addFile = (fullPath) => {
        if (files.length >= MAX_FILES) {
            result.skipped += 1;
            return;
        }
        try {
            const real = fs.realpathSync(fullPath);
            if (!real.toLowerCase().startsWith(rootLower)) {
                result.skipped += 1;
                return;
            }
            if (seenReal.has(real)) return;
            const stat = fs.statSync(fullPath);
            if (!stat.isFile() || stat.size > MAX_FILE_BYTES) {
                result.skipped += 1;
                return;
            }
            if (totalBytes + stat.size > MAX_TOTAL_BYTES) {
                result.skipped += 1;
                return;
            }
            seenReal.add(real);
            const content = fs.readFileSync(fullPath, 'utf8');
            totalBytes += stat.size;
            files.push({ path: fullPath, fileUri: pathToFileURL(fullPath).href, size: stat.size, content });
        } catch (e) {
            result.skipped += 1;
        }
    };

    const walk = (dir, depth) => {
        if (depth > MAX_DEPTH || files.length >= MAX_FILES) return;
        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch (e) {
            return;
        }
        for (const entry of entries) {
            if (entry.isDirectory()) {
                if (IGNORED_DIRS.has(entry.name)) continue;
                walk(path.join(dir, entry.name), depth + 1);
            } else if (entry.isFile() && entry.name.endsWith('.d.ts')) {
                addFile(path.join(dir, entry.name));
            }
        }
    };

    walk(root, 0);

    const atTypesDir = path.join(root, 'node_modules', '@types');
    if (fs.existsSync(atTypesDir)) {
        let packages = [];
        try {
            packages = fs.readdirSync(atTypesDir, { withFileTypes: true }).filter(entry => entry.isDirectory());
        } catch (e) {}
        for (const pkg of packages) {
            const pkgDir = path.join(atTypesDir, pkg.name);
            const pkgJson = readJsonSafe(path.join(pkgDir, 'package.json'));
            const entryRel = (pkgJson && (pkgJson.types || pkgJson.typings)) || 'index.d.ts';
            const entryPath = path.join(pkgDir, entryRel);
            if (fs.existsSync(entryPath)) {
                addFile(entryPath);
            } else {
                const fallback = path.join(pkgDir, 'index.d.ts');
                if (fs.existsSync(fallback)) addFile(fallback);
            }
        }
    }

    if (result.packageJson && (result.packageJson.types || result.packageJson.typings)) {
        const pkgTypePath = path.join(root, result.packageJson.types || result.packageJson.typings);
        if (fs.existsSync(pkgTypePath)) addFile(pkgTypePath);
    }

    result.files = files;
    result.bytes = totalBytes;
    return result;
}