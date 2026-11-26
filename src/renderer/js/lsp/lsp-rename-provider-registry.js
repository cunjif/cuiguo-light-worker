const RenameProviderRegistry = {
    register(language) {
        const disposables = [];
        try {
            const provider = {
                provideRenameEdits: async (model, position, newName, token) => {
                    try {
                        return await RenameProviderRegistry._performRename(model, position, language, newName);
                    } catch (e) {
                        return null;
                    }
                },
                resolveRenameLocation: async (model, position, token) => {
                    try {
                        return await RenameProviderRegistry._prepareRename(model, position, language);
                    } catch (e) {
                        return null;
                    }
                },
            };
            const disposable = monaco.languages.registerRenameProvider(language, provider);
            if (disposable) disposables.push(disposable);
        } catch (e) {}

        return disposables.length > 0 ? disposables : null;
    },

    async _prepareRename(model, position, language) {
        try {
            if (!window.LSPBridge.isLanguageServerReady(language)) return null;
            if (window.LSPCapabilityChecker && !window.LSPCapabilityChecker.isCapabilitySupported(language, 'textDocument/prepareRename')) {
                const word = model.getWordAtPosition(position);
                if (word) {
                    return {
                        range: {
                            startLineNumber: position.lineNumber,
                            startColumn: word.startColumn,
                            endLineNumber: position.lineNumber,
                            endColumn: word.endColumn,
                        },
                        text: word.word,
                    };
                }
                return null;
            }

            const { result } = await window.LSPBridge.sendRequest(
                language,
                'textDocument/prepareRename',
                {
                    textDocument: { uri: model.uri.toString() },
                    position: {
                        line: position.lineNumber - 1,
                        character: position.column - 1,
                    },
                },
                1000
            );

            if (!result || !result.range) return null;

            return {
                range: {
                    startLineNumber: result.range.start.line + 1,
                    startColumn: result.range.start.character + 1,
                    endLineNumber: result.range.end.line + 1,
                    endColumn: result.range.end.character + 1,
                },
                text: result.placeholder || model.getWordAtPosition(position)?.word || '',
            };
        } catch (e) {
            return null;
        }
    },

    async _performRename(model, position, language, newName) {
        try {
            if (!window.LSPBridge.isLanguageServerReady(language)) return null;
            if (window.LSPCapabilityChecker && !window.LSPCapabilityChecker.isCapabilitySupported(language, 'textDocument/rename')) {
                return null;
            }

            const { result } = await window.LSPBridge.sendRequest(
                language,
                'textDocument/rename',
                {
                    textDocument: { uri: model.uri.toString() },
                    position: {
                        line: position.lineNumber - 1,
                        character: position.column - 1,
                    },
                    newName,
                },
                3000
            );

            if (!result) return null;

            return RenameProviderRegistry._convertWorkspaceEdit(result, model);
        } catch (e) {
            return null;
        }
    },

    _convertWorkspaceEdit(edit, currentModel) {
        try {
            const edits = [];
            const changes = edit.changes || {};
            for (const [uri, textEdits] of Object.entries(changes)) {
                for (const te of textEdits) {
                    edits.push({
                        resource: monaco.Uri.parse(uri),
                        textEdit: {
                            range: {
                                startLineNumber: te.range.start.line + 1,
                                startColumn: te.range.start.character + 1,
                                endLineNumber: te.range.end.line + 1,
                                endColumn: te.range.end.character + 1,
                            },
                            text: te.newText,
                        },
                    });
                }
            }
            if (edit.documentChanges) {
                for (const dc of edit.documentChanges) {
                    if (dc.textDocument && dc.edits) {
                        for (const te of dc.edits) {
                            edits.push({
                                resource: monaco.Uri.parse(dc.textDocument.uri),
                                textEdit: {
                                    range: {
                                        startLineNumber: te.range.start.line + 1,
                                        startColumn: te.range.start.character + 1,
                                        endLineNumber: te.range.end.line + 1,
                                        endColumn: te.range.end.character + 1,
                                    },
                                    text: te.newText,
                                },
                            });
                        }
                    }
                }
            }
            return { edits };
        } catch (e) {
            return null;
        }
    },
};

if (typeof window !== 'undefined') {
    window.RenameProviderRegistry = RenameProviderRegistry;
}