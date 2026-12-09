const HOVER_FALLBACK_MAX_SCAN = 8;
const HOVER_FALLBACK_MAX_SIGNATURE = 160;
const HOVER_FALLBACK_MAX_DOC = 800;

const HoverFallbackParser = {
    parse(model, position, language) {
        const word = model.getWordAtPosition(position);
        if (!word) return null;

        const lineNumber = position.lineNumber;
        const signature = this._extractSignature(model, lineNumber, language);
        const documentation = this._extractDocumentation(model, lineNumber, language);

        const contents = [];
        if (signature) {
            contents.push({ value: '```' + language + '\n' + signature + '\n```', isTrusted: true });
        }
        if (documentation) {
            contents.push({ value: documentation, isTrusted: false });
        }
        if (contents.length === 0) {
            contents.push({ value: '**' + word.word + '** — `' + language + '`', isTrusted: true });
        }

        return {
            contents,
            range: {
                startLineNumber: lineNumber,
                startColumn: word.startColumn,
                endLineNumber: lineNumber,
                endColumn: word.endColumn,
            },
        };
    },

    _extractSignature(model, lineNumber, language) {
        try {
            const lineContent = model.getLineContent(lineNumber).trim();
            if (!lineContent) return null;
            const patterns = (window.DefinitionProviderRegistry && window.DefinitionProviderRegistry._getDefinitionPatterns)
                ? window.DefinitionProviderRegistry._getDefinitionPatterns(language)
                : [];
            for (const pattern of patterns) {
                if (pattern.test(lineContent)) {
                    return lineContent.length > HOVER_FALLBACK_MAX_SIGNATURE
                        ? lineContent.substring(0, HOVER_FALLBACK_MAX_SIGNATURE) + ' …'
                        : lineContent;
                }
            }
            return null;
        } catch (e) {
            return null;
        }
    },

    _extractDocumentation(model, lineNumber, language) {
        try {
            const doc = this._extractDocstring(model, lineNumber, language) || this._extractLeadingComment(model, lineNumber);
            if (!doc) return null;
            return doc.length > HOVER_FALLBACK_MAX_DOC ? doc.substring(0, HOVER_FALLBACK_MAX_DOC) + ' …' : doc;
        } catch (e) {
            return null;
        }
    },

    _extractDocstring(model, lineNumber, language) {
        if (language !== 'python') return null;
        const lineContent = model.getLineContent(lineNumber);
        if (!/^\s*(def|class)\s+/.test(lineContent)) return null;

        const maxLine = Math.min(model.getLineCount(), lineNumber + HOVER_FALLBACK_MAX_SCAN);
        for (let ln = lineNumber + 1; ln <= maxLine; ln++) {
            const text = model.getLineContent(ln).trim();
            if (!text) continue;
            const match = text.match(/^("""|''')/);
            if (!match) return null;
            const quote = match[1];
            const rest = text.substring(3);
            const endIndex = rest.indexOf(quote);
            if (endIndex >= 0) return rest.substring(0, endIndex).trim();

            const parts = [rest];
            for (let next = ln + 1; next <= maxLine; next++) {
                const nextText = model.getLineContent(next);
                const index = nextText.indexOf(quote);
                if (index >= 0) {
                    parts.push(nextText.substring(0, index));
                    return parts.join('\n').trim();
                }
                parts.push(nextText);
            }
            return parts.join('\n').trim();
        }
        return null;
    },

    _extractLeadingComment(model, lineNumber) {
        const lines = [];
        for (let ln = lineNumber - 1; ln >= 1 && lines.length < HOVER_FALLBACK_MAX_SCAN; ln--) {
            const text = model.getLineContent(ln).trim();
            if (!text) {
                if (lines.length > 0) break;
                continue;
            }
            const isLineComment = text.startsWith('//') ||
                (text.startsWith('#') && !text.startsWith('#include') && !text.startsWith('#define') && !text.startsWith('#!'));
            if (isLineComment) {
                lines.unshift(text.replace(/^(\/\/|#)\s?/, ''));
                continue;
            }
            if (text.endsWith('*/')) {
                const block = [text];
                for (let k = ln - 1; k >= 1 && block.length < HOVER_FALLBACK_MAX_SCAN; k--) {
                    const blockText = model.getLineContent(k).trim();
                    block.unshift(blockText);
                    if (blockText.startsWith('/*') || blockText.startsWith('/**')) break;
                }
                const joined = block.join('\n')
                    .replace(/^\s*\/\*\*?/, '')
                    .replace(/\*\/\s*$/, '')
                    .split('\n')
                    .map(line => line.replace(/^\s*\*\s?/, '').trim())
                    .filter(Boolean)
                    .join('\n');
                if (joined) return joined;
                break;
            }
            break;
        }
        return lines.length > 0 ? lines.join('\n') : null;
    },
};

if (typeof window !== 'undefined') {
    window.HoverFallbackParser = HoverFallbackParser;
}