import type { DocValue } from '@db/shared';
import { convertScalar, type ScalarType } from '../document/docEdit';
import { formatEditable, typeLabel } from '../document/docTree';
import { MessageError } from '../messageError';
import { compactJson, parseJsonTree } from './parseJson';

export type NodeKind = ScalarType | 'number' | 'object' | 'array';

export interface TreeFormat {
  title: 'table.json.titleInspector' | 'table.json.titleValue';
  /** Kinds a node can be given, in menu order. */
  kinds: readonly { kind: NodeKind; label: string }[];
  /** Throws `TreeParseError`. */
  toTree(value: unknown): DocValue;
  /** What Text shows when `toTree` throws. */
  rawText(value: unknown): string;
  /** The value to stage, in the shape of `original`. Throws `MessageError`. */
  fromTree(tree: DocValue, original: unknown): unknown;
  formatText(tree: DocValue): string;
  /** Rejects with `TreeParseError`. */
  parseText(text: string): Promise<DocValue>;
  typeLabel(value: DocValue): string;
  /** `undefined` when the value can only be edited in Text. */
  kindOf(value: DocValue): NodeKind | undefined;
  /** Throws `MessageError`; containers start empty. */
  readValue(text: string, kind: NodeKind): DocValue;
  mayBeRounded(value: unknown, tree: DocValue): boolean;
}

export function rawText(value: unknown): string {
  return typeof value === 'string' ? value : (JSON.stringify(value, null, 2) ?? '');
}

const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const PARTS = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/;

/** A number's digits and exponent without padding zeros, so `1.10` and `1.1` compare equal. */
function decimal(text: string): string | undefined {
  const parts = PARTS.exec(text);
  if (!parts) return undefined;
  const [, sign, whole, fraction = '', exponent = '0'] = parts;
  const digits = (whole + fraction).replace(/^0+/, '');
  const significant = digits.replace(/0+$/, '');
  if (!significant) return '0';
  return `${sign}${significant}e${Number(exponent) - fraction.length + digits.length - significant.length}`;
}

function children(tree: DocValue): DocValue[] {
  if (tree.t === 'object') return tree.entries.map(([, v]) => v);
  return tree.t === 'array' ? tree.items : [];
}

function assertHeldByJavaScript(tree: DocValue): void {
  if (tree.t === 'double' && decimal(tree.v) !== decimal(String(Number(tree.v)))) {
    throw new MessageError('table.json.errors.tooPrecise', { value: tree.v });
  }
  children(tree).forEach(assertHeldByJavaScript);
}

function hasUnsafeInteger(tree: DocValue): boolean {
  if (tree.t !== 'double') return children(tree).some(hasUnsafeInteger);
  const n = Number(tree.v);
  return Number.isInteger(n) && !Number.isSafeInteger(n);
}

// Type names are not translated.
function kindList(names: Partial<Record<NodeKind, string>>): TreeFormat['kinds'] {
  return (Object.entries(names) as [NodeKind, string][]).map(([kind, label]) => ({ kind, label }));
}

export const CONTAINER_KINDS = kindList({ object: 'Object', array: 'Array' });

const KINDS = [...kindList({ string: 'String', number: 'Number', bool: 'Boolean', null: 'Null' }), ...CONTAINER_KINDS];

export const jsonFormat: TreeFormat = {
  title: 'table.json.titleInspector', // i18n-ignore: catalog key
  kinds: KINDS,
  toTree: (value) => parseJsonTree(typeof value === 'string' ? value : JSON.stringify(value ?? null)),
  rawText,
  fromTree(tree, original) {
    if (typeof original === 'string') {
      return original.trim().includes('\n') ? formatEditable(tree) : compactJson(tree);
    }
    assertHeldByJavaScript(tree);
    return JSON.parse(compactJson(tree));
  },
  formatText: formatEditable,
  parseText: async (text) => parseJsonTree(text),
  typeLabel: (value) => (value.t === 'double' ? 'Number' : typeLabel(value)),
  kindOf(value) {
    switch (value.t) {
      case 'double':
        return 'number';
      case 'string':
      case 'bool':
      case 'null':
      case 'object':
      case 'array':
        return value.t;
      default:
        return undefined;
    }
  },
  readValue(text, kind) {
    if (kind === 'object') return { t: 'object', entries: [] };
    if (kind === 'array') return { t: 'array', items: [] };
    if (kind !== 'number') return convertScalar(text, kind);
    const number = text.trim();
    if (!NUMBER.test(number)) throw new MessageError('table.json.errors.number');
    return { t: 'double', v: number };
  },
  mayBeRounded: (value, tree) => typeof value !== 'string' && hasUnsafeInteger(tree),
};
