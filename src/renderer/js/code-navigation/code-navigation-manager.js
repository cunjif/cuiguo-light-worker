const CodeNavigationManager = {
    _editorRegistry: new Map(),
    _lspProviderTypes: [
        'completion',
        'signatureHelp',
        'references',
        'rename',
        'documentSymbol',
        'foldingRange',
    ],

    registerNavigation(editor, language, filePath) {
        const disposables = [];
        const level = window.NavigationLevelResolver.resolveEffective(language);

        if (level === 'highlight') {
            return disposables;
        }

        this._ensureBaseProviders(language);

        try {
            const actionDisposables = window.GoToDefinitionAction.register(editor, language, level);
            if (actionDisposables && actionDisposables.length > 0) {
                disposables.push(...actionDisposables);
            }
        } catch (e) {}

        try {
            const symbolSearchAction = window.FileSymbolSearch
                ? window.FileSymbolSearch.registerAction(editor, language)
                : null;
            if (symbolSearchAction) disposables.push(symbolSearchAction);
        } catch (e) {}

        if (level === window.LSP_ENHANCED) {
            this._ensureLSPProviders(language);
        }

        this._editorRegistry.set(filePath, { editor, language, disposables });
        return disposables;
    },

    _ensureBaseProviders(language) {
        const staticLevel = window.NavigationLevelResolver.resolve(language);
        if (staticLevel === 'highlight') return;

        try {
            window.ProviderRegistry.ensure(language, 'hover', () => window.HoverProviderRegistry.register(language));
        } catch (e) {}

        try {
            window.ProviderRegistry.ensure(language, 'definition', () => window.DefinitionProviderRegistry.register(language));
        } catch (e) {}
    },

    _ensureLSPProviders(language) {
        const registry = window.ProviderRegistry;

        try {
            const config = window.LSPConfigManager ? window.LSPConfigManager.getConfig(language) : null;
            const triggerChars = config && config.triggerCharacters ? config.triggerCharacters : ['.', '('];
            registry.ensure(language, 'completion', () => window.LSPCompletionProviderRegistry.register(language, triggerChars));
        } catch (e) {}

        try {
            let sigTriggerChars = ['(', ','];
            if (window.LSPCapabilityChecker) {
                const caps = window.LSPCapabilityChecker.getCapabilities(language);
                if (caps && caps.signatureHelpProvider && caps.signatureHelpProvider.triggerCharacters) {
                    sigTriggerChars = caps.signatureHelpProvider.triggerCharacters;
                }
            }
            registry.ensure(language, 'signatureHelp', () => window.SignatureHelpProviderRegistry.register(language, sigTriggerChars));
        } catch (e) {}

        try {
            registry.ensure(language, 'references', () => window.ReferencesProviderRegistry.register(language));
        } catch (e) {}

        try {
            registry.ensure(language, 'rename', () => window.RenameProviderRegistry.register(language));
        } catch (e) {}

        try {
            registry.ensure(language, 'documentSymbol', () => window.DocumentSymbolProviderRegistry.register(language));
        } catch (e) {}

        try {
            registry.ensure(language, 'foldingRange', () => window.FoldingRangeProviderRegistry.register(language));
        } catch (e) {}
    },

    unregisterNavigation(disposables) {
        if (!disposables || disposables.length === 0) return;
        for (const disposable of disposables) {
            try { disposable.dispose(); } catch (e) {}
        }
    },

    unregisterEditor(filePath) {
        const entry = this._editorRegistry.get(filePath);
        if (!entry) return;
        this.unregisterNavigation(entry.disposables);
        this._editorRegistry.delete(filePath);
    },

    onLSPStatusChanged(language, newStatus) {
        if (newStatus === window.LSP_SERVER_STATUS.READY) {
            this._ensureBaseProviders(language);
            this._ensureLSPProviders(language);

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
            window.ProviderRegistry.disposeTypes(language, this._lspProviderTypes);
            if (window.LSPDiagnosticManager) {
                window.LSPDiagnosticManager.clearDiagnostics(language);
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