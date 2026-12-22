import { describe, expect, test } from 'bun:test';
import { dropPolicy, policyTemplate, setPublished, setRowSecurity } from './accessDdl';

const t = { schema: 'public', name: 'to"dos' };

describe('setRowSecurity', () => {
  test('enables and disables with quoted identifiers', () => {
    expect(setRowSecurity(t, true)).toBe('ALTER TABLE "public"."to""dos" ENABLE ROW LEVEL SECURITY;');
    expect(setRowSecurity(t, false)).toBe('ALTER TABLE "public"."to""dos" DISABLE ROW LEVEL SECURITY;');
  });
});

describe('policies', () => {
  test('drops a policy by its quoted name', () => {
    expect(dropPolicy(t, 'own rows')).toBe('DROP POLICY "own rows" ON "public"."to""dos";');
    expect(dropPolicy(t, 'say "hi"')).toBe('DROP POLICY "say ""hi""" ON "public"."to""dos";');
  });

  test('offers a policy to edit before running', () => {
    expect(policyTemplate(t)).toBe(
      'CREATE POLICY "policy_name" ON "public"."to""dos" FOR SELECT TO authenticated USING (true);',
    );
  });
});

describe('setPublished', () => {
  test('adds and removes a table from a publication', () => {
    expect(setPublished('supabase_realtime', t, true)).toBe(
      'ALTER PUBLICATION "supabase_realtime" ADD TABLE "public"."to""dos";',
    );
    expect(setPublished('supabase_realtime', t, false)).toBe(
      'ALTER PUBLICATION "supabase_realtime" DROP TABLE "public"."to""dos";',
    );
  });
});
