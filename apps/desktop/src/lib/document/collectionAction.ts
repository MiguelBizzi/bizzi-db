import { tEn, type T } from '../../i18n';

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
export function collectionActionCopy(
  action: CollectionAction,
  kind: 'collection' | 'view',
  t: T = tEn
): CollectionActionCopy {
  const slug = action === 'drop' ? 'drop' : 'empty';
  const ids = { titleId: `${slug}-collection-title`, inputId: `confirm-${slug}-collection` };
  const staged = t('lib.document.action.staged');
  if (action === 'drop') {
    return {
      title: t(`lib.document.action.dropTitle.${kind}`),
      verb: t('lib.document.action.dropping'),
      effect: t(kind === 'view' ? 'lib.document.action.dropViewEffect' : 'lib.document.action.dropCollectionEffect'),
      staged,
      ...ids,
    };
  }
  return {
    title: t(`lib.document.action.emptyTitle.${kind}`),
    verb: t('lib.document.action.emptying'),
    effect: t('lib.document.action.emptyEffect'),
    staged,
    ...ids,
  };
}
