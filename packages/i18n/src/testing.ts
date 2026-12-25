import { FORBIDDEN_TERMS, GLOSSARY, NEVER_TRANSLATE } from './glossary';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from './locales';
import { parseRich } from './react';
import { PLACEHOLDER_PATTERN, type Messages, type PluralForms, type Translation } from './translator';

type TranslatedLocale = Exclude<Locale, 'en'>;

const TRANSLATED_LOCALES = SUPPORTED_LOCALES.filter((locale): locale is TranslatedLocale => locale !== DEFAULT_LOCALE);

export type CatalogIssueKind =
  | 'missing'
  | 'extra'
  | 'placeholders'
  | 'plural'
  | 'untranslated'
  | 'forbidden'
  | 'glossary';

export type CatalogIssue = { locale: Locale; key: string; kind: CatalogIssueKind; detail: string };

export interface CatalogCheckOptions {
  allowIdentical?: readonly string[];
}

type Leaf = string | PluralForms;

const NOT_A_LETTER_OR_DIGIT = '(?<![\\p{L}\\p{N}])';

function isPluralForms(value: unknown): value is PluralForms {
  return typeof value === 'object' && value !== null && typeof (value as PluralForms).other === 'string';
}

function flatten(node: unknown, prefix = '', into = new Map<string, Leaf>()): Map<string, Leaf> {
  if (typeof node !== 'object' || node === null) return into;
  for (const [name, value] of Object.entries(node)) {
    const key = prefix === '' ? name : `${prefix}.${name}`;
    if (typeof value === 'string' || isPluralForms(value)) into.set(key, value);
    else flatten(value, key, into);
  }
  return into;
}

function forms(leaf: Leaf): string[] {
  return typeof leaf === 'string' ? [leaf] : Object.values(leaf).filter((form): form is string => typeof form === 'string');
}

function fingerprint(leaf: Leaf): string {
  const placeholders = new Set<string>();
  const tags = new Set<string>();
  for (const form of forms(leaf)) {
    for (const match of form.matchAll(PLACEHOLDER_PATTERN)) placeholders.add(`{${match[1]}}`);
    for (const segment of parseRich(form)) if (segment.tag !== undefined) tags.add(`<${segment.tag}>`);
  }
  return [...placeholders].sort().concat([...tags].sort()).join(' ');
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function onlyNeverTranslate(text: string): boolean {
  let rest = text.replace(PLACEHOLDER_PATTERN, ' ').replace(/<\/?\w+>/g, ' ');
  const tokens = [...NEVER_TRANSLATE].sort((a, b) => b.length - a.length);
  for (const token of tokens) {
    rest = rest.replace(new RegExp(`${NOT_A_LETTER_OR_DIGIT}${escapeRegExp(token)}(?![\\p{L}\\p{N}])`, 'gu'), ' ');
  }
  return !/\p{L}/u.test(rest);
}

const SNAKE_CASE_IDENTIFIER = /\b[a-z0-9]+(?:_[a-z0-9]+)+\b/gi;

// Capitals only: "delete" in prose is the anglicism the pt-BR list forbids.
const SQL_DELETE = /\bDELETE\b/g;

// Matches at the start of a word only, so a stem like "pulsad" catches its inflections.
// Code such as `deleted_at` or the DELETE keyword is never translated, so it is not searched.
function containsForbidden(text: string, term: string): boolean {
  const prose = fold(text.replace(SNAKE_CASE_IDENTIFIER, ' ').replace(SQL_DELETE, ' '));
  return new RegExp(`${NOT_A_LETTER_OR_DIGIT}${escapeRegExp(fold(term))}`, 'u').test(prose);
}

function containsWord(text: string, term: string): boolean {
  const ending = '(?:e?s)?';
  return new RegExp(`${NOT_A_LETTER_OR_DIGIT}${escapeRegExp(fold(term))}${ending}(?![\\p{L}\\p{N}])`, 'u').test(fold(text));
}

export function catalogIssues<M extends Messages>(
  catalogs: Record<Locale, Translation<M>>,
  opts: CatalogCheckOptions = {}
): CatalogIssue[] {
  const issues: CatalogIssue[] = [];
  const allowIdentical = new Set(opts.allowIdentical);
  const english = flatten(catalogs[DEFAULT_LOCALE]);

  for (const locale of TRANSLATED_LOCALES) {
    const report = (key: string, kind: CatalogIssueKind, detail: string) => issues.push({ locale, key, kind, detail });
    const translated = flatten(catalogs[locale]);

    for (const [key, enLeaf] of english) {
      const leaf = translated.get(key);
      if (leaf === undefined || forms(leaf).some((form) => form === '')) {
        report(key, 'missing', leaf === undefined ? 'not in this catalog' : 'empty string');
        continue;
      }

      if (typeof enLeaf !== 'string' && (typeof leaf === 'string' || !leaf.one || !leaf.other)) {
        report(key, 'plural', 'plural forms need at least one and other');
      } else if (typeof enLeaf === 'string' && typeof leaf !== 'string') {
        report(key, 'plural', 'English is a plain string here');
      }

      if (fingerprint(enLeaf) !== fingerprint(leaf)) {
        report(key, 'placeholders', `English has [${fingerprint(enLeaf)}], this has [${fingerprint(leaf)}]`);
      }

      const enText = typeof enLeaf === 'string' ? enLeaf : enLeaf.other;
      const text = typeof leaf === 'string' ? leaf : leaf.other;
      if (text === enText && !allowIdentical.has(key) && !onlyNeverTranslate(enText)) {
        report(key, 'untranslated', 'identical to English');
      }

      for (const term of FORBIDDEN_TERMS[locale]) {
        if (forms(leaf).some((form) => containsForbidden(form, term))) {
          report(key, 'forbidden', `uses "${term}"`);
        }
      }
    }

    for (const key of translated.keys()) {
      if (!english.has(key)) report(key, 'extra', 'not in the English catalog');
    }
  }
  return issues;
}

export function glossaryIssues(catalogSets: readonly Record<Locale, Messages>[]): CatalogIssue[] {
  const issues: CatalogIssue[] = [];
  const enforced = GLOSSARY.filter((entry) => entry.enforce);

  for (const catalogs of catalogSets) {
    const english = flatten(catalogs[DEFAULT_LOCALE]);
    for (const locale of TRANSLATED_LOCALES) {
      const translated = flatten(catalogs[locale]);
      for (const [key, enLeaf] of english) {
        const leaf = translated.get(key);
        if (leaf === undefined) continue;
        const enText = forms(enLeaf).join('\n');
        const text = forms(leaf).join('\n');
        for (const entry of enforced) {
          if (!containsWord(enText, entry.en)) continue;
          const accepted = [entry[locale], ...(entry.alsoAccepted?.[locale] ?? [])];
          if (!accepted.some((term) => containsWord(text, term))) {
            issues.push({ locale, key, kind: 'glossary', detail: `"${entry.en}" should read "${entry[locale]}"` });
          }
        }
      }
    }
  }
  return issues;
}
export { findHardcodedCopy, type HardcodedCopy } from './hardcodedCopy';
