import type { Translation } from '@db/i18n';
import type { errors as en } from '../en/errors';

export const errors = {
  invoke: {
    fallback: 'Erro de execução',
  },
  query: {
    noMessage: 'A consulta falhou sem nenhuma mensagem do servidor.',
    categories: {
      syntax: 'Erro de sintaxe',
      reference: 'Erro de referência',
      constraint: 'Violação de restrição',
      permission: 'Permissão negada',
      connection: 'Erro de conexão',
      timeout: 'Tempo esgotado',
      generic: 'Erro',
    },
    facts: {
      detail: 'Detalhe',
      constraint: 'Restrição',
      hint: 'Dica',
    },
    lineColumn: 'Linha {line}, coluna {column}',
    line: 'Linha {line}',
  },
  rust: {
    folderNameRequired: 'Informe o nome da pasta',
    hostRequired: 'Informe o host',
    sqlServerNamedInstance:
      'Instâncias nomeadas do SQL Server não são suportadas. Use um host e uma porta.',
    portRange: 'A porta deve estar entre {min} e {max}',
    dialectNotSupported: '{dialect} não é suportado',
    databaseRequired: 'Informe o banco de dados',
    usernameRequired: 'Informe o usuário',
    sshHostRequired: 'Informe o host SSH',
    sshPortRange: 'A porta SSH deve estar entre {min} e {max}',
    sshUsernameRequired: 'Informe o usuário SSH',
    sshPasswordNeedsCredentialManager:
      'A autenticação SSH por senha exige o Gerenciador de Credenciais do Windows',
    sshPasswordNeedsKeychain: 'A autenticação SSH por senha exige as chaves do sistema',
    sshPasswordRequired: 'Informe a senha SSH',
    sshPrivateKeyRequired: 'Informe a chave privada SSH',
    noStoredPassword: 'Não há senha salva para esta conexão',
    passwordRequired: 'Informe a senha',
    connectionNotFound: 'Conexão não encontrada',
    notConnected: 'Não conectado',
    notSqlConnection: 'Esta conexão é de um banco de documentos; os comandos SQL não estão disponíveis',
    notDocumentConnection: 'Esta conexão é de um banco SQL; os comandos de documentos não estão disponíveis',
    dialectNotSql: '{dialect} é um banco de documentos; SQL não está disponível nesta conexão',
    dialectNotDocument: '{dialect} é um banco SQL; os comandos de documentos não estão disponíveis',
    unknownOption: 'Opção de conexão desconhecida: {key}',
    invalidOption: 'A opção de conexão {key} não é válida',
    sshSingleHost:
      'Um túnel SSH se conecta a um único host. Desative o SRV e remova os hosts extras, ou desative o SSH.',
    keyringUnavailableLinux:
      'O chaveiro do sistema não está disponível. Desbloqueie ou inicie o chaveiro (GNOME Keyring ou KWallet) e tente novamente.',
    keychainUnavailable: 'As chaves do sistema não estão disponíveis.',
    sshTaskFailed: 'A tarefa do túnel SSH falhou: {e}',
    sshConnectFailed: 'Falha ao conectar por SSH: {e}',
    sshSessionFailed: 'Falha na sessão SSH: {e}',
    sshHandshakeFailed: 'Falha no handshake SSH: {e}',
    sshBindFailed: 'Falha ao abrir a porta do túnel SSH: {e}',
    sshAddressFailed: 'Falha ao obter o endereço do túnel SSH: {e}',
    sshPasswordAuthFailed: 'Falha na autenticação SSH por senha: {e}',
    sshKeyAuthFailed: 'Falha na autenticação SSH por chave: {e}',
    sshAuthFailed: 'Falha na autenticação SSH',
    srvHostNoPort: 'SRV exige um nome de host sem porta, como cluster0.example.net',
    unknownReadPreference: 'Preferência de leitura desconhecida: {other}',
    ttlSeconds: 'O TTL deve ser de zero ou mais segundos.',
    validationLevel: 'O nível de validação deve ser off, moderate ou strict.',
    validationAction: 'A ação de validação deve ser warn ou error.',
    noIdReplace: 'O documento carregado não tem _id, então não pode ser substituído.',
    idChanged: 'O _id não pode ser alterado. Insira uma cópia e exclua o original.',
    idIndexDrop: 'O índice _id não pode ser excluído.',
    documentChanged:
      'O documento foi alterado no servidor depois de carregado. Recarregue-o e aplique a edição novamente.',
    unrepresentable:
      'Este documento não pode ser salvo a partir da forma em texto: ele contém um valor que o Extended JSON não consegue expressar com exatidão (por exemplo, um subdocumento cuja única chave é "$oid"). Edite-o com uma consulta.',
    noDatabaseSelected: 'Nenhum banco de dados selecionado. Execute use <database> primeiro.',
    filterNeedsField: 'Um filtro precisa de um nome de campo.',
    connected: 'Conectado ({version})',
    connectTimeout: 'O servidor não respondeu em 15 segundos.',
    serverUnreachable: 'Não foi possível acessar o servidor: {cause}',
    tlsFailed: 'Falha na conexão TLS: {cause}',
    rootCertificate: 'Não foi possível ler um certificado raiz confiável: {e}',
    userSearchTooSlow:
      'Nenhum usuário tem exatamente este e-mail ou telefone, e procurá-lo dentro de outros demorou demais, então a busca foi interrompida. Digite o e-mail, telefone ou ID completo.',
    noProjectOverview: 'Este banco de dados não tem uma visão geral do projeto',
    importFileClosed: 'O arquivo de importação não está mais aberto',
    ipv6Hint:
      'Este host pode ser acessível somente por IPv6. Se a sua rede não tiver IPv6, use a string do pooler de sessão em Connect, no painel do Supabase.',
  },
} satisfies Translation<typeof en>;
