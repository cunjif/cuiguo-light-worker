const SymbolOutlinePanel = defineComponent({
    name: 'SymbolOutlinePanel',
    props: {
        editor: { type: Object, default: null },
        language: { type: String, default: '' },
    },
    data() {
        return {
            symbols: [],
            refreshTimer: null,
        };
    },
    watch: {
        editor() {
            this.refresh();
            this.bindModelListener();
        },
        language() {
            this.refresh();
        },
    },
    mounted() {
        this.refresh();
        this.bindModelListener();
    },
    beforeUnmount() {
        if (this.refreshTimer) clearTimeout(this.refreshTimer);
        if (this._contentListener) {
            try { this._contentListener.dispose(); } catch (e) {}
            this._contentListener = null;
        }
    },
    methods: {
        bindModelListener() {
            if (this._contentListener) {
                try { this._contentListener.dispose(); } catch (e) {}
                this._contentListener = null;
            }
            if (!this.editor) return;
            this._contentListener = this.editor.onDidChangeModelContent(() => {
                if (this.refreshTimer) clearTimeout(this.refreshTimer);
                this.refreshTimer = setTimeout(() => this.refresh(), 500);
            });
        },
        refresh() {
            const model = this.editor ? this.editor.getModel() : null;
            if (!model || !window.StaticSymbolParser) {
                this.symbols = [];
                return;
            }
            this.symbols = window.StaticSymbolParser.parse(model, this.language);
        },
        icon(kind) {
            const map = {
                class: 'mdi-shape',
                interface: 'mdi-connection',
                struct: 'mdi-cube-outline',
                enum: 'mdi-format-list-bulleted',
                function: 'mdi-function',
                variable: 'mdi-variable',
            };
            return map[kind] || 'mdi-alpha-x-circle-outline';
        },
        jump(symbol) {
            if (!this.editor) return;
            try {
                this.editor.revealLineInCenter(symbol.selectionRange.startLineNumber);
                this.editor.setPosition({
                    lineNumber: symbol.selectionRange.startLineNumber,
                    column: symbol.selectionRange.startColumn,
                });
                this.editor.focus();
            } catch (e) {}
        },
    },
    template: `
    <div class="symbol-outline-panel" style="height:100%;overflow:auto;font-size:12px;">
        <div v-if="symbols.length === 0" class="text-grey pa-2">无符号信息</div>
        <div v-for="symbol in symbols" :key="symbol.name + ':' + symbol.selectionRange.startLineNumber"
            class="d-flex align-center px-2 py-1 symbol-outline-item"
            style="cursor:pointer;"
            @click="jump(symbol)">
            <v-icon size="x-small" class="mr-1">{{ icon(symbol.kind) }}</v-icon>
            <span class="text-truncate">{{ symbol.name }}</span>
            <span class="text-grey ml-auto">&nbsp;{{ symbol.selectionRange.startLineNumber }}</span>
        </div>
    </div>
    `,
});

if (typeof window !== 'undefined') {
    window.SymbolOutlinePanel = SymbolOutlinePanel;
}