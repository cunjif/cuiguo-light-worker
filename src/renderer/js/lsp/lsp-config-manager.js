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

    async loadConfig() {
        try {
            if (!window.lspConfigAPI) {
                this._config = JSON.parse(JSON.stringify(DEFAULT_LSP_CONFIG));
                return this._config;
            }
            const saved = await window.lspConfigAPI.load();
            if (saved) {
                this._config = saved;
            } else {
                this._config = JSON.parse(JSON.stringify(DEFAULT_LSP_CONFIG));
            }
            return this._config;
        } catch (e) {
            this._config = JSON.parse(JSON.stringify(DEFAULT_LSP_CONFIG));
            return this._config;
        }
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
            for (const language of Object.keys(config)) {
                const langConfig = config[language];
                if (!langConfig) continue;
                if (langConfig.enabled) {
                    const validation = this.validateConfig(langConfig);
                    if (!validation.valid) {
                        return { success: false, error: `${language}: ${validation.errors.join('; ')}` };
                    }
                    const pathCheck = this.validatePath(langConfig.command);
                    if (!pathCheck.valid) {
                        return { success: false, error: `${language}: ${pathCheck.error}` };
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