const FILE_URI_SCHEME = 'file:';

const FileUriUtils = {
    normalize(fsPath) {
        if (!fsPath || typeof fsPath !== 'string') return null;
        let normalized = fsPath.replace(/\\/g, '/');
        normalized = normalized.replace(/^file:\/\/+/i, '');
        if (/^\/[a-zA-Z]:\//.test(normalized)) {
            normalized = normalized.substring(1);
        }
        if (/^[a-zA-Z]:\//.test(normalized)) {
            normalized = normalized[0].toLowerCase() + normalized.substring(1);
        }
        if (normalized.length > 1) {
            normalized = normalized.replace(/\/+$/, '');
        }
        return normalized;
    },

    toUri(fsPath) {
        const normalized = this.normalize(fsPath);
        if (!normalized) return null;
        if (typeof monaco === 'undefined' || !monaco.Uri) return null;
        return monaco.Uri.file(normalized);
    },

    toFsPath(uri) {
        if (!uri) return null;
        if (typeof uri === 'string') {
            if (/^file:/i.test(uri)) {
                if (typeof monaco !== 'undefined' && monaco.Uri) {
                    try { return this.normalize(monaco.Uri.parse(uri).fsPath); } catch (e) {}
                }
                try { return this.normalize(decodeURIComponent(uri.replace(/^file:\/\/+/i, ''))); } catch (e) {}
                return null;
            }
            return this.normalize(uri);
        }
        if (uri.fsPath) return this.normalize(uri.fsPath);
        if (uri.path) return this.normalize(uri.path);
        return null;
    },

    equals(uriA, uriB) {
        const left = this.toFsPath(uriA);
        const right = this.toFsPath(uriB);
        if (!left || !right) return false;
        return left.toLowerCase() === right.toLowerCase();
    },

    isFileUri(uri) {
        if (!uri) return false;
        const value = typeof uri === 'string' ? uri : uri.toString();
        return /^file:/i.test(value);
    },
};

if (typeof window !== 'undefined') {
    window.FileUriUtils = FileUriUtils;
}