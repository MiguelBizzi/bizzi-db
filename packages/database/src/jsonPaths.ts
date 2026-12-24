export type JsonPath = readonly (string | number)[];

/** `column` is '' when the path starts at a whole document. */
export interface PathTarget {
  column: string;
  /** `column` is a dotted path into nested fields rather than one name. */
  nestedColumn?: boolean;
  path: JsonPath;
  container: boolean;
  /** The column's type is JSON. */
  jsonColumn: boolean;
}

export interface PathExpression {
  label: string;
  text: string;
}

export type PathExpressions = (target: PathTarget) => PathExpression[];

type Quote = (value: string) => string;

const SIMPLE_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function jsonPath(path: JsonPath): string {
  const steps = path.map((key) => {
    if (typeof key === 'number') return `[${key}]`;
    return SIMPLE_KEY.test(key) ? `.${key}` : `.${JSON.stringify(key)}`;
  });
  return `$${steps.join('')}`;
}

/** The root is the column itself, so it has no path expression. */
function belowRoot(build: PathExpressions): PathExpressions {
  return (target) => (target.path.length === 0 ? [] : build(target));
}

/** An unquoted `NULL` in an array literal is the SQL null, not the text. */
function arrayElement(key: string | number): string {
  if (typeof key === 'number' || (SIMPLE_KEY.test(key) && key.toLowerCase() !== 'null')) {
    return String(key);
  }
  return `"${key.replace(/["\\]/g, '\\$&')}"`;
}

export function postgresPaths(quoteIdent: Quote, quoteLiteral: Quote): PathExpressions {
  return belowRoot(({ column, path, container, jsonColumn }) => {
    const base = jsonColumn ? quoteIdent(column) : `(${quoteIdent(column)}::jsonb)`;
    const operands = path.map((key) => (typeof key === 'number' ? String(key) : quoteLiteral(key)));
    const last = operands.pop();
    const arrow = container ? '->' : '->>';
    const hash = container ? '#>' : '#>>';
    const parents = operands.map((operand) => `->${operand}`).join('');
    return [
      { label: arrow, text: `${base}${parents}${arrow}${last}` },
      { label: hash, text: `${base}${hash}${quoteLiteral(`{${path.map(arrayElement).join(',')}}`)}` },
    ];
  });
}

export function mysqlPaths(quoteIdent: Quote, quoteLiteral: Quote): PathExpressions {
  return belowRoot(({ column, path, container }) => {
    const operator = container ? '->' : '->>';
    return [{ label: operator, text: `${quoteIdent(column)}${operator}${quoteLiteral(jsonPath(path))}` }];
  });
}

export function sqlServerPaths(quoteIdent: Quote, quoteLiteral: Quote): PathExpressions {
  return belowRoot(({ column, path, container }) => {
    const read = container ? 'JSON_QUERY' : 'JSON_VALUE';
    return [{ label: read, text: `${read}(${quoteIdent(column)}, ${quoteLiteral(jsonPath(path))})` }];
  });
}

/** Dot notation has no escape for a dot, a leading `$` or an empty name. */
export const mongoshPaths: PathExpressions = belowRoot(({ column, nestedColumn, path }) => {
  const steps = nestedColumn ? column.split('.') : [column];
  const keys = column === '' ? path : [...steps, ...path];
  const unreachable = keys.some(
    (key) => typeof key === 'string' && (key === '' || key.includes('.') || key.startsWith('$')),
  );
  return unreachable ? [] : [{ label: 'mongosh', text: JSON.stringify(keys.join('.')) }];
});
