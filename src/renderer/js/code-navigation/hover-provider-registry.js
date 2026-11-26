const HoverProviderRegistry = {
    _lastHoverRequestIds: new Map(),
    _hoverGeneration: 0,

    register(editor, language, filePath, level) {
        if (level === 'highlight') return null;

        console.log('[Hover] Registering provider', { language, level, filePath });

        try {
            const provider = {
                provideHover: async (model, position) => {
                    console.log('[Hover] provideHover called', { language, level, line: position.lineNumber, col: position.column });
                    try {
                        if (level === window.LSP_ENHANCED) {
                            const lspResult = await HoverProviderRegistry._provideLSPHover(model, position, language);
                            if (lspResult) return lspResult;
                            const fullResult = await HoverProviderRegistry._provideFullHover(model, position, language);
                            if (fullResult) return fullResult;
                            return await HoverProviderRegistry._provideBasicHover(model, position, language);
                        }
                        if (level === 'highlight_hover_definition') {
                            return await HoverProviderRegistry._provideFullHover(model, position, language);
                        }
                        return await HoverProviderRegistry._provideBasicHover(model, position, language);
                    } catch (e) {
                        console.error('[Hover] provideHover error', { language, error: e });
                        return null;
                    }
                },
            };

            const disposable = monaco.languages.registerHoverProvider(language, provider);
            console.log('[Hover] Provider registered', { language, level, hasDisposable: !!disposable });

            if (language === 'typescript' || language === 'javascript') {
                try {
                    const tsDefaults = monaco.languages.typescript.typescriptDefaults;
                    const jsDefaults = monaco.languages.typescript.javascriptDefaults;
                    console.log('[Hover] Monaco TS/JS defaults check', {
                        tsModeConfig: tsDefaults?.modeConfiguration,
                        jsModeConfig: jsDefaults?.modeConfiguration,
                    });
                } catch (e) {
                    console.warn('[Hover] Could not check Monaco TS defaults', e);
                }
            }

            return disposable;
        } catch (e) {
            return null;
        }
    },

    _parseHoverContents(contents) {
        if (contents == null || typeof contents === 'number' || typeof contents === 'boolean') {
            return null;
        }
        if (typeof contents === 'string') {
            return [{ value: contents, isTrusted: true }];
        }
        if (Array.isArray(contents)) {
            const result = [];
            for (const item of contents) {
                if (item == null) {
                    continue;
                }
                if (typeof item === 'string') {
                    result.push({ value: item, isTrusted: true });
                } else if (item && typeof item === 'object' && item.value != null) {
                    if (item.language != null) {
                        result.push({ value: '```' + item.language + '\n' + item.value + '\n```', isTrusted: true });
                    } else if (item.kind === 'plaintext') {
                        result.push({ value: item.value, isTrusted: false });
                    } else {
                        result.push({ value: item.value, isTrusted: true });
                    }
                } else {
                    console.warn('[Hover] Unknown contents item format', { type: typeof item });
                }
            }
            return result.length > 0 ? result : null;
        }
        if (contents && typeof contents === 'object' && contents.value != null) {
            if (contents.language != null) {
                return [{ value: '```' + contents.language + '\n' + contents.value + '\n```', isTrusted: true }];
            }
            if (contents.kind === 'plaintext') {
                return [{ value: contents.value, isTrusted: false }];
            }
            return [{ value: contents.value, isTrusted: true }];
        }
        console.warn('[Hover] Unparseable contents', { type: typeof contents });
        return null;
    },

    async _provideLSPHover(model, position, language) {
        try {
            if (!window.LSPBridge.isLanguageServerReady(language)) return null;

            const lastRequestId = this._lastHoverRequestIds.get(language);
            if (lastRequestId != null && lastRequestId !== -1 && window.LSPBridge.cancelRequest) {
                console.log('[Hover] Cancelling previous request', { language, requestId: lastRequestId });
                window.LSPBridge.cancelRequest(language, lastRequestId);
            }

            const generation = ++this._hoverGeneration;

            console.log('[Hover] LSP request sent', { language, position: { line: position.lineNumber, col: position.column } });

            const { requestId, result } = await window.LSPBridge.sendRequest(
                language,
                'textDocument/hover',
                {
                    textDocument: { uri: model.uri.toString() },
                    position: {
                        line: position.lineNumber - 1,
                        character: position.column - 1,
                    },
                },
                2000
            );

            if (this._hoverGeneration !== generation) {
                this._lastHoverRequestIds.set(language, requestId);
                return null;
            }

            this._lastHoverRequestIds.delete(language);

            if (!result || !result.contents) {
                console.warn('[Hover] LSP null, falling back', { language });
                return null;
            }

            console.log('[Hover] LSP response received', { language, contentsType: typeof result.contents });

            const contents = HoverProviderRegistry._parseHoverContents(result.contents);
            if (!contents) {
                console.warn('[Hover] Unparseable contents from LSP', { language, type: typeof result.contents });
                return null;
            }

            const word = model.getWordAtPosition(position);
            const range = result.range ? {
                startLineNumber: result.range.start.line + 1,
                startColumn: result.range.start.character + 1,
                endLineNumber: result.range.end.line + 1,
                endColumn: result.range.end.character + 1,
            } : word ? {
                startLineNumber: position.lineNumber,
                startColumn: word.startColumn,
                endLineNumber: position.lineNumber,
                endColumn: word.endColumn,
            } : null;

            return { contents, range };
        } catch (e) {
            return null;
        }
    },

    async _provideFullHover(model, position, language) {
        const word = model.getWordAtPosition(position);
        if (!word) return null;

        const hoverContents = [];

        try {
            const worker = await HoverProviderRegistry._getWorker(language, model.uri);
            if (worker) {
                const info = await worker.getQuickInfoAtPosition(
                    model.uri.toString(),
                    model.getOffsetAt(position)
                );
                if (info) {
                    console.log('[Hover] QuickInfo received', {
                        language,
                        hasDisplayParts: !!info.displayParts,
                        displayPartsLen: info.displayParts?.length,
                        hasDocumentation: !!info.documentation,
                        documentationLen: info.documentation?.length,
                        documentationRaw: info.documentation,
                        tags: info.tags?.length,
                    });
                }
                if (info && info.displayParts) {
                    const signature = info.displayParts.map(p => p.text).join('');
                    hoverContents.push({ value: '```' + language + '\n' + signature + '\n```', isTrusted: true });
                }
                if (info && info.documentation && info.documentation.length > 0) {
                    const docText = info.documentation.map(p => p.text).join('');
                    if (docText) {
                        hoverContents.push({ value: docText, isTrusted: true });
                    }
                }
                if (info && info.tags && info.tags.length > 0) {
                    for (const tag of info.tags) {
                        const tagText = tag.text || '';
                        const tagName = tag.name || tag.tag || '';
                        if (tagName === 'param' && tag.paramName) {
                            hoverContents.push({ value: `**@${tagName} ${tag.paramName}** ${tagText}`, isTrusted: true });
                        } else if (tagName) {
                            hoverContents.push({ value: `**@${tagName}** ${tagText}`, isTrusted: true });
                        }
                    }
                }
                console.log('[Hover] Full hover (TypeScript Worker)', {
                    language,
                    hoverContentsLen: hoverContents.length,
                });
            }
        } catch (e) {
            console.error('[Hover] Full hover error', { language, error: e });
        }

        if (hoverContents.length === 0) {
            return null;
        }

        return {
            contents: hoverContents,
            range: {
                startLineNumber: position.lineNumber,
                startColumn: word.startColumn,
                endLineNumber: position.lineNumber,
                endColumn: word.endColumn,
            },
        };
    },


    async _provideBasicHover(model, position, language) {
        const word = model.getWordAtPosition(position);
        if (!word) return null;

        console.warn('[Hover] Basic hover fallback', { language, word: word.word });

        return {
            contents: [
                { value: '**' + word.word + '** — `' + language + '` line ' + position.lineNumber },
            ],
            range: {
                startLineNumber: position.lineNumber,
                startColumn: word.startColumn,
                endLineNumber: position.lineNumber,
                endColumn: word.endColumn,
            },
        };
    },

    async _getWorker(language, modelUri) {
        try {
            if (language === 'typescript') {
                console.log('[Hover] Getting TypeScript worker', { language, modelUri: modelUri?.toString() });
                const workerFn = await monaco.languages.typescript.getTypeScriptWorker();
                console.log('[Hover] Worker function obtained', { language });
                const worker = await workerFn(modelUri);
                console.log('[Hover] Worker instance created', { language, hasWorker: !!worker });
                return worker;
            }
            if (language === 'javascript') {
                console.log('[Hover] Getting JavaScript worker', { language, modelUri: modelUri?.toString() });
                const workerFn = await monaco.languages.typescript.getJavaScriptWorker();
                console.log('[Hover] Worker function obtained', { language });
                const worker = await workerFn(modelUri);
                console.log('[Hover] Worker instance created', { language, hasWorker: !!worker });
                return worker;
            }
        } catch (e) {
            console.error('[Hover] Worker error', { language, error: e, errorMsg: e?.message, errorStack: e?.stack });
        }
        return null;
    },
};

if (typeof window !== 'undefined') {
    window.HoverProviderRegistry = HoverProviderRegistry;
}