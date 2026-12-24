import type { Token } from '../../../lib/appearance/theme';

export type SqlPart = [text: string, token?: Extract<Token, `syntax-${string}`>];

/** SQL colored like the editor does it, without the cost of an editor. */
export function SqlText({ parts }: { parts: readonly SqlPart[] }) {
  return parts.map(([text, token], index) => (
    <span
      key={index}
      className={token === 'syntax-keyword' ? 'font-medium' : token === 'syntax-comment' ? 'italic' : undefined}
      style={token && { color: `var(--${token})` }}
    >
      {text}
    </span>
  ));
}
