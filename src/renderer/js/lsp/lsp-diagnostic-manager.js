const LSPDiagnosticManager = {
    _diagnosticsCache: new Map(),
    _languageUriMap: new Map(),

    onDiagnostics(language, uri, diagnostics) {
        try {
            this._diagnosticsCache.set(uri, diagnostics);
            if (!this._languageUriMap.has(language)) {
                this._languageUriMap.set(language, new Set());
            }
            this._languageUriMap.get(language).add(uri);

            const markers = diagnostics.map(d => this._convertToMarkerData(d));
            const model = monaco.editor.getModels().find(m => m.uri.toString() === uri);
            if (model) {
                monaco.editor.setModelMarkers(model, 'lsp', markers);
            }
        } catch (e) {
        }
    },

    _convertToMarkerData(diagnostic) {
        const severityMap = {
            1: monaco.MarkerSeverity.Error,
            2: monaco.MarkerSeverity.Warning,
            3: monaco.MarkerSeverity.Info,
            4: monaco.MarkerSeverity.Hint,
        };
        const range = diagnostic.range || { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
        return {
            startLineNumber: (range.start?.line ?? 0) + 1,
            startColumn: (range.start?.character ?? 0) + 1,
            endLineNumber: (range.end?.line ?? 0) + 1,
            endColumn: (range.end?.character ?? 0) + 1,
            message: diagnostic.message || '',
            severity: severityMap[diagnostic.severity] || monaco.MarkerSeverity.Error,
            source: diagnostic.source || 'lsp',
        };
    },

    clearDiagnostics(language) {
        try {
            const uris = this._languageUriMap.get(language);
            if (uris) {
                for (const uri of uris) {
                    const model = monaco.editor.getModels().find(m => m.uri.toString() === uri);
                    if (model) {
                        monaco.editor.setModelMarkers(model, 'lsp', []);
                    }
                    this._diagnosticsCache.delete(uri);
                }
                this._languageUriMap.delete(language);
            }
        } catch (e) {
        }
    },

    clearAllDiagnostics() {
        try {
            for (const uri of this._diagnosticsCache.keys()) {
                const model = monaco.editor.getModels().find(m => m.uri.toString() === uri);
                if (model) {
                    monaco.editor.setModelMarkers(model, 'lsp', []);
                }
            }
            this._diagnosticsCache.clear();
            this._languageUriMap.clear();
        } catch (e) {
        }
    },

    getDiagnostics(uri) {
        return this._diagnosticsCache.get(uri) || [];
    },
};

if (typeof window !== 'undefined') {
    window.LSPDiagnosticManager = LSPDiagnosticManager;
}