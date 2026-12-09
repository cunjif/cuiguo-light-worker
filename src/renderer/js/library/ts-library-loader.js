const TsLibraryLoader = {
    _cache: new Map(),
    _stats: null,

    async loadForWorkspace(root) {
        if (!root) return null;
        if (!window.workspaceAPI || !window.workspaceAPI.libraryScan) return null;
        if (typeof monaco === 'undefined' || !monaco.languages || !monaco.languages.typescript) return null;
        if (this._cache.has(root)) return this._cache.get(root);

        const startedAt = Date.now();
        let scanResult = null;
        try {
            scanResult = await window.workspaceAPI.libraryScan(root);
        } catch (e) {
            scanResult = null;
        }
        if (!scanResult) return null;

        this._applyCompilerOptions(scanResult.tsconfig, root);

        const tsDefaults = monaco.languages.typescript.typescriptDefaults;
        const jsDefaults = monaco.languages.typescript.javascriptDefaults;
        try {
            tsDefaults.setEagerModelSync(true);
            jsDefaults.setEagerModelSync(true);
        } catch (e) {}

        let loaded = 0;
        let bytes = 0;
        for (const file of (scanResult.files || [])) {
            try {
                tsDefaults.addExtraLib(file.content, file.fileUri);
                jsDefaults.addExtraLib(file.content, file.fileUri);
                loaded += 1;
                bytes += file.size || 0;
            } catch (e) {}
        }

        this._stats = {
            root,
            files: loaded,
            bytes,
            skipped: scanResult.skipped || 0,
            elapsedMs: Date.now() - startedAt,
        };
        this._cache.set(root, this._stats);
        return this._stats;
    },

    _applyCompilerOptions(tsconfig, root) {
        const options = {
            target: monaco.languages.typescript.ScriptTarget.ESNext,
            module: monaco.languages.typescript.ModuleKind.ESNext,
            moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
            allowJs: true,
            esModuleInterop: true,
            jsx: monaco.languages.typescript.JsxEmit.React,
            allowNonTsExtensions: true,
        };

        try {
            const compilerOptions = tsconfig && tsconfig.compilerOptions ? tsconfig.compilerOptions : {};
            if (compilerOptions.target && monaco.languages.typescript.ScriptTarget[compilerOptions.target] !== undefined) {
                options.target = monaco.languages.typescript.ScriptTarget[compilerOptions.target];
            }
            if (compilerOptions.module && monaco.languages.typescript.ModuleKind[compilerOptions.module] !== undefined) {
                options.module = monaco.languages.typescript.ModuleKind[compilerOptions.module];
            }
            if (compilerOptions.moduleResolution && monaco.languages.typescript.ModuleResolutionKind[compilerOptions.moduleResolution] !== undefined) {
                options.moduleResolution = monaco.languages.typescript.ModuleResolutionKind[compilerOptions.moduleResolution];
            }
            if (compilerOptions.jsx && monaco.languages.typescript.JsxEmit[compilerOptions.jsx] !== undefined) {
                options.jsx = monaco.languages.typescript.JsxEmit[compilerOptions.jsx];
            }
            if (typeof compilerOptions.allowJs === 'boolean') options.allowJs = compilerOptions.allowJs;
            if (typeof compilerOptions.esModuleInterop === 'boolean') options.esModuleInterop = compilerOptions.esModuleInterop;
        } catch (e) {}

        if (root && window.FileUriUtils) {
            try {
                options.baseUrl = window.FileUriUtils.toUri(root).toString();
            } catch (e) {}
        }

        try {
            monaco.languages.typescript.typescriptDefaults.setCompilerOptions(options);
            monaco.languages.typescript.javascriptDefaults.setCompilerOptions(options);
        } catch (e) {}
    },

    async invalidate(root) {
        if (root) {
            this._cache.delete(root);
        } else {
            this._cache.clear();
        }
    },

    getStats() {
        return this._stats;
    },
};

if (typeof window !== 'undefined') {
    window.TsLibraryLoader = TsLibraryLoader;
}