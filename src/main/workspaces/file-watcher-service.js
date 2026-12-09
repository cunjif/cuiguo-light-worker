import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const IGNORED_SEGMENTS = new Set(['node_modules', '.git', 'dist', 'out', '.cache', '.next']);

let activeWatcher = null;
let activeRoot = null;

export function startWatching(rootPath, onEvent) {
    stopWatching();
    if (!rootPath) return { success: false, error: 'rootPath is required' };
    try {
        activeRoot = rootPath;
        activeWatcher = fs.watch(rootPath, { recursive: true }, (eventType, filename) => {
            if (!filename) return;
            const segments = String(filename).split(/[\\/]/);
            if (segments.some(segment => IGNORED_SEGMENTS.has(segment))) return;

            const fullPath = path.join(rootPath, String(filename));
            let type = 2;
            if (eventType === 'rename') {
                type = fs.existsSync(fullPath) ? 1 : 3;
            }
            try {
                onEvent(pathToFileURL(fullPath).href, type);
            } catch (e) {}
        });
        return { success: true };
    } catch (e) {
        activeWatcher = null;
        activeRoot = null;
        return { success: false, error: String(e) };
    }
}

export function stopWatching() {
    if (activeWatcher) {
        try { activeWatcher.close(); } catch (e) {}
        activeWatcher = null;
    }
    activeRoot = null;
    return { success: true };
}