const DEGRADE_THRESHOLD_BYTES = 10 * 1024;

const LSPIncrementalSyncCalculator = {
    calculateIncrementalChanges(event) {
        try {
            const changes = event.changes || [];
            const result = [];
            for (const change of changes) {
                const range = change.range;
                if (!range) continue;
                result.push({
                    range: {
                        start: {
                            line: range.startLineNumber - 1,
                            character: range.startColumn - 1,
                        },
                        end: {
                            line: range.endLineNumber - 1,
                            character: range.endColumn - 1,
                        },
                    },
                    text: change.text || '',
                });
            }
            return result.length > 0 ? result : null;
        } catch (e) {
            return null;
        }
    },

    shouldDegradeToFullSync(changes) {
        try {
            let totalSize = 0;
            for (const change of changes) {
                totalSize += (change.text || '').length;
            }
            return totalSize >= DEGRADE_THRESHOLD_BYTES;
        } catch (e) {
            return true;
        }
    },
};

if (typeof window !== 'undefined') {
    window.LSPIncrementalSyncCalculator = LSPIncrementalSyncCalculator;
}