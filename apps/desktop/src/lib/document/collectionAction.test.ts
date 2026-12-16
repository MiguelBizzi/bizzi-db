import { describe, expect, it } from 'bun:test';
import { collectionActionCopy } from './collectionAction';
import { translatorFor } from '../../i18n';

describe('collectionActionCopy', () => {
  it('describes a drop as staged, not as already irreversible', () => {
    const copy = collectionActionCopy('drop', 'collection');
    expect(copy.title).toBe('Drop collection');
    expect(copy.verb).toBe('Dropping');
    expect(copy.effect).toBe('deletes the collection, its documents and its indexes.');
    expect(copy.staged).toBe(
      'Nothing changes until you apply it from Pending Changes. Once applied, it cannot be undone.',
    );
    expect(`${copy.verb} ${copy.effect} ${copy.staged}`).not.toMatch(/^This cannot be undone/);
  });

  it('says dropping a view leaves the collection it reads alone', () => {
    const copy = collectionActionCopy('drop', 'view');
    expect(copy.title).toBe('Drop view');
    expect(copy.effect).toBe('removes the view; the collection it reads is not affected.');
  });

  it('describes an empty as staged and keeping indexes and validation', () => {
    const copy = collectionActionCopy('truncate', 'collection');
    expect(copy.title).toBe('Empty collection');
    expect(copy.verb).toBe('Emptying');
    expect(copy.effect).toBe('deletes every document. Its indexes and validation rules are kept.');
    expect(copy.staged).toContain('Pending Changes');
  });

  it('gives each action its own element ids', () => {
    const drop = collectionActionCopy('drop', 'collection');
    const empty = collectionActionCopy('truncate', 'collection');
    expect(drop.titleId).toBe('drop-collection-title');
    expect(drop.inputId).toBe('confirm-drop-collection');
    expect(empty.titleId).toBe('empty-collection-title');
    expect(empty.inputId).toBe('confirm-empty-collection');
  });
});

describe('collectionActionCopy localized', () => {
  it('reads in Spanish', () => {
    const copy = collectionActionCopy('drop', 'collection', translatorFor('es').t);
    expect(copy.title).toBe('Eliminar colección');
    expect(copy.staged).toContain('Cambios pendientes');
  });
});
