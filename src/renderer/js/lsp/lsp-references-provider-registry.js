const ReferencesProviderRegistry = {
    register(language) {
        const disposables = [];
        try {
            const provider = {
                provideReferences: async (model, position, context, token) => {
                    try {
                        return await ReferencesProviderRegistry._findReferences(model, position, language);
                    } catch (e) {
                        return [];
                    }
                },
            };
            const disposable = monaco.languages.registerReferenceProvider(language, provider);
            if (disposable) disposables.push(disposable);
        } catch (e) {}

        try {
            const actionDisposable = monaco.editor.addAction({
                id: 'lsp-find-references-' + language,
                label: '查找引用',
                contextMenuGroupId: 'navigation',
                contextMenuOrder: 1.5,
                run: (editor) => {
                    const position = editor.getPosition();
                    const model = editor.getModel();
                    if (position && model) {
                        ReferencesProviderRegistry._findReferences(model, position, language).then(refs => {
                            if (refs && refs.length > 0) {
                                ReferencesProviderRegistry._showReferencesUI(refs, editor);
                            }
                        });
                    }
                },
            });
            if (actionDisposable) disposables.push(actionDisposable);
        } catch (e) {}

        return disposables.length > 0 ? disposables : null;
    },

    async _findReferences(model, position, language) {
        try {
            if (!window.LSPBridge.isLanguageServerReady(language)) return [];
            if (window.LSPCapabilityChecker && !window.LSPCapabilityChecker.isCapabilitySupported(language, 'textDocument/references')) {
                return [];
            }

            const { result } = await window.LSPBridge.sendRequest(
                language,
                'textDocument/references',
                {
                    textDocument: { uri: model.uri.toString() },
                    position: {
                        line: position.lineNumber - 1,
                        character: position.column - 1,
                    },
                    context: { includeDeclaration: true },
                },
                2000
            );

            if (!result || !Array.isArray(result)) return [];

            return result.map(loc => ({
                uri: loc.uri,
                range: {
                    startLineNumber: loc.range.start.line + 1,
                    startColumn: loc.range.start.character + 1,
                    endLineNumber: loc.range.end.line + 1,
                    endColumn: loc.range.end.character + 1,
                },
            }));
        } catch (e) {
            return [];
        }
    },

    _showReferencesUI(references, editor) {
        try {
            const model = editor.getModel();
            const decorations = references.map(ref => ({
                range: ref.range,
                options: { inlineClassName: 'lsp-reference-highlight' },
            }));
            editor.deltaDecorations([], decorations);
        } catch (e) {}
    },
};

if (typeof window !== 'undefined') {
    window.ReferencesProviderRegistry = ReferencesProviderRegistry;
}