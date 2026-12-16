import type { Translation } from '@db/i18n';
import type { changelog as en } from '../en/changelog';

export const changelog = {
  title: 'Melhor a cada versão',
  intro:
    'O Bizzi DB é atualizado com frequência. Aqui está o que mudou, em palavras simples, da primeira versão até hoje.',
  currentVersion: 'Versão atual',
  since: 'Desde {date}',
  allReleases: 'todas as versões no GitHub',
  latest: 'Mais recente',
  pending: 'Acabou de sair. As notas desta versão estão a caminho.',
  seeRelease: 'Ver a versão',
  nextRelease: 'Próxima versão',
  unreleased: 'Integrada, ainda não lançada',
  showEarlier: 'Mostrar versões anteriores',
  more: 'mais {count}',
  kinds: {
    new: 'novo',
    better: 'melhorado',
    fixed: 'corrigido',
  },
  chips: {
    new: { one: '{count} novo', other: '{count} novos' },
    better: { one: '{count} melhorado', other: '{count} melhorados' },
    fixed: { one: '{count} corrigido', other: '{count} corrigidos' },
  },
} satisfies Translation<typeof en>;
