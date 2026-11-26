const FoldingRangeProviderRegistry = {
    register(language) {
        try {
            const provider = {
                provideFoldingRanges: async (model, context, token) => {
                    try {
                        return await FoldingRangeProviderRegistry._provideFoldingRanges(model, language);
                    } catch (e) {
                        return null;
                    }
                },
            };
            const disposable = monaco.languages.registerFoldingRangeProvider(language, provider);
            return disposable;
        } catch (e) {
            return null;
        }
    },

    async _provideFoldingRanges(model, language) {
        try {
            if (!window.LSPBridge.isLanguageServerReady(language)) return null;
            if (window.LSPCapabilityChecker && !window.LSPCapabilityChecker.isCapabilitySupported(language, 'textDocument/foldingRange')) {
                return null;
            }

            const { result } = await window.LSPBridge.sendRequest(
                language,
                'textDocument/foldingRange',
                {
                    textDocument: { uri: model.uri.toString() },
                },
                500
            );

            if (!result || !Array.isArray(result)) return null;

            return result.map(fr => ({
                start: fr.startLine + 1,
                end: fr.endLine + 1,
                kind: FoldingRangeProviderRegistry._mapFoldingKind(fr.kind),
            }));
        } catch (e) {
            return null;
        }
    },

    _mapFoldingKind(kind) {
        if (kind === 1) return monaco.languages.FoldingRangeKind.Comment;
        if (kind === 2) return monaco.languages.FoldingRangeKind.Imports;
        if (kind === 3) return monaco.languages.FoldingRangeKind.Region;
        return undefined;
    },
};

if (typeof window !== 'undefined') {
    window.FoldingRangeProviderRegistry = FoldingRangeProviderRegistry;
}