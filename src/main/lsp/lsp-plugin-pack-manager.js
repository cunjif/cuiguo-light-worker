import { LSPConfigPersistence } from './lsp-config-persistence.js';

class LSPPluginPackManager {
    constructor(lspProcessManager) {
        this.configPersistence = new LSPConfigPersistence();
        this.lspProcessManager = lspProcessManager;
    }

    async install(packageName) {
        try {
            const config = this.configPersistence.load();
            if (config && config[packageName]) {
                return { success: false, message: '该语言已有 LSP 插件' };
            }
            return { success: false, message: '请通过导入配置方式安装插件' };
        } catch (e) {
            return { success: false, message: String(e) };
        }
    }

    async uninstall(language) {
        try {
            const config = this.configPersistence.load();
            if (!config || !config[language]) {
                return { success: false, message: '未找到该语言的配置' };
            }
            delete config[language];
            const saveResult = this.configPersistence.save(config);
            if (!saveResult.success) {
                return { success: false, message: saveResult.error };
            }
            this.lspProcessManager.stopLanguageServer(language);
            return { success: true, message: '插件已卸载' };
        } catch (e) {
            return { success: false, message: String(e) };
        }
    }

    async importConfig(fileData) {
        try {
            let parsed;
            if (typeof fileData === 'string') {
                parsed = JSON.parse(fileData);
            } else if (fileData && fileData.data) {
                const jsonStr = Buffer.from(fileData.data).toString('utf-8');
                parsed = JSON.parse(jsonStr);
            } else {
                parsed = fileData;
            }
            if (!parsed || typeof parsed !== 'object') {
                return { success: false, message: '配置文件格式错误' };
            }
            const config = this.configPersistence.load() || {};
            for (const language of Object.keys(parsed)) {
                const langConfig = parsed[language];
                if (!langConfig || typeof langConfig !== 'object') continue;
                if (!langConfig.command || !langConfig.args || !langConfig.rootUri) {
                    return { success: false, message: `${language}: 缺少必填字段` };
                }
                if (config[language]) {
                    return { success: false, message: `${language}: 该语言已有 LSP 插件` };
                }
                config[language] = langConfig;
            }
            const saveResult = this.configPersistence.save(config);
            if (!saveResult.success) {
                return { success: false, message: saveResult.error };
            }
            return { success: true, message: '配置已导入' };
        } catch (e) {
            return { success: false, message: '配置文件格式错误' };
        }
    }

    async exportConfig(language) {
        try {
            const config = this.configPersistence.load();
            if (!config || !config[language]) {
                return { success: false, message: '未找到该语言的配置' };
            }
            const exportData = { [language]: config[language] };
            return { success: true, data: JSON.stringify(exportData, null, 2) };
        } catch (e) {
            return { success: false, message: String(e) };
        }
    }
}

export { LSPPluginPackManager };