const DEFAULT_LSP_CONFIG = {
    python: {
        enabled: false,
        command: 'pyright-langserver',
        args: ['--stdio'],
        rootUri: '',
        triggerCharacters: ['.', '('],
    },
    java: {
        enabled: false,
        command: 'jdtls',
        args: ['--stdio'],
        rootUri: '',
        triggerCharacters: ['.', '(', '<'],
    },
    go: {
        enabled: false,
        command: 'gopls',
        args: ['--stdio'],
        rootUri: '',
        triggerCharacters: ['.', '('],
    },
};

const LSPConfigManager = {
    _config: null,
    _availability: {},
    _callbacks: new Set(),

    getConfig(language) {
        if (!this._config) return null;
        return this._config[language] || null;
    },

    getAllConfig() {
        return this._config;
    },

    getDefaultConfig() {
        return JSON.parse(JSON.stringify(DEFAULT_LSP_CONFIG));
    },

    getAvailability(language) {
        return this._availability ? (this._availability[language] || null) : null;
    },

    async _refreshAvailability() {
        try {
            if (!window.lspAPI || !window.lspAPI.detect) return;
            const result = await window.lspAPI.detect();
            this._availability = result || {};
        } catch (e) {}
    },

    _resolveWorkspaceRootUri() {
        try {
            const wsStore = useWorkspaceStore();
            const workspacePath = wsStore.activeWorkspace && wsStore.activeWorkspace.path;
            if (!workspacePath) return '';
            return window.FileUriUtils ? window.FileUriUtils.toUri(workspacePath).toString() : workspacePath;
        } catch (e) {
            return '';
        }
    },

    async loadConfig() {
        try {
            if (!window.lspConfigAPI) {
                this._config = JSON.parse(JSON.stringify(DEFAULT_LSP_CONFIG));
                this._refreshAvailability();
                return this._config;
            }
            const saved = await window.lspConfigAPI.load();
            this._config = this._mergeWithDefaults(saved);
        } catch (e) {
            this._config = JSON.parse(JSON.stringify(DEFAULT_LSP_CONFIG));
        }
        this._refreshAvailability();
        return this._config;
    },

    _mergeWithDefaults(saved) {
        const merged = JSON.parse(JSON.stringify(DEFAULT_LSP_CONFIG));
        if (saved && typeof saved === 'object') {
            for (const language of Object.keys(saved)) {
                const savedConfig = saved[language];
                if (!savedConfig || typeof savedConfig !== 'object') continue;
                merged[language] = Object.assign(merged[language] || {}, savedConfig);
            }
        }
        return merged;
    },

    validateConfig(config) {
        const errors = [];
        if (!config || typeof config !== 'object') {
            return { valid: false, errors: ['配置不能为空'] };
        }
        if (!config.command || typeof config.command !== 'string' || config.command.trim() === '') {
            errors.push('command 不能为空');
        }
        if (!config.args || !Array.isArray(config.args) || !config.args.every(a => typeof a === 'string')) {
            errors.push('args 必须为字符串数组');
        }
        if (!config.rootUri || typeof config.rootUri !== 'string' || config.rootUri.trim() === '') {
            errors.push('rootUri 不能为空');
        }
        return { valid: errors.length === 0, errors };
    },

    validateLanguageUniqueness(language, existingConfig) {
        if (!existingConfig || typeof existingConfig !== 'object') {
            return { valid: true };
        }
        if (existingConfig[language]) {
            return { valid: false, error: '该语言已有 LSP 插件' };
        }
        return { valid: true };
    },

    async saveConfig(config) {
        try {
            if (!window.lspConfigAPI) {
                return { success: false, error: 'lspConfigAPI not available' };
            }
            await this._refreshAvailability();
            for (const language of Object.keys(config)) {
                const langConfig = config[language];
                if (!langConfig) continue;
                if (langConfig.enabled) {
                    if (!langConfig.rootUri) {
                        const workspaceRootUri = this._resolveWorkspaceRootUri();
                        if (workspaceRootUri) langConfig.rootUri = workspaceRootUri;
                    }
                    const validation = this.validateConfig(langConfig);
                    if (!validation.valid) {
                        return { success: false, error: `${language}: ${validation.errors.join('; ')}` };
                    }
                    const pathCheck = this.validatePath(langConfig.command);
                    if (!pathCheck.valid) {
                        return { success: false, error: `${language}: ${pathCheck.error}` };
                    }
                    const availability = this.getAvailability(language);
                    const command = langConfig.command || '';
                    const isSimpleName = command && !command.includes('/') && !command.includes('\\');
                    if (availability && isSimpleName && !availability.available) {
                        console.warn(`[LSPConfig] 未在 PATH 找到命令 ${command}（${language}），仍允许保存，启动可能失败`);
                    }
                }
            }
            const oldConfig = this._config;
            const result = await window.lspConfigAPI.save(config);
            if (result && result.success) {
                this._config = config;
                this._notifyCallbacks();
                if (oldConfig && window.LSPServerStatusManager) {
                    for (const language of Object.keys(config)) {
                        const wasEnabled = oldConfig[language] && oldConfig[language].enabled;
                        const nowEnabled = config[language] && config[language].enabled;
                        if (wasEnabled && !nowEnabled) {
                            window.LSPServerStatusManager.disablePlugin(language);
                        } else if (!wasEnabled && nowEnabled) {
                            window.LSPServerStatusManager.enablePlugin(language);
                        }
                    }
                }
            }
            return result;
        } catch (e) {
            return { success: false, error: String(e) };
        }
    },

    validatePath(serverPath) {
        if (!serverPath || typeof serverPath !== 'string') {
            return { valid: false, error: '路径不能为空' };
        }
        if (serverPath.includes('..')) {
            return { valid: false, error: '路径不能包含相对路径引用' };
        }
        return { valid: true };
    },

    onConfigChanged(callback) {
        this._callbacks.add(callback);
        return () => this._callbacks.delete(callback);
    },

    _notifyCallbacks() {
        for (const cb of this._callbacks) {
            try { cb(this._config); } catch (e) {}
        }
    },
};

if (typeof window !== 'undefined') {
    window.LSPConfigManager = LSPConfigManager;
    window.DEFAULT_LSP_CONFIG = DEFAULT_LSP_CONFIG;
}