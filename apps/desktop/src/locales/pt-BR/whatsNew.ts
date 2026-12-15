import type { Translation } from '@db/i18n';
import type { whatsNew as en } from '../en/whatsNew';

export const whatsNew = {
  badge: 'Novidades',
  closeLabel: 'Fechar novidades',
  installed: 'Instalada',
  releases: 'Versões',
  allNotes: 'Todas as notas de versão no GitHub',
  gotIt: 'Entendi',
  kinds: {
    new: 'Novo',
    better: 'Melhorado',
    fixed: 'Corrigido',
  },
  chips: {
    new: { one: '<b>{amount}</b> novo', other: '<b>{amount}</b> novos' },
    better: { one: '<b>{amount}</b> melhorado', other: '<b>{amount}</b> melhorados' },
    fixed: { one: '<b>{amount}</b> corrigido', other: '<b>{amount}</b> corrigidos' },
  },
  subtitle: {
    sinceMany: 'Tudo desde a v{since}, em {releases} versões.',
    upToDate: 'Você está em dia desde a v{since}.',
    all: 'Todas as versões até agora, {releases} no total.',
  },
} satisfies Translation<typeof en>;
