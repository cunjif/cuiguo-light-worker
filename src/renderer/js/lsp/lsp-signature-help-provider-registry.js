const SignatureHelpProviderRegistry = {
    register(language, triggerCharacters) {
        try {
            const provider = {
                provideSignatureHelp: async (model, position, token, context) => {
                    try {
                        return await SignatureHelpProviderRegistry._provideLSPSignatureHelp(model, position, language, context?.triggerCharacter);
                    } catch (e) {
                        return null;
                    }
                },
            };
            const disposable = monaco.languages.registerSignatureHelpProvider(language, {
                provideSignatureHelp: provider.provideSignatureHelp,
                signatureHelpTriggerCharacters: triggerCharacters || ['(', ','],
                signatureHelpRetriggerCharacters: [','],
            });
            return disposable;
        } catch (e) {
            return null;
        }
    },

    async _provideLSPSignatureHelp(model, position, language, triggerCharacter) {
        try {
            if (!window.LSPBridge.isLanguageServerReady(language)) return null;
            if (window.LSPCapabilityChecker && !window.LSPCapabilityChecker.isCapabilitySupported(language, 'textDocument/signatureHelp')) {
                return null;
            }

            const { result } = await window.LSPBridge.sendRequest(
                language,
                'textDocument/signatureHelp',
                {
                    textDocument: { uri: model.uri.toString() },
                    position: {
                        line: position.lineNumber - 1,
                        character: position.column - 1,
                    },
                    context: {
                        triggerKind: triggerCharacter ? 2 : 1,
                        triggerCharacter: triggerCharacter || undefined,
                    },
                },
                500
            );

            if (!result || !result.signatures || result.signatures.length === 0) return null;

            const signatures = result.signatures.map(sig => {
                const params = (sig.parameters || []).map(p => ({
                    label: p.label,

                    documentation: p.documentation?.value || p.documentation || '',
                }));
                return {
                    label: sig.label,
                    documentation: sig.documentation?.value || sig.documentation || '',
                    parameters: params,
                };
            });

            return {
                value: {
                    signatures,
                    activeSignature: result.activeSignature ?? 0,
                    activeParameter: result.activeParameter ?? 0,
                },
                dispose: () => {},
            };
        } catch (e) {
            return null;
        }
    },
};

if (typeof window !== 'undefined') {
    window.SignatureHelpProviderRegistry = SignatureHelpProviderRegistry;
}