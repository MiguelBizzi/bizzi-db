import type { Translation } from '@db/i18n';
import type { settings as en } from '../en/settings';

export const settings = {
  back: 'Voltar',
  groups: {
    personalize: 'Personalização',
    application: 'Aplicativo',
  },
  sections: {
    themes: {
      title: 'Temas',
      description: 'Cores, modo claro e escuro, fontes e tamanho do texto.',
    },
    language: {
      title: 'Idioma',
      description: 'O idioma dos menus, botões e mensagens.',
    },
    accessibility: {
      title: 'Acessibilidade',
      description: 'Quanto a interface se movimenta.',
    },
    security: {
      title: 'Segurança',
      description: 'Onde as senhas e os segredos de SSH ficam salvos neste computador.',
    },
    updates: {
      title: 'Atualizações',
      description: 'A versão instalada e as novas versões.',
    },
  },
  state: {
    on: 'Ativado',
    off: 'Desativado',
  },
  keychain: {
    storedIn:
      'Quando ativado, as senhas e os segredos de SSH são salvos no armazenamento seguro do sistema ({store}). Quando desativado, ficam salvos localmente em um arquivo que só o seu usuário pode ler.',
    notFound:
      'O armazenamento seguro do sistema ({store}) não foi encontrado. As senhas ficam salvas em um arquivo local que só o seu usuário pode ler.',
    lessSecure:
      'O armazenamento local de segredos é menos seguro. Ative o armazenamento seguro do sistema ({store}) para proteger as credenciais com o sistema operacional.',
    stores: {
      windows: {
        short: 'Gerenciador de Credenciais do Windows',
        long: 'Gerenciador de Credenciais do Windows',
      },
      linux: {
        short: 'chaveiro do sistema',
        long: 'chaveiro Secret Service, como GNOME Keyring ou KWallet',
      },
      macos: { short: 'chaves do sistema', long: 'chaves do sistema operacional' },
    },
  },
  motion: {
    label: 'Movimento',
    system: 'Seguir o sistema',
    reduced: 'Reduzido',
    description:
      'As animações vêm ativadas por padrão. Escolha Seguir o sistema para acompanhar a configuração de redução de movimento do seu sistema operacional, ou Reduzido para desativar a maior parte das animações.',
  },
  updates: {
    version: 'Versão {version}',
    check: 'Verificar atualizações',
    retry: 'Tentar novamente',
    restart: 'Reiniciar para atualizar',
    idle: 'O Bizzi DB verifica atualizações automaticamente e as baixa em segundo plano.',
    checking: 'Verificando atualizações…',
    upToDate: 'Você está na versão mais recente.',
    available: 'A versão {version} está disponível.',
    ready: 'A versão {version} foi baixada. Reinicie para concluir a atualização.',
    downloading: 'Baixando atualização…',
    downloadingPercent: 'Baixando atualização… {percent}%',
    installing: 'Instalando a atualização. O app será reiniciado.',
    failure: '{reason}: {message}',
    checkFailed: 'Não foi possível verificar atualizações',
    downloadFailed: 'Não foi possível baixar a atualização',
    installFailed: 'Não foi possível instalar a atualização',
  },
} satisfies Translation<typeof en>;
