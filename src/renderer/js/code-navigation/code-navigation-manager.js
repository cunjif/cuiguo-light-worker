const CodeNavigationManager = {
    _editorRegistry: new Map(),

    registerNavigation(editor, language, filePath) {
        const disposables = [];
        const level = window.NavigationLevelResolver.resolveEffective(language);

        if (level === 'highlight') {
            return disposables;
        }

        try {
            const hoverDisposable = window.HoverProviderRegistry.register(editor, language, filePath, level);
            if (hoverDisposable) disposables.push(hoverDisposable);
        } catch (e) {}

        if (level === 'highlight_hover' || level === 'highlight_hover_definition' || level === window.LSP_ENHANCED) {
            try {
                const defDisposable = window.DefinitionProviderRegistry.register(editor, language, filePath, level);
                if (defDisposable) disposables.push(defDisposable);
            } catch (e) {}

            try {
                const actionDisposables = window.GoToDefinitionAction.register(editor, language, level);
                if (actionDisposables && actionDisposables.length > 0) {
                    disposables.push(...actionDisposables);
                }
            } catch (e) {}
        }

        if (level === window.LSP_ENHANCED) {
            try {
                const config = window.LSPConfigManager ? window.LSPConfigManager.getConfig(language) : null;
                const triggerChars = config && config.triggerCharacters ? config.triggerCharacters : ['.', '('];
                const completionDisposable = window.LSPCompletionProviderRegistry.register(language, triggerChars);
                if (completionDisposable) disposables.push(completionDisposable);
            } catch (e) {}

            try {
                let sigTriggerChars = ['(', ','];
                if (window.LSPCapabilityChecker) {
                    const caps = window.LSPCapabilityChecker.getCapabilities(language);
                    if (caps && caps.signatureHelpProvider && caps.signatureHelpProvider.triggerCharacters) {
                        sigTriggerChars = caps.signatureHelpProvider.triggerCharacters;
                    }
                }
                const sigDisposable = window.SignatureHelpProviderRegistry.register(language, sigTriggerChars);
                if (sigDisposable) disposables.push(sigDisposable);
            } catch (e) {}

            try {
                const refDisposables = window.ReferencesProviderRegistry.register(language);
                if (refDisposables && refDisposables.length > 0) {
                    disposables.push(...refDisposables);
                }
            } catch (e) {}

            try {
                const renameDisposables = window.RenameProviderRegistry.register(language);
                if (renameDisposables && renameDisposables.length > 0) {
                    disposables.push(...renameDisposables);
                }
            } catch (e) {}

            try {
                const docSymbolDisposable = window.DocumentSymbolProviderRegistry.register(language);
                if (docSymbolDisposable) disposables.push(docSymbolDisposable);
            } catch (e) {}

            try {
                const foldingDisposable = window.FoldingRangeProviderRegistry.register(language);
                if (foldingDisposable) disposables.push(foldingDisposable);
            } catch (e) {}
        }

        this._editorRegistry.set(filePath, { editor, language, disposables });
        return disposables;
    },

    unregisterNavigation(disposables) {
        if (!disposables || disposables.length === 0) return;
        for (const d of disposables) {
            try { d.dispose(); } catch (e) {}
        }
    },

    onLSPStatusChanged(language, newStatus) {
        for (const [filePath, entry] of this._editorRegistry) {
            if (entry.language !== language) continue;

            this.unregisterNavigation(entry.disposables);
            entry.disposables = [];

            if (newStatus === window.LSP_SERVER_STATUS.READY) {
                entry.disposables = this.registerNavigation(entry.editor, language, filePath);
                if (window.LSPDiagnosticManager) {
                    window.LSPDiagnosticManager.clearDiagnostics(language);
                }
                if (window.LSPDocumentSyncManager) {
                    if (window.LSPCapabilityChecker && window.LSPCapabilityChecker.getCapabilities(language)) {
                        const caps = window.LSPCapabilityChecker.getCapabilities(language);
                        const textDocumentSync = caps.textDocumentSync;
                        let syncMode = 'full';
                        if (textDocumentSync === 2 || (typeof textDocumentSync === 'object' && textDocumentSync?.change === 2)) {
                            syncMode = 'incremental';
                        }
                        window.LSPDocumentSyncManager.setSyncMode(language, syncMode);
                    }
                    window.LSPDocumentSyncManager.resyncAllDocuments(language);
                }
            } else if (newStatus === window.LSP_SERVER_STATUS.STOPPED ||
                       newStatus === window.LSP_SERVER_STATUS.ERROR ||
                       newStatus === window.LSP_SERVER_STATUS.UNAVAILABLE) {
                const staticLevel = window.NavigationLevelResolver.resolve(language);
                if (staticLevel !== 'highlight') {
                    entry.disposables = this.registerNavigation(entry.editor, language, filePath);
                }
                if (window.LSPDiagnosticManager) {
                    window.LSPDiagnosticManager.clearDiagnostics(language);
                }
            }
        }
    },

    getEffectiveNavigationLevel(language) {
        return window.NavigationLevelResolver.resolveEffective(language);
    },
};

if (typeof window !== 'undefined') {
    window.CodeNavigationManager = CodeNavigationManager;
}