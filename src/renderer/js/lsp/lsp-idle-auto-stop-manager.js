const IDLE_TIMEOUT_MS = 5 * 60 * 1000;

const LSPIdleAutoStopManager = {
    _openFileCounts: new Map(),
    _idleTimers: new Map(),

    onFileOpened(language, filePath) {
        const count = this._openFileCounts.get(language) || 0;
        this._openFileCounts.set(language, count + 1);
        this._cancelIdleTimer(language);
    },

    onFileClosed(language, filePath) {
        const count = this._openFileCounts.get(language) || 0;
        if (count > 0) {
            this._openFileCounts.set(language, count - 1);
        }
        if (this._openFileCounts.get(language) === 0) {
            this._startIdleTimer(language);
        }
    },

    _startIdleTimer(language) {
        this._cancelIdleTimer(language);
        const timer = setTimeout(() => {
            if (this._openFileCounts.get(language) === 0) {
                if (window.LSPServerStatusManager) {
                    window.LSPServerStatusManager.stopServer(language);
                }
            }
            this._idleTimers.delete(language);
        }, IDLE_TIMEOUT_MS);
        this._idleTimers.set(language, timer);
    },

    _cancelIdleTimer(language) {
        if (this._idleTimers.has(language)) {
            clearTimeout(this._idleTimers.get(language));
            this._idleTimers.delete(language);
        }
    },

    getIdleStatus(language) {
        const isIdle = this._idleTimers.has(language);
        return {
            isIdle,
            remainingMs: isIdle ? IDLE_TIMEOUT_MS : 0,
        };
    },
};

if (typeof window !== 'undefined') {
    window.LSPIdleAutoStopManager = LSPIdleAutoStopManager;
}