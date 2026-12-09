const FILE_SYMBOL_SEARCH_MAX_RESULTS = 200;

const FileSymbolSearch = {
    _overlay: null,

    registerAction(editor, language) {
        try {
            const keybinding = monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyO;
            return editor.addAction({
                id: 'file-symbol-search',
                label: 'Go to Symbol in File',
                keybindings: [keybinding],
                run: (ed) => FileSymbolSearch.open(ed, language),
            });
        } catch (e) {
            return null;
        }
    },

    _collectSymbols(model, language) {
        if (window.StaticSymbolParser) {
            return window.StaticSymbolParser.flatten(window.StaticSymbolParser.parse(model, language));
        }
        return [];
    },

    open(editor, language) {
        const model = editor ? editor.getModel() : null;
        if (!model) return;

        FileSymbolSearch.close();
        const symbols = FileSymbolSearch._collectSymbols(model, language);
        if (!symbols.length) return;

        const overlay = document.createElement('div');
        overlay.className = 'file-symbol-search-overlay';
        overlay.style.cssText = [
            'position:fixed',
            'top:12%',
            'left:50%',
            'transform:translateX(-50%)',
            'width:420px',
            'max-height:60vh',
            'background:#fff',
            'border:1px solid #d0d0d0',
            'border-radius:6px',
            'box-shadow:0 6px 24px rgba(0,0,0,0.18)',
            'z-index:100000',
            'display:flex',
            'flex-direction:column',
            'overflow:hidden',
            'font-size:13px',
        ].join(';');

        const input = document.createElement('input');
        input.type = 'text';
        input.placeholder = 'Search symbols in file';
        input.style.cssText = 'border:none;outline:none;padding:10px 12px;border-bottom:1px solid #eee;font-size:13px;';

        const list = document.createElement('div');
        list.style.cssText = 'overflow:auto;max-height:calc(60vh - 40px);';

        overlay.appendChild(input);
        overlay.appendChild(list);
        document.body.appendChild(overlay);
        FileSymbolSearch._overlay = overlay;

        let filtered = symbols.slice(0, FILE_SYMBOL_SEARCH_MAX_RESULTS);
        let activeIndex = 0;

        const render = () => {
            list.innerHTML = '';
            if (!filtered.length) {
                const empty = document.createElement('div');
                empty.textContent = 'No symbols';
                empty.style.cssText = 'padding:10px 12px;color:#999;';
                list.appendChild(empty);
                return;
            }
            filtered.forEach((symbol, index) => {
                const item = document.createElement('div');
                item.textContent = `${symbol.name}  (${symbol.kind}) · L${symbol.selectionRange.startLineNumber}`;
                item.style.cssText = [
                    'padding:8px 12px',
                    'cursor:pointer',
                    index === activeIndex ? 'background:#e8f0fe' : 'background:transparent',
                ].join(';');
                item.onmouseenter = () => { activeIndex = index; render(); };
                item.onclick = () => select(symbol);
                list.appendChild(item);
            });
        };

        const select = (symbol) => {
            try {
                const line = symbol.selectionRange.startLineNumber;
                const column = symbol.selectionRange.startColumn;
                editor.revealLineInCenter(line);
                editor.setPosition({ lineNumber: line, column });
                editor.focus();
            } catch (e) {}
            FileSymbolSearch.close();
        };

        const applyFilter = () => {
            const query = input.value.trim().toLowerCase();
            filtered = symbols
                .filter(symbol => !query || symbol.name.toLowerCase().includes(query))
                .slice(0, FILE_SYMBOL_SEARCH_MAX_RESULTS);
            activeIndex = 0;
            render();
        };

        input.oninput = applyFilter;
        input.onkeydown = (event) => {
            if (event.key === 'Escape') {
                FileSymbolSearch.close();
            } else if (event.key === 'ArrowDown') {
                activeIndex = Math.min(activeIndex + 1, filtered.length - 1);
                render();
                event.preventDefault();
            } else if (event.key === 'ArrowUp') {
                activeIndex = Math.max(activeIndex - 1, 0);
                render();
                event.preventDefault();
            } else if (event.key === 'Enter') {
                if (filtered[activeIndex]) select(filtered[activeIndex]);
                event.preventDefault();
            }
        };

        render();
        input.focus();
    },

    close() {
        if (this._overlay && this._overlay.parentNode) {
            this._overlay.parentNode.removeChild(this._overlay);
        }
        this._overlay = null;
    },
};

if (typeof window !== 'undefined') {
    window.FileSymbolSearch = FileSymbolSearch;
}