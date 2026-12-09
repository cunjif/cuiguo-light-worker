const ProviderRegistry = {
    _entries: new Map(),

    _toDisposables(value) {
        if (!value) return [];
        return Array.isArray(value) ? value.slice() : [value];
    },

    ensure(language, type, factory) {
        const key = `${language}:${type}`;
        if (this._entries.has(key)) {
            return this._entries.get(key).value;
        }
        let value = null;
        try {
            value = factory();
        } catch (e) {
            value = null;
        }
        if (!value) return null;
        this._entries.set(key, { value, disposables: this._toDisposables(value) });
        return value;
    },

    get(language, type) {
        const entry = this._entries.get(`${language}:${type}`);
        return entry ? entry.value : null;
    },

    has(language, type) {
        return this._entries.has(`${language}:${type}`);
    },

    dispose(language, type) {
        const key = `${language}:${type}`;
        const entry = this._entries.get(key);
        if (!entry) return;
        for (const disposable of entry.disposables) {
            try { disposable.dispose(); } catch (e) {}
        }
        this._entries.delete(key);
    },

    disposeTypes(language, types) {
        for (const type of types || []) {
            this.dispose(language, type);
        }
    },

    disposeAll(language) {
        const prefix = `${language}:`;
        for (const key of [...this._entries.keys()]) {
            if (!key.startsWith(prefix)) continue;
            this.dispose(language, key.substring(prefix.length));
        }
    },
};

if (typeof window !== 'undefined') {
    window.ProviderRegistry = ProviderRegistry;
}