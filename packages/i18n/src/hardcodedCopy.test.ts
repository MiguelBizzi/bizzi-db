import { describe, expect, test } from 'bun:test';
import { findHardcodedCopy } from './hardcodedCopy';

const texts = (source: string) => findHardcodedCopy(source).map((finding) => finding.text);

describe('findHardcodedCopy', () => {
  test('flags JSX text and reports its line', () => {
    expect(findHardcodedCopy('const a = 1;\n<p>Hello</p>')).toEqual([{ line: 2, text: 'Hello' }]);
  });

  test('does not flag translated text', () => {
    expect(texts("<p>{t('x')}</p>")).toEqual([]);
  });

  test('flags copy props and object fields written as string literals', () => {
    expect(texts('<input placeholder="Search" />')).toEqual(['Search']);
    expect(texts('<b title="Open" aria-label="Close" />')).toEqual(['Open', 'Close']);
    expect(texts("const o = { label: 'Save', hint: `Run ${x}`, message: \"Done\" };")).toEqual(['Save', 'Run ${x}', 'Done']);
  });

  test('flags alt, description, tooltip, caption and emptyText props', () => {
    expect(texts('<img alt="Logo mark" />')).toEqual(['Logo mark']);
    expect(texts("const o = { description: 'Runs it', tooltip: 'Copy', caption: 'Rows', emptyText: 'Nothing here' };")).toEqual([
      'Runs it',
      'Copy',
      'Rows',
      'Nothing here',
    ]);
  });

  test('flags camelCase props ending in Label, Text, Title, Placeholder or Message', () => {
    expect(texts('<Dialog confirmLabel="Delete" cancelText="Keep" dialogTitle="Sure" searchPlaceholder="Find" errorMessage="Failed" />')).toEqual([
      'Delete',
      'Keep',
      'Sure',
      'Find',
      'Failed',
    ]);
  });

  test('flags literal-only expressions but not templates with interpolation', () => {
    expect(texts('<b title={"Close"} aria-label={\'Open\'} hint={`Close`} />')).toEqual(['Close', 'Open', 'Close']);
    expect(texts('<b title={`Close ${name}`} title={"Close " + name} title={cond ? "A one" : "B two"} />')).toEqual([]);
  });

  test('ignores className, data attributes, keys and other props', () => {
    expect(texts('<div className="text-sm" data-title="Open" key="row" type="button" />')).toEqual([]);
  });

  test('ignores props whose value is an expression', () => {
    expect(texts("<input placeholder={t('search')} title={name} />")).toEqual([]);
    expect(texts('const ok = item.title === "Open" && label !== "Save";')).toEqual([]);
  });

  test('ignores type annotations and literal unions', () => {
    expect(texts('interface P { label: string; title?: string; hint: "a" | "b" }')).toEqual([]);
    expect(texts('const [s, set] = useState<string>("x"); const m = new Map<string, number>();')).toEqual([]);
  });

  test('ignores glyphs, entities, product names and text with no words', () => {
    expect(texts('<kbd>⌘K</kbd>')).toEqual([]);
    expect(texts('<span>&nbsp;&middot;</span>')).toEqual([]);
    expect(texts('<span>PostgreSQL</span>')).toEqual([]);
    expect(texts('<span>1 / 20</span>')).toEqual([]);
  });

  test('ignores imports and comments', () => {
    expect(texts("import { Foo } from './foo';\n// <p>Hello</p>\n/* label: 'Save' */\n{/* <p>Hello</p> */}")).toEqual([]);
  });

  test('honours an i18n-ignore marker on the line', () => {
    expect(texts('<kbd>Esc</kbd> {/* i18n-ignore: key name */}')).toEqual([]);
    expect(texts('<p>Hello</p>\n<kbd>Esc</kbd> {/* i18n-ignore: key name */}')).toEqual(['Hello']);
  });

  test('keeps apostrophes in JSX text from opening a string', () => {
    expect(texts("<p>You're on the latest version.</p>\n<input placeholder=\"Find\" />")).toEqual([
      "You're on the latest version.",
      'Find',
    ]);
  });

  test('reports each run of text between expressions', () => {
    const source = ['<p>', '  When on, they are stored in the{" "}', '  {store}. When off, nothing.', '</p>'].join('\n');
    expect(findHardcodedCopy(source)).toEqual([
      { line: 2, text: 'When on, they are stored in the' },
      { line: 3, text: '. When off, nothing.' },
    ]);
  });

  test('flags text in elements nested inside expressions', () => {
    expect(texts('<div>{ok && <b>Done</b>}</div>')).toEqual(['Done']);
  });

  test('does not read code inside expressions as text', () => {
    const source = [
      '<div>',
      '  {keychainAvailable === false && !keychainEnabled && (',
      '    <p className="x">{t("a")}</p>',
      '  )}',
      '  {items.map((item) => item.name)}',
      '</div>',
    ].join('\n');
    expect(texts(source)).toEqual([]);
  });

  test('does not treat comparisons or arrow bodies as tags', () => {
    expect(texts('const small = a < b && c > d; const f = (x) => x > 1;')).toEqual([]);  });

  test('skips regex literals holding quotes', () => {
    expect(texts("const r = /'/g; const q = <p>Hi</p>;")).toEqual(['Hi']);
  });
});
