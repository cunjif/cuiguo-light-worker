const SYMBOL_KIND_MAP = {
    1: 'class', 2: 'method', 3: 'property', 4: 'field', 5: 'constructor',
    6: 'enum', 7: 'interface', 8: 'function', 9: 'variable', 10: 'constant',
    11: 'string', 12: 'number', 13: 'boolean', 14: 'array', 15: 'object',
    16: 'key', 17: 'null', 18: 'enummember', 19: 'struct', 20: 'event',
    21: 'operator', 22: 'typeparam', 23: 'namespace', 24: 'package',
    25: 'module', 26: 'type',
};

const DocumentSymbolProviderRegistry = {
    register(language) {
        try {
            const provider = {
                provideDocumentSymbols: async (model, token) => {
                    try {
                        return await DocumentSymbolProviderRegistry._provideDocumentSymbols(model, language);
                    } catch (e) {
                        return [];
                    }
                },
            };
            const disposable = monaco.languages.registerDocumentSymbolProvider(language, provider);
            return disposable;
        } catch (e) {
            return null;
        }
    },

    async _provideDocumentSymbols(model, language) {
        try {
            if (!window.LSPBridge.isLanguageServerReady(language)) return [];
            if (window.LSPCapabilityChecker && !window.LSPCapabilityChecker.isCapabilitySupported(language, 'textDocument/documentSymbol')) {
                return [];
            }

            const { result } = await window.LSPBridge.sendRequest(
                language,
                'textDocument/documentSymbol',
                {
                    textDocument: { uri: model.uri.toString() },
                },
                1000
            );

            if (!result || !Array.isArray(result)) return [];

            return result.map(sym => DocumentSymbolProviderRegistry._convertSymbol(sym));
        } catch (e) {
            return [];
        }
    },

    _convertSymbol(sym) {
        const range = sym.range || sym.selectionRange || { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
        const selectionRange = sym.selectionRange || range;
        return {
            name: sym.name || '',
            detail: sym.detail || '',
            kind: SYMBOL_KIND_MAP[sym.kind] || 'variable',
            tags: sym.tags || [],
            range: {
                startLineNumber: range.start.line + 1,
                startColumn: range.start.character + 1,
                endLineNumber: range.end.line + 1,
                endColumn: range.end.character + 1,
            },
            selectionRange: {
                startLineNumber: selectionRange.start.line + 1,
                startColumn: selectionRange.start.character + 1,
                endLineNumber: selectionRange.end.line + 1,
                endColumn: selectionRange.end.character + 1,
            },
            children: (sym.children || []).map(c => DocumentSymbolProviderRegistry._convertSymbol(c)),
        };
    },
};

if (typeof window !== 'undefined') {
    window.DocumentSymbolProviderRegistry = DocumentSymbolProviderRegistry;
}