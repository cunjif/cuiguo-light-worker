const CAPABILITY_METHOD_MAP = {
    'textDocument/hover': ['hoverProvider'],
    'textDocument/definition': ['definitionProvider'],
    'textDocument/completion': ['completionProvider'],
    'textDocument/signatureHelp': ['signatureHelpProvider'],
    'textDocument/references': ['referencesProvider'],
    'textDocument/rename': ['renameProvider'],
    'textDocument/prepareRename': ['renameProvider', 'prepareProvider'],
    'textDocument/documentSymbol': ['documentSymbolProvider'],
    'textDocument/foldingRange': ['foldingRangeProvider'],
    'textDocument/publishDiagnostics': ['diagnosticProvider'],
};

const LSPCapabilityChecker = {
    isCapabilitySupported(language, method) {
        const caps = this.getCapabilities(language);
        if (!caps) return false;
        const fields = CAPABILITY_METHOD_MAP[method];
        if (!fields) return true;
        for (const field of fields) {
            const parts = field.split('.');
            let val = caps;
            for (const p of parts) {
                val = val?.[p];
                if (val === undefined) break;
            }
            if (val === true || (typeof val === 'object' && val !== null)) {
                return true;
            }
        }
        return false;
    },

    getCapabilities(language) {
        try {
            if (window.LSPServerStatusManager && window.LSPServerStatusManager._capabilitiesMap) {
                return window.LSPServerStatusManager._capabilitiesMap.get(language) || null;
            }
        } catch (e) {}
        return null;
    },

    updateCapabilities(language, capabilities) {
        try {
            if (window.LSPServerStatusManager) {
                if (!window.LSPServerStatusManager._capabilitiesMap) {
                    window.LSPServerStatusManager._capabilitiesMap = new Map();
                }
                window.LSPServerStatusManager._capabilitiesMap.set(language, capabilities);
            }
        } catch (e) {}
    },
};

if (typeof window !== 'undefined') {
    window.LSPCapabilityChecker = LSPCapabilityChecker;
}