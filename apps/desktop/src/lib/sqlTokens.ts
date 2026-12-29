// No lookbehind: WebKit before Safari 16.4 rejects the module, and the build targets safari14.
// An unclosed quote or bracket runs to the end, so the scan never starts it over.
const SQL_TOKEN =
  /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'[^']*(?:''[^']*)*('?)|\$(?:[\p{L}_][\p{L}\p{N}_]*)?\$|"[^"]*"?|`[^`]*`?|\[[^\]]*(?:\]\][^\]]*)*\]?|[\p{L}\p{N}_$]+|\S/gu;

export interface SqlToken {
  text: string;
  start: number;
}

/** Null when a string literal never closes: the literals were misread, as with MySQL's \' escape. */
export function sqlTokens(sql: string): SqlToken[] | null {
  const tokens: SqlToken[] = [];
  SQL_TOKEN.lastIndex = 0;
  for (let match = SQL_TOKEN.exec(sql); match; match = SQL_TOKEN.exec(sql)) {
    const [text, closingQuote] = match;
    if (closingQuote === '') return null;
    if (text.startsWith('--') || text.startsWith('/*')) continue;
    tokens.push({ text, start: match.index });
    if (text.length > 1 && text.startsWith('$') && text.endsWith('$')) {
      const close = sql.indexOf(text, SQL_TOKEN.lastIndex);
      SQL_TOKEN.lastIndex = close < 0 ? sql.length : close + text.length;
    }
  }
  return tokens;
}
