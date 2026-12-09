const STATIC_SYMBOL_NAME_PATTERN = /(?:def|class|function|func|fn|interface|struct|enum|type|const|let|var|module|namespace|trait|impl|object)\s+([A-Za-z_$][\w$]*)/;

const StaticSymbolParser = {
    parse(model, language) {
        const symbols = [];
        if (!model) return symbols;

        const patterns = (window.DefinitionProviderRegistry && window.DefinitionProviderRegistry._getDefinitionPatterns)
            ? window.DefinitionProviderRegistry._getDefinitionPatterns(language)
            : [];
        if (!patterns.length) return symbols;

        const lineCount = model.getLineCount();
        for (let lineNumber = 1; lineNumber <= lineCount; lineNumber++) {
            const lineContent = model.getLineContent(lineNumber);
            if (!lineContent || !lineContent.trim()) continue;
            if (!patterns.some(pattern => pattern.test(lineContent))) continue;

            const match = lineContent.match(STATIC_SYMBOL_NAME_PATTERN);
            if (!match || !match[1]) continue;

            const name = match[1];
            const startColumn = lineContent.indexOf(name) + 1;
            const endColumn = startColumn + name.length;
            symbols.push({
                name,
                detail: lineContent.trim().substring(0, 120),
                kind: StaticSymbolParser._inferKind(lineContent),
                selectionRange: {
                    startLineNumber: lineNumber,
                    startColumn,
                    endLineNumber: lineNumber,
                    endColumn,
                },
                range: {
                    startLineNumber: lineNumber,
                    startColumn: 1,
                    endLineNumber: lineNumber,
                    endColumn: lineContent.length + 1,
                },
                children: [],
                source: 'static',
            });
        }
        return symbols;
    },

    _inferKind(lineContent) {
        const text = lineContent.trim();
        if (/^(export\s+)?(abstract\s+)?class\b/.test(text)) return 'class';
        if (/^(export\s+)?interface\b/.test(text)) return 'interface';
        if (/^(export\s+)?(struct|type)\b/.test(text)) return 'struct';
        if (/^(export\s+)?enum\b/.test(text)) return 'enum';
        if (/^(export\s+)?(const|let|var)\b/.test(text)) return 'variable';
        if (/\b(def|function|func|fn|fun)\b/.test(text)) return 'function';
        return 'symbol';
    },

    flatten(symbols) {
        const result = [];
        const walk = (list) => {
            for (const symbol of list || []) {
                result.push(symbol);
                if (symbol.children && symbol.children.length) walk(symbol.children);
            }
        };
        walk(symbols);
        return result;
    },

    findDefinition(model, position, language) {
        const word = model.getWordAtPosition(position);
        if (!word) return null;

        const symbols = StaticSymbolParser.flatten(StaticSymbolParser.parse(model, language));
        const target = symbols.find(symbol =>
            symbol.name === word.word &&
            !(symbol.selectionRange.startLineNumber === position.lineNumber &&
              symbol.selectionRange.startColumn === word.startColumn)
        );
        if (!target) return null;

        return {
            uri: model.uri,
            range: {
                startLineNumber: target.selectionRange.startLineNumber,
                startColumn: target.selectionRange.startColumn,
                endLineNumber: target.selectionRange.endLineNumber,
                endColumn: target.selectionRange.endColumn,
            },
        };
    },
};

if (typeof window !== 'undefined') {
    window.StaticSymbolParser = StaticSymbolParser;
}