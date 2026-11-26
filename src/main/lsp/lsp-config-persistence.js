import fs from 'fs';
import path from 'path';
import os from 'os';

class LSPConfigPersistence {
    constructor() {
        this.configDir = path.join(os.homedir(), '.chat-mcp', 'config');
        this.configFile = path.join(this.configDir, 'lsp-config.json');
    }

    save(config) {
        try {
            fs.mkdirSync(this.configDir, { recursive: true });
            fs.writeFileSync(this.configFile, JSON.stringify(config, null, 2), 'utf-8');
            return { success: true };
        } catch (err) {
            return { success: false, error: String(err) };
        }
    }

    load() {
        try {
            if (!fs.existsSync(this.configFile)) {
                return null;
            }
            const data = fs.readFileSync(this.configFile, 'utf-8');
            const parsed = JSON.parse(data);
            if (!parsed || typeof parsed !== 'object') {
                return null;
            }
            const defaults = {
                enabled: false,
                triggerCharacters: ['.', '('],
            };
            for (const language of Object.keys(parsed)) {
                try {
                    const config = parsed[language];
                    if (!config || typeof config !== 'object') {
                        continue;
                    }
                    if (config.enabled === undefined) {
                        config.enabled = defaults.enabled;
                    }
                    if (!config.triggerCharacters || !Array.isArray(config.triggerCharacters)) {
                        config.triggerCharacters = [...defaults.triggerCharacters];
                    }
                    if (!config.args || !Array.isArray(config.args)) {
                        config.args = [];
                    }
                    if (config.command === undefined) {
                        config.command = '';
                    }
                    if (config.rootUri === undefined) {
                        config.rootUri = '';
                    }
                } catch (e) {
                    continue;
                }
            }
            return parsed;
        } catch (err) {
            return null;
        }
    }
}

export { LSPConfigPersistence };