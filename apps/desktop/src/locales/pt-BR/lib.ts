import type { Translation } from '@db/i18n';
import type { lib as en } from '../en/lib';

export const lib = {
  dialogs: {
    sshKeyTitle: 'Selecionar chave privada SSH',
  },
  workspace: {
    relational: {
      open: 'Abra uma tabela na barra lateral',
      query: 'Escreva SQL em uma nova aba de consulta',
      insert: 'Adicionar linha',
      insertTitle: 'Inserir linha',
      title: 'Adicionar linha',
      closeLabel: 'Fechar inserção de linha',
      insertFailed: 'Não foi possível inserir a linha',
      insertHint: 'Adicionar uma linha',
      subtitle: 'Escolha uma tabela no explorador ou comece uma consulta SQL para inspecionar este banco de dados.',
      searchPlaceholder: 'Buscar dados nas linhas…',
      refresh: 'Atualizar tabela',
    },
    document: {
      open: 'Abra uma coleção na barra lateral',
      query: 'Escreva uma consulta em uma nova aba de consulta',
      insert: 'Adicionar documento',
      insertTitle: 'Inserir documento',
      title: 'Adicionar documento',
      closeLabel: 'Fechar inserção de documento',
      insertFailed: 'Não foi possível inserir o documento',
      insertHint: 'Adicionar um documento',
      subtitle: 'Escolha uma coleção no explorador ou comece uma consulta para inspecionar este banco de dados.',
      searchPlaceholder: 'Buscar dados nos documentos…',
      refresh: 'Atualizar coleção',
    },
  },
  export: {
    pngImage: 'Imagem PNG',
  },
  windowChrome: {
    minimize: 'Minimizar',
    maximize: 'Maximizar',
    restore: 'Restaurar',
    restoreDown: 'Restaurar',
  },
  stats: {
    rows: { zero: 'Nenhuma linha', one: '{amount} linha', other: '{amount} linhas' },
    footer: {
      noRows: 'Nenhuma linha',
      selected: { one: '{selected} selecionada', other: '{selected} selecionadas' },
      range: 'Mostrando {start}–{end} de {total}',
      rangeOnly: 'Mostrando {start}–{end}, total desconhecido',
      emptyPage: 'Nenhuma linha nesta página',
    },
  },
  query: {
    untitled: 'Consulta sem título',
    untitledNumbered: 'Consulta sem título {number}',
  },
  editorSearch: {
    noResults: 'Nenhum resultado',
    position: '{current} de {total}{more}',
    results: { one: '{total}{more} resultado', other: '{total}{more} resultados' },
  },
  updates: {
    checkFailed: 'Não foi possível verificar atualizações',
    downloadFailed: 'Não foi possível baixar a atualização',
    installFailed: 'Não foi possível instalar a atualização',
    upToDateToast: 'Você está na versão mais recente ({version})',
    checkFailedToast: 'Não foi possível verificar atualizações: {message}',
    selfUpdateUnsupported:
      'Esta cópia do Bizzi DB não foi instalada pelo AppImage nem pelo pacote .deb, então não consegue se atualizar sozinha. Baixe a versão mais recente na página de versões do GitHub.',
  },
  connection: {
    portRange: 'Informe uma porta de 1 a 65535',
    poolSizeRange: 'Informe um tamanho de pool de 1 a 32',
    transactionPooler:
      'Use a porta 5432. O modo de transação do pooler compartilhado (6543) não suporta prepared statements.',
    poolerUser: 'O pooler compartilhado precisa da referência do projeto no nome de usuário, como postgres.abcdefghijkl.',
    sshNeedsKeychain:
      'Ative o armazenamento seguro do sistema ({store}) para usar a autenticação SSH por senha',
    modal: {
      editTitle: 'Editar conexão',
      editSubmit: 'Salvar alterações',
      editSubmitting: 'Salvando…',
      passwordHint: 'Deixe em branco para manter a senha atual',
      newTitle: 'Nova conexão',
      newSubmit: 'Conectar',
      newSubmitting: 'Conectando…',
    },
    folderDelete: {
      keep: 'Manter conexões',
      remove: 'Excluir conexões',
      confirm: {
        one: 'Excluir {amount} conexão desta pasta?',
        other: 'Excluir {amount} conexões desta pasta?',
      },
    },
    string: {
      parseFailed: 'Não foi possível interpretar a string de conexão. Verifique o formato.',
      unsupportedEngine:
        '{name} ainda não é suportado. Escolha um banco de dados suportado ou preencha o formulário manualmente.',
      singleHostSrv: 'URIs {scheme} aceitam um único host, sem porta.',
      unsupportedOption: 'Opção não suportada: {key}. Remova-a ou defina-a depois de conectar.',
    },
  },
  sqlDiagnostics: {
    unclosedDollarQuote: 'String com delimitador $ não fechada',
    unclosedString: 'Aspas de string não fechadas',
    unclosedIdentifier: 'Aspas de identificador não fechadas',
    unbalancedParentheses: 'Parênteses desbalanceados',
    withoutWhere: '{keyword} sem WHERE',
  },
  filter: {
    orNotSupported: 'OR não é suportado; combine as condições com AND',
    notSupported: 'NOT não é suportado',
    betweenNotSupported: 'BETWEEN não é suportado',
    parenthesesNotSupported: 'Parênteses não são suportados',
    unexpectedToken: "Token inesperado '{token}'",
    invalidColumn: "Expressão inválida: '{column}' não é uma coluna válida",
  },
  columnDraft: {
    nameRequired: 'Informe o nome da coluna',
    nameTaken: 'Já existe uma coluna com este nome',
    selectType: 'Selecione um tipo de dado',
    enterType: 'Informe um tipo',
    lengthPositive: 'O tamanho deve ser maior que 0',
    lengthRange: 'O tamanho deve estar entre {min} e {max}',
    precisionPositive: 'A precisão deve ser maior que 0',
    scaleRange: 'A escala deve estar entre 0 e a precisão',
    selectReferencedColumn: 'Selecione uma coluna referenciada válida',
    compositeForeignKey: 'Esta chave estrangeira abrange várias colunas. Altere-a em uma consulta SQL.',
    tableNameRequired: 'Informe o nome da tabela',
    chooseDatabase: 'Escolha um banco de dados',
    tableNameTaken: 'Já existe uma tabela com este nome',
    addColumn: 'Adicione pelo menos uma coluna',
    defaultAction: 'Padrão',
    warnings: {
      lossy: 'Mudar de {from} para {to} pode causar perda de dados ou falhar se os valores não puderem ser convertidos.',
      incompatible: 'Mudar de {from} para {to} provavelmente é incompatível e pode falhar ou causar perda de dados.',
      notNull: 'Definir NOT NULL vai falhar se alguma linha existente tiver NULL.',
      identity:
        'IDENTITY não pode ser adicionado nem removido com ALTER COLUMN. Adicione uma nova coluna e copie os valores.',
      removeDefault: 'Remover o valor padrão não altera as linhas existentes.',
    },
  },
  insertRow: {
    required: 'Este campo é obrigatório',
    invalidValue: 'Selecione um valor válido',
    invalidType: 'Tipo de dado inválido',
  },
  pending: {
    unidentifiedRows: '{table} não tem uma chave primária que identifique estas linhas, então nada foi aplicado. Descarte as alterações dela para continuar.',
    emptiedBeforeFailure: { one: 'A tabela {tables} já foi esvaziada.', other: 'Estas tabelas já foram esvaziadas: {tables}.' },
    emptyDiscardsImport:
      'Esvaziar também remove a importação pendente aqui. Para executar as duas ações, importe o arquivo de novo depois desta etapa.',
    appliedBeforeFailure: 'As alterações antes deste erro já foram aplicadas.',
    importUnconfirmed:
      'O servidor não confirmou a importação, então as linhas podem já ter sido salvas. Verifique a tabela antes de aprovar novamente.',
    relational: {
      dropGroup: 'Excluir tabela',
      dropTitle: 'Excluir tabela',
      dropDetail: 'Exclui a tabela e todos os seus dados de forma permanente.',
      emptyGroup: 'Esvaziar tabela',
      emptyTitle: 'Esvaziar tabela',
      emptyDetail: 'Remove todas as linhas. A estrutura da tabela é mantida.',
    },
    collection: {
      dropGroup: 'Excluir coleção',
      dropTitle: 'Excluir coleção',
      dropDetail: 'Exclui a coleção e todos os seus dados de forma permanente.',
      emptyGroup: 'Esvaziar coleção',
      emptyTitle: 'Esvaziar coleção',
      emptyDetail: 'Remove todos os documentos. A estrutura da coleção é mantida.',
    },
  },
  indexInsights: {
    invalid: {
      label: 'Inválido',
      message:
        'Este índice é INVALID, geralmente por uma criação concorrente que falhou. Ele deixa as gravações mais lentas e nunca é usado pelas consultas. Exclua-o e crie-o de novo.',
    },
    redundant: {
      label: 'Redundante',
      message:
        '"{name}" começa com as mesmas chaves, então as consultas podem usá-lo no lugar deste. Excluir este economiza espaço e acelera as gravações.',
    },
    unused: {
      label: 'Sem uso',
      message:
        'Nenhuma varredura de índice desde a última redefinição das estatísticas. Ele ainda custa tempo a cada gravação. Verifique réplicas e tarefas raras antes de excluí-lo.',
      messageWithSize:
        'Nenhuma varredura de índice desde a última redefinição das estatísticas. Ele ainda custa tempo a cada gravação e ocupa {size}. Verifique réplicas e tarefas raras antes de excluí-lo.',
    },
    describe: {
      primary: 'Garante a chave primária',
      exclusion: 'Garante uma restrição de exclusão',
      unique: 'Garante a unicidade',
      lookups: 'Acelera as buscas',
      on: 'em {keys}',
      where: 'para as linhas em que {predicate}',
      include: 'também guarda {columns} para que as consultas dispensem a tabela',
    },
  },
  document: {
    collectionName: {
      required: 'Informe o nome da coleção.',
      dollar: 'O nome de uma coleção não pode conter "$".',
      nullChar: 'O nome de uma coleção não pode conter um caractere nulo.',
      systemPrefix: 'O nome de uma coleção não pode começar com "system.".',
    },
    databaseName: {
      required: 'Informe o nome do banco de dados.',
      forbiddenChars:
        'O nome de um banco de dados não pode conter / \\ . " $ * < > : | ? espaço nem caractere nulo.',
      tooLong: 'O nome de um banco de dados pode ter no máximo 64 bytes.',
    },
    action: {
      dropTitle: { collection: 'Excluir coleção', view: 'Excluir view' },
      emptyTitle: { collection: 'Esvaziar coleção', view: 'Esvaziar view' },
      dropping: 'Excluir',
      emptying: 'Esvaziar',
      dropViewEffect: 'remove a view; a coleção que ela lê não é afetada.',
      dropCollectionEffect: 'exclui a coleção, seus documentos e seus índices.',
      emptyEffect: 'exclui todos os documentos. Os índices e as regras de validação são mantidos.',
      staged:
        'Nada muda até você aplicar em Alterações pendentes. Depois de aplicada, a ação não pode ser desfeita.',
    },
    indexDraft: {
      addKey: 'Adicione pelo menos uma chave.',
      keyNeedsField: 'Toda chave precisa de um nome de campo.',
      repeatedField: 'O campo "{field}" é usado em mais de uma chave.',
      hashedOneKey: 'Um índice hash só pode ter uma chave.',
      hashedNotUnique: 'Um índice hash não pode ser único.',
      ttlOneKey: 'Um índice TTL precisa de exatamente uma chave.',
      ttlSeconds: 'Os segundos de TTL devem ser um número inteiro igual ou maior que 0.',
      textUnsupported: 'Índices de texto não são suportados.',
      geoUnsupported: 'Índices geoespaciais não são suportados.',
      hashedUnsupported: 'Índices hash não são suportados.',
      ttlUnsupported: 'Índices TTL não são suportados.',
      hiddenUnsupported: 'Índices ocultos não são suportados.',
      partialUnsupported: 'Índices parciais não são suportados.',
    },
    applied: {
      single: 'Alteração aplicada',
      many: { one: '{changes} alteração aplicada', other: '{changes} alterações aplicadas' },
    },
  },
  queryResult: {
    onlySelect: 'Só consultas SELECT simples podem ser editadas.',
    clauses: 'Joins, agregações, DISTINCT e cláusulas parecidas misturam linhas, então este resultado é somente leitura.',
    subqueries: 'Consultas com subconsultas são somente leitura.',
    singleTable: 'Só consultas que leem de uma única tabela podem ser editadas.',
    ambiguousTable: 'Várias tabelas têm este nome; qualifique com um schema para editar.',
    sourceMissing: 'A tabela de origem não foi encontrada no schema carregado.',
    view: 'Views não podem ser editadas.',
    duplicateColumns: 'Nomes de coluna repetidos deixam as linhas ambíguas.',
    noPrimaryKey: 'A tabela não tem chave primária, então as linhas não podem ser identificadas.',
    compositeKey: 'Tabelas com chave primária composta ainda não podem ser editadas.',
    selectKey: 'Selecione a coluna da chave primária ({name}) para editar as linhas.',
  },
  import: {
    incomplete: 'Não foi possível ler algumas linhas do arquivo, então nada foi importado. Escolha o arquivo novamente.',
  },
  completion: {
    table: 'tabela',
    schema: 'schema',
    operator: 'operador',
  },
} satisfies Translation<typeof en>;
