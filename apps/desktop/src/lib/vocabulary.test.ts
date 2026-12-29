import { describe, expect, test } from 'bun:test';
import { translatorFor } from '../i18n';
import { workspaceCopy } from './vocabulary';

describe('workspaceCopy', () => {
  test('translates the wording', () => {
    expect(workspaceCopy('relational', translatorFor('es').t).insert).toBe('Agregar fila');
    expect(workspaceCopy('document', translatorFor('pt-BR').t).insert).toBe('Adicionar documento');
  });
});
