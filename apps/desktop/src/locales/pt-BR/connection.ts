import type { Translation } from '@db/i18n';
import type { connection as en } from '../en/connection';

export const connection = {
  errors: {
    nameRequired: 'Informe o nome',
    hostRequired: 'Informe o host',
    databaseNameRequired: 'Informe o nome do banco de dados',
    usernameRequired: 'Informe o usuário',
    passwordRequired: 'Informe a senha',
    sshHostRequired: 'Informe o servidor SSH',
    sshUserRequired: 'Informe o usuário SSH',
    sshPasswordRequired: 'Informe a senha SSH',
    sshKeyPathRequired: 'Informe o caminho da chave privada',
  },
  security: {
    productionPlaintext:
      'Conexões de produção devem usar SSL. Credenciais e dados serão enviados em texto simples.',
    remoteHost: 'Este host não é local. Ative o SSL para criptografar credenciais e dados em trânsito.',
  },
  tabs: {
    security: 'SSH / SSL',
  },
  string: {
    label: 'String de conexão',
    placeholder: 'Cole sua string de conexão aqui…',
    ignoredOptions: 'Opções ignoradas: {options}',
    orManual: 'ou preencha manualmente',
    sessionPooler:
      'A porta 6543 é o pooler de transações do Supabase, que não suporta prepared statements. O Bizzi DB vai usar o pooler de sessão na porta 5432.',
    passwordPlaceholder: 'Troque o marcador pela senha do banco de dados.',
  },
  engine: 'Tipo de banco de dados',
  name: 'Nome da conexão',
  folder: 'Pasta',
  ungrouped: 'Sem pasta',
  host: 'Host / Endpoint',
  hostHint:
    'Copie a string em Connect, no painel do Supabase. Use o pooler de sessão se a sua rede não tiver IPv6.',
  port: 'Porta',
  databaseName: 'Nome do banco de dados',
  databaseOptional: 'opcional, define o schema padrão',
  username: 'Usuário',
  password: 'Senha',
  params: {
    srv: 'Usar lista de seeds DNS (SRV)',
    authSource: 'Banco de autenticação',
    authMechanism: 'Mecanismo de autenticação',
    replicaSet: 'Replica set',
    directConnection: 'Conexão direta',
    readPreference: 'Preferência de leitura',
    hosts: 'Hosts adicionais',
  },
  paramOptions: {
    default: 'Padrão',
    primary: 'Primário',
    primaryPreferred: 'Primário preferencial',
    secondary: 'Secundário',
    secondaryPreferred: 'Secundário preferencial',
    nearest: 'Mais próximo',
  },
  environment: 'Ambiente',
  environments: {
    development: 'Desenvolvimento',
    staging: 'Homologação',
    production: 'Produção',
  },
  poolSize: 'Tamanho do pool',
  poolTotal:
    'Pode abrir até {total} conexões com seu projeto: este pool e mais {extra} para verificar o schema, a visão geral e a busca de usuários.',
  ssl: {
    modes: {
      disabled: 'Desativado',
      require: 'Exigir',
      enabled: 'Ativado',
    },
    help: 'Desativado não criptografa a conexão. Exigir criptografa e aceita qualquer certificado. Ativado criptografa e verifica a cadeia de certificados.',
  },
  ssh: {
    tunnel: 'Túnel SSH',
    off: 'Desativado',
    on: 'Via SSH',
    server: 'Servidor SSH',
    authentication: 'Autenticação',
    authenticationAria: 'Autenticação SSH',
    methods: {
      password: 'Senha',
      privateKey: 'Chave privada',
    },
    password: 'Senha SSH',
    needsStore: 'A autenticação SSH por senha exige o armazenamento seguro do sistema ({store}).',
    enableStore: 'Ativar {store}',
    privateKey: 'Chave privada',
    import: 'Importar',
    passphrase: 'Frase secreta',
    keepPassphrase: 'Deixe em branco para manter a frase secreta atual',
  },
  hostKey: {
    title: 'Confiar neste servidor SSH?',
    intro:
      'O Bizzi DB ainda não conhece {server}. Confira se esta impressão digital é a do seu servidor. Seu login só é enviado se você confiar nele.',
    changedTitle: 'A chave deste servidor SSH mudou',
    changedIntro:
      '{server} apresentou uma chave diferente da que você confia. O servidor pode ter sido reinstalado, ou alguém pode estar interceptando a conexão. Seu login não foi enviado.',
    fingerprint: 'Impressão digital ({algorithm})',
    trustedKey: 'Chave confiável ({algorithm})',
    newKey: 'Chave nova ({algorithm})',
    checked: 'Conferi a chave nova com quem administra o servidor',
    trust: 'Confiar e conectar',
    replace: 'Substituir chave e conectar',
    notAccepted: 'Sem conexão, porque a chave do servidor SSH não foi aceita.',
  },
  actions: {
    test: 'Testar conexão',
    testing: 'Testando…',
    fillRequired: 'Preencha todos os campos obrigatórios',
    testFailed: 'Falha no teste',
    saveFailed: 'Não foi possível salvar a conexão',
  },
} satisfies Translation<typeof en>;
