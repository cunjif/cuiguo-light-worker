const LSPBridge = {
    _diagnosticsInitialized: false,

    async sendRequest(language, method, params, timeoutMs = 500) {
        try {
            if (!window.lspAPI) return { requestId: -1, result: null };
            const result = await window.lspAPI.sendRequest(language, method, params, timeoutMs);
            return result;
        } catch (e) {
            return { requestId: -1, result: null };
        }
    },

    sendNotification(language, method, params) {
        try {
            if (!window.lspAPI) return;
            window.lspAPI.sendNotification(language, method, params);
        } catch (e) {
        }
    },

    isLanguageServerReady(language) {
        try {
            if (!window.lspAPI) return false;
            return window.LSPServerStatusManager.getStatus(language) === window.LSP_SERVER_STATUS.READY;
        } catch (e) {
            return false;
        }
    },

    async getCapabilities(language) {
        try {
            if (!window.lspAPI || !window.lspAPI.getCapabilities) return null;
            return await window.lspAPI.getCapabilities(language);
        } catch (e) {
            return null;
        }
    },

    cancelRequest(language, requestId) {
        try {
            if (!window.lspAPI || !window.lspAPI.cancelRequest) return;
            window.lspAPI.cancelRequest(language, requestId);
        } catch (e) {
        }
    },

    isCapabilitySupported(language, method) {
        try {
            if (window.LSPCapabilityChecker) {
                return window.LSPCapabilityChecker.isCapabilitySupported(language, method);
            }
        } catch (e) {}
        return false;
    },

    initDiagnosticsListener() {
        if (this._diagnosticsInitialized) return;
        try {
            if (!window.lspAPI) return;
            window.lspAPI.onDiagnostics((data) => {
                if (window.LSPDiagnosticManager) {
                    window.LSPDiagnosticManager.onDiagnostics(data.language, data.uri, data.diagnostics);
                }
            });
            this._diagnosticsInitialized = true;
        } catch (e) {
        }
    },
};

if (typeof window !== 'undefined') {
    window.LSPBridge = LSPBridge;
    LSPBridge.initDiagnosticsListener();
}