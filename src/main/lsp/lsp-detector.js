import { execFile } from 'child_process';
import os from 'os';

const KNOWN_SERVERS = {
    python: ['pyright-langserver', 'pylsp'],
    java: ['jdtls'],
    go: ['gopls'],
    rust: ['rust-analyzer'],
    c: ['clangd'],
    cpp: ['clangd'],
    typescript: ['typescript-language-server'],
    javascript: ['typescript-language-server'],
};

function locateCommand(command) {
    return new Promise((resolve) => {
        const finder = os.platform() === 'win32' ? 'where' : 'which';
        execFile(finder, [command], { timeout: 4000, windowsHide: true }, (error, stdout) => {
            if (error || !stdout) {
                resolve(null);
                return;
            }
            const first = stdout.split(/\r?\n/).map(line => line.trim()).find(Boolean);
            resolve(first || null);
        });
    });
}

export async function detect() {
    const entries = await Promise.all(
        Object.keys(KNOWN_SERVERS).map(async (language) => {
            const commands = KNOWN_SERVERS[language];
            for (const command of commands) {
                const located = await locateCommand(command);
                if (located) {
                    return [language, { available: true, command, path: located }];
                }
            }
            return [language, { available: false, command: commands[0], path: null }];
        })
    );
    return Object.fromEntries(entries);
}