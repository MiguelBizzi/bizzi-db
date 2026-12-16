import { NEVER_TRANSLATE } from './glossary';

export type HardcodedCopy = { line: number; text: string };

type Frame = 'expr' | 'text' | 'tagOpen' | 'tagClose';

// A heuristic scanner, not a parser. It follows JSX nesting (so apostrophes in text do not open a
// string) and flags JSX text plus string literals written straight into the props below, either
// directly (`title="Close"`) or as the whole expression (`title={"Close"}`). Known limits: copy
// built by a ternary, a concatenation, an interpolated template or a function is not seen, a prop
// whose name is not listed is not seen, a regex literal after an unusual token can confuse it, and
// `<T,>` generic arrows in .tsx read as tags. Use `i18n-ignore: <reason>`.
const COPY_PROP_NAMES =
  'aria-label|placeholder|title|label|hint|message|alt|description|tooltip|caption|emptyText|[a-z]\\w*(?:Label|Text|Title|Placeholder|Message)';
const COPY_PROPS = new RegExp(`(?<![\\w.-])(?:${COPY_PROP_NAMES})\\s*[=:]\\s*(\\{\\s*)?$`);
const IGNORE_MARKER = /i18n-ignore:\s*\S/;
const IDENTIFIER_CHAR = /[\w$]/;
const NEVER_TRANSLATE_BY_LENGTH = [...NEVER_TRANSLATE].sort((a, b) => b.length - a.length);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const NEVER_TRANSLATE_PATTERN = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${NEVER_TRANSLATE_BY_LENGTH.map(escapeRegExp).join('|')})(?![\\p{L}\\p{N}])`,
  'gu'
);

function hasCopy(text: string): boolean {
  const rest = text
    .replace(/&#?\w+;/g, ' ')
    .replace(/\$\{[^}]*\}/g, ' ')
    .replace(/\{\w+\}/g, ' ')
    .replace(NEVER_TRANSLATE_PATTERN, ' ');
  return /\p{L}{2,}/u.test(rest);
}

function skipString(source: string, start: number): number {
  const quote = source[start];
  let i = start + 1;
  while (i < source.length && source[i] !== quote && source[i] !== '\n') {
    i += source[i] === '\\' ? 2 : 1;
  }
  return i + 1;
}

function skipTemplate(source: string, start: number): number {
  let i = start + 1;
  while (i < source.length && source[i] !== '`') {
    if (source[i] === '\\') {
      i += 2;
    } else if (source[i] === '$' && source[i + 1] === '{') {
      i = skipTemplateExpression(source, i + 2);
    } else {
      i += 1;
    }
  }
  return i + 1;
}

function skipTemplateExpression(source: string, start: number): number {
  let depth = 1;
  let i = start;
  while (i < source.length && depth > 0) {
    const c = source[i];
    if (c === '{') depth += 1;
    else if (c === '}') depth -= 1;
    if (c === '"' || c === "'") i = skipString(source, i);
    else if (c === '`') i = skipTemplate(source, i);
    else i += 1;
  }
  return i;
}

function skipRegex(source: string, start: number): number {
  let i = start + 1;
  let inClass = false;
  while (i < source.length && source[i] !== '\n') {
    const c = source[i];
    if (c === '\\') i += 1;
    else if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (c === '/' && !inClass) return i + 1;
    i += 1;
  }
  return i;
}

function previousSignificant(source: string, index: number): string {
  let i = index - 1;
  while (i >= 0 && /\s/.test(source[i]!)) i -= 1;
  return i >= 0 ? source[i]! : '';
}

export function findHardcodedCopy(source: string): HardcodedCopy[] {
  const findings: HardcodedCopy[] = [];
  const lines = source.split('\n');
  const lineStarts = [0];
  for (let i = 0; i < source.length; i += 1) if (source[i] === '\n') lineStarts.push(i + 1);

  const lineOf = (position: number): number => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (lineStarts[mid]! <= position) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  };

  const report = (position: number, text: string) => {
    const line = lineOf(position);
    if (IGNORE_MARKER.test(lines[line - 1] ?? '')) return;
    findings.push({ line, text });
  };

  const stack: Frame[] = ['expr'];
  let text = '';
  let textStart = -1;

  const flushText = () => {
    if (text !== '' && hasCopy(text)) report(textStart, text.replace(/\s+/g, ' ').trim());
    text = '';
    textStart = -1;
  };

  const startsTag = (i: number, inText: boolean): boolean => {
    const next = source[i + 1] ?? '';
    if (inText) return /[A-Za-z>/]/.test(next);
    const previous = source[i - 1] ?? '';
    return /[A-Za-z>]/.test(next) && !IDENTIFIER_CHAR.test(previous) && previous !== ')' && previous !== ']';
  };

  const readString = (start: number): number => {
    const end = source[start] === '`' ? skipTemplate(source, start) : skipString(source, start);
    const before = source.slice(Math.max(0, start - 40), start);
    const prop = COPY_PROPS.exec(before);
    if (prop) {
      const content = source.slice(start + 1, end - 1);
      const after = source.slice(end).match(/^\s*(\|?)(\|?)(\})?/);
      const isLiteralUnion = after?.[1] === '|' && after[2] !== '|';
      const wholeExpression = prop[1] === undefined || (after?.[3] !== undefined && !content.includes('${'));
      if (!isLiteralUnion && wholeExpression && hasCopy(content)) report(start, content);
    }
    return end;
  };

  let i = 0;
  while (i < source.length) {
    const c = source[i]!;
    const frame = stack[stack.length - 1]!;

    if (frame === 'text') {
      if (c === '{') {
        flushText();
        stack.push('expr');
      } else if (c === '<' && startsTag(i, true)) {
        flushText();
        if (source[i + 1] === '/') {
          stack.pop();
          stack.push('tagClose');
          i += 1;
        } else {
          stack.push('tagOpen');
        }
      } else {
        if (textStart < 0 && !/\s/.test(c)) textStart = i;
        text += c;
      }
      i += 1;
      continue;
    }

    if (frame === 'tagOpen' || frame === 'tagClose') {
      if (c === '"' || c === "'") {
        i = readString(i);
        continue;
      }
      if (c === '{') {
        stack.push('expr');
      } else if (c === '>') {
        stack.pop();
        if (frame === 'tagOpen' && source[i - 1] !== '/') stack.push('text');
      }
      i += 1;
      continue;
    }

    if (c === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
    } else if (c === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 2;
    } else if (c === '/' && /^[(,=:[!&|?{};]?$/.test(previousSignificant(source, i))) {
      i = skipRegex(source, i);
    } else if (c === '"' || c === "'" || c === '`') {
      i = readString(i);
    } else {
      if (c === '{') stack.push('expr');
      else if (c === '}' && stack.length > 1) stack.pop();
      else if (c === '<' && startsTag(i, false)) stack.push('tagOpen');
      i += 1;
    }
  }
  flushText();
  return findings;
}
