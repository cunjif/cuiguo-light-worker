const FILE_CHANGE_DEBOUNCE_MS = 500;

const LSPFileWatcherManager = {
    _watchers: new Map(),
    _debounceTimers: new Map(),
    _pendingChanges: new Map(),
    _unsubscribe: null,

    async startWatching(workspacePath) {
        try {
            this.stopWatching();
            if (!workspacePath) return;
            this._watchers.set(workspacePath, { workspacePath, active: true });

            if (window.workspaceAPI && window.workspaceAPI.watchStart) {
                await window.workspaceAPI.watchStart(workspacePath);
            }

            if (!this._unsubscribe && window.workspaceAPI && window.workspaceAPI.onFileChanged) {
                this._unsubscribe = window.workspaceAPI.onFileChanged((data) => {
                    if (!data || !data.uri) return;
                    this.notifyFileChange(data.uri, data.type || 2);
                });
            }
        } catch (e) {}
    },

    stopWatching() {
        for (const [, watcher] of this._watchers) {
            watcher.active = false;
        }
        this._watchers.clear();
        for (const [, timer] of this._debounceTimers) {
            clearTimeout(timer);
        }
        this._debounceTimers.clear();
        this._pendingChanges.clear();

        try {
            if (window.workspaceAPI && window.workspaceAPI.watchStop) {
                window.workspaceAPI.watchStop();
            }
        } catch (e) {}
    },

    notifyFileChange(uri, changeType) {
        try {
            const changes = this._pendingChanges.get(uri) || [];
            changes.push({ uri, type: changeType });
            this._pendingChanges.set(uri, changes);

            if (this._debounceTimers.has(uri)) {
                clearTimeout(this._debounceTimers.get(uri));
            }

            this._debounceTimers.set(uri, setTimeout(() => {
                this._sendWatchedFilesNotification(uri);
                this._debounceTimers.delete(uri);
            }, FILE_CHANGE_DEBOUNCE_MS));
        } catch (e) {}
    },

    _sendWatchedFilesNotification(uri) {
        try {
            const changes = this._pendingChanges.get(uri) || [];
            this._pendingChanges.delete(uri);
            if (changes.length === 0) return;

            const language = this._getLanguageForUri(uri);
            if (!language) return;

            if (!window.LSPBridge || !window.LSPBridge.isLanguageServerReady(language)) return;
            if (window.LSPCapabilityChecker && !window.LSPCapabilityChecker.isCapabilitySupported(language, 'workspace/didChangeWatchedFiles')) {
                return;
            }

            const lspChanges = changes.map(c => ({
                uri: c.uri,
                type: c.type,
            }));

            window.LSPBridge.sendNotification(language, 'workspace/didChangeWatchedFiles', {
                changes: lspChanges,
            });
        } catch (e) {}
    },

    _getLanguageForUri(uri) {
        try {
            if (window.getLanguageByExtension) {
                return window.getLanguageByExtension(uri);
            }
            return null;
        } catch (e) {
            return null;
        }
    },
};

if (typeof window !== 'undefined') {
    window.LSPFileWatcherManager = LSPFileWatcherManager;
}