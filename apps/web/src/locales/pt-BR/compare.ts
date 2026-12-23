import type { Translation } from '@db/i18n';
import type { compare as en } from '../en/compare';

export const compare = {
  kicker: 'Como ele se compara',
  title: 'O Bizzi DB é para você?',
  good: {
    title: 'Combina com você se',
    oneApp: 'Você usa PostgreSQL, MySQL, SQL Server, MongoDB ou Supabase e quer um só app para todos.',
    review: 'Você quer revisar o SQL por trás de uma edição antes que ela chegue ao banco.',
    small: 'Você prefere um app pequeno, guiado pelo teclado, sem conta e sem plano pago.',
  },
  notYet: {
    title: 'Procure outra opção se',
    engine: 'Você precisa de um banco que não está nessa lista.',
    entra: 'Você entra no SQL Server com contas do Windows ou do Microsoft Entra. No Bizzi DB, só o login SQL é suportado.',
    team: 'Você precisa de espaços de trabalho compartilhados em equipe ou de sincronização na nuvem. Aqui, tudo fica na sua máquina.',
    arm: 'Você usa Linux em ARM. As versões para Linux são só x86_64.',
  },
  caption: 'O Bizzi DB e outros quatro clientes de banco de dados',
  columns: {
    client: 'Cliente',
    price: 'Preço',
    license: 'Licença',
    runtime: 'Feito com',
    engines: 'Suportados aqui',
  },
  price: {
    free: 'Grátis',
    dbeaver: 'Grátis; edição PRO paga',
    tableplus: 'Grátis com limites; licença paga',
    beekeeper: 'Grátis; edições pagas',
  },
  paidLicense: 'Licença paga',
  runtime: {
    bizzi: 'Rust, WebView do sistema',
    tableplus: 'Nativo',
    pgadmin: 'Python e React, desktop ou servidor',
  },
  engines: {
    dbeaver: 'PostgreSQL, MySQL, SQL Server. MongoDB na PRO',
    beekeeper: 'PostgreSQL, MySQL, SQL Server. MongoDB nas edições pagas',
  },
  note:
    'A tabela lista só os bancos que o Bizzi DB suporta; alguns desses clientes suportam muitos outros. O Supabase roda sobre o PostgreSQL, então qualquer cliente de PostgreSQL consegue acessá-lo. Verificado em <time>{date}</time> no site de cada projeto.',
} satisfies Translation<typeof en>;
