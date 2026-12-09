const LOG_LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const DEFAULT_LOG_LEVEL = 'warn';
const LOG_LEVEL_STORAGE_KEY = 'lsp_log_level';

const Logger = {
    setLevel(level) {
        if (!LOG_LEVELS[level]) return;
        try { localStorage.setItem(LOG_LEVEL_STORAGE_KEY, level); } catch (e) {}
    },

    getLevel() {
        try {
            const level = localStorage.getItem(LOG_LEVEL_STORAGE_KEY);
            return LOG_LEVELS[level] ? level : DEFAULT_LOG_LEVEL;
        } catch (e) {
            return DEFAULT_LOG_LEVEL;
        }
    },

    create(scope) {
        const emit = (level, args) => {
            const threshold = LOG_LEVELS[this.getLevel()] || LOG_LEVELS[DEFAULT_LOG_LEVEL];
            if (LOG_LEVELS[level] < threshold) return;
            const fn = level === 'debug' ? console.debug
                : level === 'info' ? console.info
                : level === 'warn' ? console.warn
                : console.error;
            try { fn.call(console, `[${scope}]`, ...args); } catch (e) {}
        };
        return {
            debug: (...args) => emit('debug', args),
            info: (...args) => emit('info', args),
            warn: (...args) => emit('warn', args),
            error: (...args) => emit('error', args),
        };
    },
};

if (typeof window !== 'undefined') {
    window.Logger = Logger;
}