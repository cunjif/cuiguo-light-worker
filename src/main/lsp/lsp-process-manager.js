import { spawn, execFile } from 'child_process';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { fileURLToPath } from 'url';

const LSP_SERVER_STATUS = {
    STOPPED: 'stopped',
    STARTING: 'starting',
    READY: 'ready',
    ERROR: 'error',
    UNAVAILABLE: 'unavailable',
};

const MAX_RESTART_COUNT = 3;
const MEMORY_LIMIT_MB = 512;
const INITIALIZE_TIMEOUT_MS = 15000;
const SHUTDOWN_TIMEOUT_MS = 5000;

class LSPProcessManager {
    constructor() {
        this.servers = new Map();
        this.statusCallbacks = new Set();
        this.diagnosticCallbacks = new Set();
        this.capabilityChangeCallbacks = new Set();
        this.requestIdCounter = 0;
        this.pendingRequests = new Map();
        this.restartCounts = new Map();
        this.memoryCheckInterval = null;
    }

    startLanguageServer(language, command, args, rootUri) {
        if (this.servers.has(language)) {
            const existing = this.servers.get(language);
            if (existing.status === LSP_SERVER_STATUS.READY || existing.status === LSP_SERVER_STATUS.STARTING) {
                return { success: true, message: 'Server already running' };
            }
        }

        try {
            let workingDirectory = process.cwd();
            if (rootUri) {
                try {
                    const resolvedRoot = fileURLToPath(rootUri);
                    workingDirectory = (fs.existsSync(resolvedRoot) && fs.statSync(resolvedRoot).isDirectory())
                        ? resolvedRoot
                        : path.dirname(resolvedRoot);
                } catch (e) {
                    workingDirectory = process.cwd();
                }
            }
            const child = spawn(command, args || [], {
                stdio: ['pipe', 'pipe', 'pipe'],
                cwd: workingDirectory,
            });

            const serverInfo = {
                process: child,
                status: LSP_SERVER_STATUS.STARTING,
                language,
                command,
                args,
                rootUri,
                buffer: Buffer.alloc(0),
                capabilities: null,
            };

            this.servers.set(language, serverInfo);
            this._setStatus(language, LSP_SERVER_STATUS.STARTING);

            child.stdout.on('data', (data) => this._onStdoutData(language, data));
            child.stderr.on('data', (data) => {
                console.error(`[LSP ${language}] stderr:`, data.toString());
            });
            child.on('exit', (code, signal) => {
                this._onProcessExit(language, code, signal);
            });

            this._initializeServer(language, rootUri).catch((err) => {
                console.error(`[LSP ${language}] Initialize failed:`, err);
                this._setStatus(language, LSP_SERVER_STATUS.ERROR);
            });

            this._startMemoryCheck();
            return { success: true };
        } catch (err) {
            console.error(`[LSP ${language}] Failed to start:`, err);
            this._setStatus(language, LSP_SERVER_STATUS.ERROR);
            return { success: false, error: String(err) };
        }
    }

    async _initializeServer(language, rootUri) {
        let workspaceName = '';
        if (rootUri) {
            try {
                workspaceName = path.basename(fileURLToPath(rootUri));
            } catch (e) {
                workspaceName = path.basename(rootUri);
            }
        }
        const initParams = {
            processId: process.pid,
            clientInfo: { name: 'chat-mcp', version: '1.0.0' },
            rootUri: rootUri || null,
            workspaceFolders: rootUri ? [{ uri: rootUri, name: workspaceName }] : null,
            capabilities: {
                textDocument: {
                    synchronization: {
                        didOpen: true,
                        didChange: true,
                        didClose: true,
                        willSave: false,
                        willSaveWaitUntil: false,
                        save: false,
                    },
                    hover: {
                        dynamicRegistration: false,
                        contentFormat: ['markdown', 'plaintext'],
                    },
                    definition: {
                        dynamicRegistration: false,
                        linkSupport: false,
                    },
                    completion: {
                        dynamicRegistration: false,
                        completionItem: {
                            snippetSupport: false,
                            documentationFormat: ['markdown', 'plaintext'],
                        },
                    },
                    signatureHelp: {
                        dynamicRegistration: false,
                        signatureInformation: {
                            documentationFormat: ['markdown', 'plaintext'],
                        },
                    },
                    references: {
                        dynamicRegistration: false,
                    },
                    rename: {
                        dynamicRegistration: false,
                        prepareSupport: true,
                    },
                    documentSymbol: {
                        dynamicRegistration: false,
                        hierarchicalDocumentSymbolSupport: true,
                    },
                    foldingRange: {
                        dynamicRegistration: false,
                    },
                },
                workspace: {
                    fileOperations: {
                        dynamicRegistration: false,
                    },
                    didChangeWatchedFiles: {
                        dynamicRegistration: true,
                    },
                },
            },
        };

        const result = await this._sendRequestInternal(language, 'initialize', initParams, INITIALIZE_TIMEOUT_MS);
        if (!result) {
            throw new Error('Initialize timed out');
        }

        const serverInfo = this.servers.get(language);
        if (serverInfo) {
            serverInfo.capabilities = result.capabilities || {};
        }

        this._sendNotificationInternal(language, 'initialized', {});

        this._setStatus(language, LSP_SERVER_STATUS.READY);
    }

    _onStdoutData(language, data) {
        const serverInfo = this.servers.get(language);
        if (!serverInfo) return;

        serverInfo.buffer = Buffer.concat([serverInfo.buffer, data]);

        while (serverInfo.buffer.length > 0) {
            const headerEnd = serverInfo.buffer.indexOf('\r\n\r\n');
            if (headerEnd === -1) break;

            const header = serverInfo.buffer.slice(0, headerEnd).toString('utf8');
            const bodyStart = headerEnd + 4;

            let contentLength = 0;
            for (const line of header.split('\r\n')) {
                if (line.toLowerCase().startsWith('content-length:')) {
                    contentLength = parseInt(line.substring(15).trim(), 10);
                }
            }

            if (!Number.isFinite(contentLength) || contentLength < 0) {
                serverInfo.buffer = serverInfo.buffer.slice(bodyStart);
                continue;
            }

            if (serverInfo.buffer.length < bodyStart + contentLength) break;

            const body = serverInfo.buffer.slice(bodyStart, bodyStart + contentLength).toString('utf8');
            serverInfo.buffer = serverInfo.buffer.slice(bodyStart + contentLength);

            try {
                const message = JSON.parse(body);
                this._handleMessage(language, message);
            } catch (e) {
                console.error(`[LSP ${language}] Failed to parse message:`, e);
            }
        }
    }

    _handleMessage(language, message) {
        if (message.id !== undefined && message.result !== undefined) {
            const pending = this.pendingRequests.get(message.id);
            if (pending) {
                if (pending.cancelled) {
                    pending.resolve({ requestId: message.id, result: null });
                } else {
                    pending.resolve({ requestId: message.id, result: message.result });
                }
                this.pendingRequests.delete(message.id);
            }
        } else if (message.id !== undefined && message.error !== undefined) {
            console.error(`[LSP ${language}] Request failed`, {
                requestId: message.id,
                code: message.error.code,
                message: message.error.message,
            });
            const pending = this.pendingRequests.get(message.id);
            if (pending) {
                pending.resolve({ requestId: message.id, result: null });
                this.pendingRequests.delete(message.id);
            }
        } else if (message.id !== undefined && message.method !== undefined) {
            this._handleServerRequest(language, message);
        } else if (message.id === undefined && message.method !== undefined) {
            if (message.method === 'textDocument/publishDiagnostics') {
                const params = message.params || {};
                for (const callback of this.diagnosticCallbacks) {
                    try {
                        callback(language, params.uri, params.diagnostics || []);
                    } catch (e) {
                    }
                }
            } else if (message.method === 'client/registerCapability') {
                const params = message.params || {};
                const registrations = params.registrations || [];
                const serverInfo = this.servers.get(language);
                if (serverInfo && serverInfo.capabilities) {
                    for (const reg of registrations) {
                        try {
                            const method = reg.method || '';
                            const regOptions = reg.registerOptions || {};
                            if (method.startsWith('textDocument/')) {
                                const capField = method.replace('textDocument/', '') + 'Provider';
                                serverInfo.capabilities[capField] = regOptions;
                            }
                        } catch (e) {}
                    }
                    for (const callback of this.capabilityChangeCallbacks) {
                        try {
                            callback(language, serverInfo.capabilities);
                        } catch (e) {}
                    }
                }
            } else {
                console.log(`[LSP ${language}] Unhandled notification: ${message.method}`);
            }
        }
    }

    _handleServerRequest(language, message) {
        const method = message.method;
        let result = null;

        if (method === 'workspace/configuration') {
            const items = message.params && Array.isArray(message.params.items) ? message.params.items : [];
            result = items.map(() => ({}));
        } else if (method === 'client/registerCapability') {
            const registrations = message.params && Array.isArray(message.params.registrations)
                ? message.params.registrations
                : [];
            const serverInfo = this.servers.get(language);
            if (serverInfo) {
                if (!serverInfo.capabilities) serverInfo.capabilities = {};
                for (const reg of registrations) {
                    try {
                        const regMethod = reg.method || '';
                        if (regMethod.startsWith('textDocument/')) {
                            const capField = regMethod.replace('textDocument/', '') + 'Provider';
                            serverInfo.capabilities[capField] = reg.registerOptions || {};
                        }
                    } catch (e) {}
                }
                for (const callback of this.capabilityChangeCallbacks) {
                    try { callback(language, serverInfo.capabilities); } catch (e) {}
                }
            }
            result = null;
        } else if (method === 'workspace/applyEdit') {
            result = { applied: false };
        }

        this._sendResponse(language, message.id, result);
    }

    _sendResponse(language, id, result) {
        const serverInfo = this.servers.get(language);
        if (!serverInfo || !serverInfo.process || !serverInfo.process.stdin.writable) return;
        const body = JSON.stringify({
            jsonrpc: '2.0',
            id,
            result: result === undefined ? null : result,
        });
        const header = `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n`;
        try {
            serverInfo.process.stdin.write(header + body);
        } catch (e) {}
    }

    _onProcessExit(language, code, signal) {
        const serverInfo = this.servers.get(language);
        if (!serverInfo) return;

        this.pendingRequests.forEach((pending, id) => {
            if (pending.language === language) {
                pending.resolve({ requestId: id, result: null });
                this.pendingRequests.delete(id);
            }
        });

        if (code !== 0 && code !== null) {
            const restartCount = this.restartCounts.get(language) || 0;
            if (restartCount < MAX_RESTART_COUNT) {
                this.restartCounts.set(language, restartCount + 1);
                console.log(`[LSP ${language}] Process exited (code=${code}), restarting (${restartCount + 1}/${MAX_RESTART_COUNT})...`);
                this.servers.delete(language);
                setTimeout(() => {
                    this.startLanguageServer(language, serverInfo.command, serverInfo.args, serverInfo.rootUri);
                }, 1000);
            } else {
                console.error(`[LSP ${language}] Max restart count reached, marking as unavailable`);
                this._setStatus(language, LSP_SERVER_STATUS.UNAVAILABLE);
            }
        } else {
            this._setStatus(language, LSP_SERVER_STATUS.STOPPED);
        }
    }

    async stopLanguageServer(language) {
        const serverInfo = this.servers.get(language);
        if (!serverInfo) {
            return { success: true, message: 'Server not running' };
        }

        try {
            await this._sendRequestInternal(language, 'shutdown', {}, SHUTDOWN_TIMEOUT_MS);
        } catch (e) {
        }

        this._sendNotificationInternal(language, 'exit', {});

        try {
            serverInfo.process.kill('SIGTERM');
        } catch (e) {
        }

        this.servers.delete(language);
        this.restartCounts.delete(language);
        this._setStatus(language, LSP_SERVER_STATUS.STOPPED);

        return { success: true };
    }

    async sendRequest(language, method, params, timeoutMs = 5000) {
        return this._sendRequestInternal(language, method, params, timeoutMs);
    }

    sendNotification(language, method, params) {
        this._sendNotificationInternal(language, method, params);
    }

    cancelRequest(language, requestId) {
        const pending = this.pendingRequests.get(requestId);
        if (pending && pending.language === language) {
            pending.cancelled = true;
            this._sendNotificationInternal(language, '$/cancelRequest', { id: requestId });
        }
    }

    getCapabilities(language) {
        const serverInfo = this.servers.get(language);
        return serverInfo ? serverInfo.capabilities : null;
    }

    onCapabilityChanged(callback) {
        this.capabilityChangeCallbacks.add(callback);
        return () => this.capabilityChangeCallbacks.delete(callback);
    }

    _sendRequestInternal(language, method, params, timeoutMs) {
        return new Promise((resolve) => {
            const serverInfo = this.servers.get(language);
            if (!serverInfo || !serverInfo.process || !serverInfo.process.stdin.writable) {
                resolve({ requestId: -1, result: null });
                return;
            }

            const id = ++this.requestIdCounter;
            const message = {
                jsonrpc: '2.0',
                id,
                method,
                params: params || {},
            };

            this.pendingRequests.set(id, { resolve, language, cancelled: false });

            const body = JSON.stringify(message);
            const header = `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n`;

            try {
                serverInfo.process.stdin.write(header + body);
            } catch (e) {
                this.pendingRequests.delete(id);
                resolve({ requestId: id, result: null });
                return;
            }

            setTimeout(() => {
                if (this.pendingRequests.has(id)) {
                    this.pendingRequests.delete(id);
                    resolve({ requestId: id, result: null });
                }
            }, timeoutMs);
        });
    }

    _sendNotificationInternal(language, method, params) {
        const serverInfo = this.servers.get(language);
        if (!serverInfo || !serverInfo.process || !serverInfo.process.stdin.writable) {
            return;
        }

        const message = {
            jsonrpc: '2.0',
            method,
            params: params || {},
        };

        const body = JSON.stringify(message);
        const header = `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n`;

        try {
            serverInfo.process.stdin.write(header + body);
        } catch (e) {
        }
    }

    getStatus(language) {
        const serverInfo = this.servers.get(language);
        return serverInfo ? serverInfo.status : LSP_SERVER_STATUS.STOPPED;
    }

    onStatusChanged(callback) {
        this.statusCallbacks.add(callback);
        return () => this.statusCallbacks.delete(callback);
    }

    onDiagnostics(callback) {
        this.diagnosticCallbacks.add(callback);
        return () => this.diagnosticCallbacks.delete(callback);
    }

    _setStatus(language, status) {
        const serverInfo = this.servers.get(language);
        if (serverInfo) {
            serverInfo.status = status;
        }
        for (const callback of this.statusCallbacks) {
            try {
                callback(language, status);
            } catch (e) {
            }
        }
    }

    _startMemoryCheck() {
        if (this.memoryCheckInterval) return;
        this.memoryCheckInterval = setInterval(async () => {
            for (const [language, serverInfo] of this.servers) {
                if (!serverInfo.process || serverInfo.process.killed) continue;
                try {
                    const pid = serverInfo.process.pid;
                    if (!pid) continue;
                    const memBytes = await this._getProcessMemory(pid);
                    if (memBytes !== null && memBytes > MEMORY_LIMIT_MB * 1024 * 1024) {
                        console.warn(`[LSP ${language}] Memory limit exceeded (${Math.round(memBytes / 1024 / 1024)}MB), restarting...`);
                        this.stopLanguageServer(language).then(() => {
                            setTimeout(() => {
                                this.startLanguageServer(language, serverInfo.command, serverInfo.args, serverInfo.rootUri);
                            }, 1000);
                        });
                    }
                } catch (e) {
                }
            }
        }, 60000);
    }

    async _getProcessMemory(pid) {
        try {
            const platform = os.platform();
            if (platform === 'win32') {
                const output = await this._execFileAsync('powershell', [
                    '-NoProfile',
                    '-Command',
                    `(Get-Process -Id ${pid}).WorkingSet64`,
                ]);
                const value = parseInt(output.trim(), 10);
                return Number.isFinite(value) ? value : null;
            }
            if (platform === 'linux') {
                const fs = await import('fs');
                const status = await fs.promises.readFile(`/proc/${pid}/status`, 'utf-8');
                const vmRssMatch = status.match(/VmRSS:\s+(\d+)\s+kB/);
                return vmRssMatch ? parseInt(vmRssMatch[1], 10) * 1024 : null;
            }
            if (platform === 'darwin') {
                const output = await this._execFileAsync('ps', ['-p', String(pid), '-o', 'rss=']);
                const rss = parseInt(output.trim(), 10);
                return Number.isFinite(rss) ? rss * 1024 : null;
            }
            return null;
        } catch (e) {
            return null;
        }
    }

    _execFileAsync(file, args) {
        return new Promise((resolve, reject) => {
            execFile(file, args, { timeout: 5000, windowsHide: true }, (error, stdout) => {
                if (error) {
                    reject(error);
                    return;
                }
                resolve(stdout || '');
            });
        });
    }

    stopAllServers() {
        for (const language of this.servers.keys()) {
            this.stopLanguageServer(language);
        }
        if (this.memoryCheckInterval) {
            clearInterval(this.memoryCheckInterval);
            this.memoryCheckInterval = null;
        }
    }
}

export { LSPProcessManager, LSP_SERVER_STATUS };