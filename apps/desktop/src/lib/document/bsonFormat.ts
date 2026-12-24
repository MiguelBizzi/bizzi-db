import { documentValueParse } from '@db/core';
import { CellParseError } from '../cellCodec';
import { invokeErrorMessage } from '../invokeError';
import { CONTAINER_KINDS, rawText, type TreeFormat } from '../jsonTree/format';
import { TreeParseError } from '../jsonTree/parseJson';
import { convertScalar, SCALAR_TYPES, scalarTypeOf } from './docEdit';
import { formatShell, typeLabel } from './docTree';
import { cellDocValue, isAbsent, type DocumentCell } from './documentCell';

/** The server's parser words its own error, so it is shown as sent rather than from the catalog. */
class ServerParseError extends TreeParseError {
  constructor(message: string) {
    const line = / at line (\d+), column \d+$/.exec(message)?.[1];
    super('table.json.invalidSyntax', { message }, line ? Number(line) : undefined);
    this.message = message;
  }

  override text(): string {
    return this.message;
  }
}

const unreadable = () => new TreeParseError('table.json.readFailed');

export const bsonFormat: TreeFormat = {
  title: 'table.json.titleValue', // i18n-ignore: catalog key
  kinds: [...SCALAR_TYPES.map(({ type, label }) => ({ kind: type, label })), ...CONTAINER_KINDS],
  toTree(value) {
    try {
      const cell = cellDocValue(value);
      if (isAbsent(cell)) throw unreadable();
      return cell;
    } catch (error) {
      if (error instanceof CellParseError) throw unreadable();
      throw error;
    }
  },
  rawText: (value) => (isAbsent(value as DocumentCell) ? '' : rawText(value)),
  fromTree: (tree) => tree,
  formatText: (tree) => formatShell(tree),
  async parseText(text) {
    try {
      return await documentValueParse(text);
    } catch (error) {
      throw new ServerParseError(invokeErrorMessage(error));
    }
  },
  typeLabel,
  kindOf: (value) => (value.t === 'object' || value.t === 'array' ? value.t : scalarTypeOf(value)),
  readValue(text, kind) {
    if (kind === 'object') return { t: 'object', entries: [] };
    if (kind === 'array') return { t: 'array', items: [] };
    return convertScalar(text, kind === 'number' ? 'double' : kind);
  },
  mayBeRounded: () => false,
};
