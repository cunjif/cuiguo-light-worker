const HoverProviderRegistry = {
    _hoverRequests: new Map(),
    _requestGeneration: 0,

    register(language) {
        try {
            const provider = {
                provideHover: async (model, position) => {
                    const level = window.NavigationLevelResolver
                        ? window.NavigationLevelResolver.resolveEffective(language)
                        : 'highlight_hover';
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
                        return null;
                    }
                },
            };

            return monaco.languages.registerHoverProvider(language, provider);
        } catch (e) {
            return null;
        }
    },

    _parseHoverContents(contents) {
        if (contents == null || typeof contents === 'number' || typeof contents === 'boolean') {
            return null;
        }
        if (typeof contents === 'string') {
            return [{ value: contents, isTrusted: false }];
        }
        if (Array.isArray(contents)) {
            const result = [];
            for (const item of contents) {
                if (item == null) {
                    continue;
                }
                if (typeof item === 'string') {
                    result.push({ value: item, isTrusted: false });
                } else if (item && typeof item === 'object' && item.value != null) {
                    if (item.language != null) {
                        result.push({ value: '```' + item.language + '\n' + item.value + '\n```', isTrusted: false });
                    } else {
                        result.push({ value: item.value, isTrusted: false });
                    }
                }
            }
            return result.length > 0 ? result : null;
        }
        if (contents && typeof contents === 'object' && contents.value != null) {
            if (contents.language != null) {
                return [{ value: '```' + contents.language + '\n' + contents.value + '\n```', isTrusted: false }];
            }
            return [{ value: contents.value, isTrusted: false }];
        }
        return null;
    },

    async _provideLSPHover(model, position, language) {
        try {
            if (!window.LSPBridge.isLanguageServerReady(language)) return null;

            const modelKey = model.uri.toString();
            const generation = ++this._requestGeneration;
            this._hoverRequests.set(modelKey, { generation });

            const { result } = await window.LSPBridge.sendRequest(
                language,
                'textDocument/hover',
                {
                    textDocument: { uri: modelKey },
                    position: {
                        line: position.lineNumber - 1,
                        character: position.column - 1,
                    },
                },
                2000
            );

            const current = this._hoverRequests.get(modelKey);
            if (!current || current.generation !== generation) {
                return null;
            }
            this._hoverRequests.delete(modelKey);

            if (!result || !result.contents) {
                return null;
            }

            const contents = HoverProviderRegistry._parseHoverContents(result.contents);
            if (!contents) {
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
            }
        } catch (e) {
            return null;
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
        if (window.HoverFallbackParser) {
            return window.HoverFallbackParser.parse(model, position, language);
        }
        const word = model.getWordAtPosition(position);
        if (!word) return null;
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
                const workerFn = await monaco.languages.typescript.getTypeScriptWorker();
                return await workerFn(modelUri);
            }
            if (language === 'javascript') {
                const workerFn = await monaco.languages.typescript.getJavaScriptWorker();
                return await workerFn(modelUri);
            }
        } catch (e) {
        }
        return null;
    },
};

if (typeof window !== 'undefined') {
    window.HoverProviderRegistry = HoverProviderRegistry;
}