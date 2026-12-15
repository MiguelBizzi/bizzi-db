export type CollectionAction = 'truncate' | 'drop';

export interface CollectionActionCopy {
  title: string;
  /** Precedes the collection id in the warning. */
  verb: string;
  /** Follows the collection id in the warning. */
  effect: string;
  staged: string;
  titleId: string;
  inputId: string;
}

/** Wording for the confirm that stages Empty or Drop Collection; the action runs from Pending Changes. */
export function collectionActionCopy(action: CollectionAction, kind: 'collection' | 'view'): CollectionActionCopy {
  const slug = action === 'drop' ? 'drop' : 'empty';
  const ids = { titleId: `${slug}-collection-title`, inputId: `confirm-${slug}-collection` };
  const staged = 'Nothing changes until you apply it from Pending Changes. Once applied, it cannot be undone.';
  if (action === 'drop') {
    return {
      title: `Drop ${kind}`,
      verb: 'Dropping',
      effect:
        kind === 'view'
          ? 'removes the view; the collection it reads is not affected.'
          : 'deletes the collection, its documents and its indexes.',
      staged,
      ...ids,
    };
  }
  return {
    title: `Empty ${kind}`,
    verb: 'Emptying',
    effect: 'deletes every document. Its indexes and validation rules are kept.',
    staged,
    ...ids,
  };
}
