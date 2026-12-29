import type { Translation } from '@db/i18n';
import type { lib as en } from '../en/lib';

export const lib = {
  dialogs: {
    sshKeyTitle: 'Seleccionar clave privada SSH',
  },
  workspace: {
    relational: {
      open: 'Abre una tabla desde la barra lateral',
      query: 'Escribe SQL en una nueva pestaña de consulta',
      insert: 'Agregar fila',
      insertTitle: 'Insertar fila',
      title: 'Agregar fila',
      closeLabel: 'Cerrar inserción de fila',
      insertFailed: 'No se pudo insertar la fila',
      insertHint: 'Agregar una fila',
      subtitle: 'Elige una tabla en el explorador o inicia una consulta SQL para inspeccionar esta base de datos.',
      searchPlaceholder: 'Buscar datos en las filas…',
      refresh: 'Actualizar tabla',
    },
    document: {
      open: 'Abre una colección desde la barra lateral',
      query: 'Escribe una consulta en una nueva pestaña de consulta',
      insert: 'Agregar documento',
      insertTitle: 'Insertar documento',
      title: 'Agregar documento',
      closeLabel: 'Cerrar inserción de documento',
      insertFailed: 'No se pudo insertar el documento',
      insertHint: 'Agregar un documento',
      subtitle: 'Elige una colección en el explorador o inicia una consulta para inspeccionar esta base de datos.',
      searchPlaceholder: 'Buscar datos en los documentos…',
      refresh: 'Actualizar colección',
    },
  },
  export: {
    pngImage: 'Imagen PNG',
  },
  windowChrome: {
    minimize: 'Minimizar',
    maximize: 'Maximizar',
    restore: 'Restaurar',
    restoreDown: 'Restaurar',
  },
  stats: {
    rows: { zero: '0 filas', one: '{amount} fila', other: '{amount} filas' },
    footer: {
      noRows: 'Sin filas',
      selected: { one: '{selected} seleccionada', other: '{selected} seleccionadas' },
      range: 'Mostrando {start}–{end} de {total}',
      rangeOnly: 'Mostrando {start}–{end}, total desconocido',
      emptyPage: 'Sin filas en esta página',
    },
  },
  query: {
    untitled: 'Consulta sin título',
    untitledNumbered: 'Consulta sin título {number}',
  },
  editorSearch: {
    noResults: 'Sin resultados',
    position: '{current} de {total}{more}',
    results: { one: '{total}{more} resultado', other: '{total}{more} resultados' },
  },
  updates: {
    checkFailed: 'No se pudo buscar actualizaciones',
    downloadFailed: 'No se pudo descargar la actualización',
    installFailed: 'No se pudo instalar la actualización',
    upToDateToast: 'Tienes la versión más reciente ({version})',
    checkFailedToast: 'No se pudo buscar actualizaciones: {message}',
    selfUpdateUnsupported:
      'Esta copia de Bizzi DB no se instaló desde el AppImage ni desde el paquete .deb, así que no puede actualizarse sola. Descarga la versión más reciente desde la página de versiones.',
  },
  connection: {
    portRange: 'Ingresa un puerto del 1 al 65535',
    poolSizeRange: 'Ingresa un tamaño de pool del 1 al 32',
    transactionPooler:
      'Usa el puerto 5432. El modo de transacción del pooler compartido (6543) no admite instrucciones preparadas.',
    poolerUser: 'El pooler compartido necesita la referencia del proyecto en el nombre de usuario, como postgres.abcdefghijkl.',
    sshNeedsKeychain:
      'Activa el {store} para usar la autenticación SSH con contraseña',
    modal: {
      editTitle: 'Editar conexión',
      editSubmit: 'Guardar cambios',
      editSubmitting: 'Guardando…',
      passwordHint: 'Déjala en blanco para conservar la contraseña actual',
      newTitle: 'Nuevo perfil de conexión a la base de datos',
      newSubmit: 'Conectar a la base de datos',
      newSubmitting: 'Conectando…',
    },
    folderDelete: {
      keep: 'Conservar conexiones',
      remove: 'Eliminar conexiones',
      confirm: {
        one: '¿Eliminar {amount} conexión de esta carpeta?',
        other: '¿Eliminar {amount} conexiones de esta carpeta?',
      },
    },
    string: {
      parseFailed: 'No se pudo interpretar la cadena de conexión. Revisa el formato.',
      unsupportedEngine:
        '{name} todavía no es compatible. Elige una base de datos compatible o completa el formulario manualmente.',
      singleHostSrv: 'Los URI {scheme} aceptan un solo host, sin puerto.',
      unsupportedOption: 'Opción no compatible: {key}. Quítala o defínela después de conectar.',
    },
  },
  sqlDiagnostics: {
    unclosedDollarQuote: 'Cadena con delimitador $ sin cerrar',
    unclosedString: 'Comillas de cadena sin cerrar',
    unclosedIdentifier: 'Comillas de identificador sin cerrar',
    unbalancedParentheses: 'Paréntesis sin cerrar',
    withoutWhere: '{keyword} sin WHERE',
  },
  filter: {
    orNotSupported: 'OR no es compatible; combina las condiciones con AND',
    notSupported: 'NOT no es compatible',
    betweenNotSupported: 'BETWEEN no es compatible',
    parenthesesNotSupported: 'Los paréntesis no son compatibles',
    unexpectedToken: "Token inesperado '{token}'",
    invalidColumn: "Expresión no válida: '{column}' no es una columna válida",
  },
  columnDraft: {
    nameRequired: 'Ingresa el nombre de la columna',
    nameTaken: 'Ya existe una columna con este nombre',
    selectType: 'Selecciona un tipo de dato',
    enterType: 'Ingresa un tipo',
    lengthPositive: 'La longitud debe ser mayor que 0',
    lengthRange: 'La longitud debe estar entre {min} y {max}',
    precisionPositive: 'La precisión debe ser mayor que 0',
    scaleRange: 'La escala debe estar entre 0 y la precisión',
    selectReferencedColumn: 'Selecciona una columna referenciada válida',
    compositeForeignKey: 'Esta clave foránea abarca varias columnas. Cámbiala en una consulta SQL.',
    tableNameRequired: 'Ingresa el nombre de la tabla',
    chooseDatabase: 'Elige una base de datos',
    tableNameTaken: 'Ya existe una tabla con este nombre',
    addColumn: 'Agrega al menos una columna',
    defaultAction: 'Predeterminado',
    warnings: {
      lossy: 'Cambiar de {from} a {to} puede causar pérdida de datos o fallar si los valores no se pueden convertir.',
      incompatible: 'Cambiar de {from} a {to} probablemente sea incompatible y puede fallar o causar pérdida de datos.',
      notNull: 'Definir NOT NULL fallará si alguna fila existente tiene NULL.',
      identity:
        'IDENTITY no se puede agregar ni quitar con ALTER COLUMN. Agrega una nueva columna y copia los valores.',
      removeDefault: 'Quitar el valor predeterminado no modifica las filas existentes.',
    },
  },
  insertRow: {
    required: 'Este campo es obligatorio',
    invalidValue: 'Selecciona un valor válido',
    invalidType: 'Tipo de dato no válido',
  },
  pending: {
    unidentifiedRows: '{table} no tiene una clave primaria que identifique estas filas, así que no se aplicó nada. Descarta sus cambios para continuar.',
    emptiedBeforeFailure: { one: 'La tabla {tables} ya se vació.', other: 'Estas tablas ya se vaciaron: {tables}.' },
    emptyDiscardsImport:
      'Vaciar también quita la importación pendiente aquí. Para ejecutar ambas acciones, vuelve a importar el archivo después de este paso.',
    appliedBeforeFailure: 'Los cambios anteriores a este error ya se aplicaron.',
    importUnconfirmed:
      'El servidor no confirmó la importación, así que es posible que sus filas ya se hayan guardado. Revisa la tabla antes de aprobar de nuevo.',
    relational: {
      dropGroup: 'Eliminar tabla',
      dropTitle: 'Eliminar tabla',
      dropDetail: 'Elimina la tabla y todos sus datos de forma permanente.',
      emptyGroup: 'Vaciar tabla',
      emptyTitle: 'Vaciar tabla',
      emptyDetail: 'Quita todas las filas. La estructura de la tabla se conserva.',
    },
    collection: {
      dropGroup: 'Eliminar colección',
      dropTitle: 'Eliminar colección',
      dropDetail: 'Elimina la colección y todos sus datos de forma permanente.',
      emptyGroup: 'Vaciar colección',
      emptyTitle: 'Vaciar colección',
      emptyDetail: 'Quita todos los documentos. La estructura de la colección se conserva.',
    },
  },
  indexInsights: {
    invalid: {
      label: 'No válido',
      message:
        'Este índice es INVALID, normalmente por una creación concurrente que falló. Hace más lentas las escrituras y las consultas nunca lo usan. Elimínalo y créalo de nuevo.',
    },
    redundant: {
      label: 'Redundante',
      message:
        '"{name}" empieza con las mismas claves, así que las consultas pueden usarlo en su lugar. Eliminar este índice ahorra espacio y acelera las escrituras.',
    },
    unused: {
      label: 'Sin uso',
      message:
        'No hubo escaneos del índice desde el último reinicio de las estadísticas. Aun así cuesta tiempo en cada escritura. Revisa las réplicas y las tareas poco frecuentes antes de eliminarlo.',
      messageWithSize:
        'No hubo escaneos del índice desde el último reinicio de las estadísticas. Aun así cuesta tiempo en cada escritura y ocupa {size}. Revisa las réplicas y las tareas poco frecuentes antes de eliminarlo.',
    },
    describe: {
      primary: 'Garantiza la clave primaria',
      exclusion: 'Garantiza una restricción de exclusión',
      unique: 'Garantiza la unicidad',
      lookups: 'Acelera las búsquedas',
      on: 'en {keys}',
      where: 'para las filas donde {predicate}',
      include: 'también guarda {columns} para que las consultas no necesiten la tabla',
    },
  },
  document: {
    collectionName: {
      required: 'Ingresa el nombre de la colección.',
      dollar: 'El nombre de una colección no puede contener "$".',
      nullChar: 'El nombre de una colección no puede contener un carácter nulo.',
      systemPrefix: 'El nombre de una colección no puede empezar con "system.".',
    },
    databaseName: {
      required: 'Ingresa el nombre de la base de datos.',
      forbiddenChars:
        'El nombre de una base de datos no puede contener / \\ . " $ * < > : | ? espacios ni caracteres nulos.',
      tooLong: 'El nombre de una base de datos puede tener 64 bytes como máximo.',
    },
    action: {
      dropTitle: { collection: 'Eliminar colección', view: 'Eliminar vista' },
      emptyTitle: { collection: 'Vaciar colección', view: 'Vaciar vista' },
      dropping: 'Eliminar',
      emptying: 'Vaciar',
      dropViewEffect: 'quita la vista; la colección que lee no se ve afectada.',
      dropCollectionEffect: 'elimina la colección, sus documentos y sus índices.',
      emptyEffect: 'elimina todos los documentos. Los índices y las reglas de validación se conservan.',
      staged:
        'No cambia nada hasta que lo apliques desde Cambios pendientes. Una vez aplicado, no se puede deshacer.',
    },
    indexDraft: {
      addKey: 'Agrega al menos una clave.',
      keyNeedsField: 'Cada clave necesita un nombre de campo.',
      repeatedField: 'El campo "{field}" se usa en más de una clave.',
      hashedOneKey: 'Un índice hash solo puede tener una clave.',
      hashedNotUnique: 'Un índice hash no puede ser único.',
      ttlOneKey: 'Un índice TTL necesita exactamente una clave.',
      ttlSeconds: 'Los segundos de TTL deben ser un número entero igual o mayor que 0.',
      textUnsupported: 'Los índices de texto no son compatibles.',
      geoUnsupported: 'Los índices geoespaciales no son compatibles.',
      hashedUnsupported: 'Los índices hash no son compatibles.',
      ttlUnsupported: 'Los índices TTL no son compatibles.',
      hiddenUnsupported: 'Los índices ocultos no son compatibles.',
      partialUnsupported: 'Los índices parciales no son compatibles.',
    },
    applied: {
      single: 'Cambio aplicado',
      many: { one: '{changes} cambio aplicado', other: '{changes} cambios aplicados' },
    },
  },
  queryResult: {
    onlySelect: 'Solo se pueden editar consultas SELECT simples.',
    clauses: 'Los joins, las agregaciones, DISTINCT y cláusulas similares mezclan filas, así que este resultado es de solo lectura.',
    subqueries: 'Las consultas con subconsultas son de solo lectura.',
    singleTable: 'Solo se pueden editar las consultas que leen de una única tabla.',
    ambiguousTable: 'Varias tablas comparten este nombre; indica el esquema para poder editar.',
    sourceMissing: 'No se encontró la tabla de origen en el esquema cargado.',
    view: 'Las vistas no se pueden editar.',
    duplicateColumns: 'Los nombres de columna repetidos vuelven ambiguas las filas.',
    noPrimaryKey: 'La tabla no tiene clave primaria, así que no se pueden identificar las filas.',
    compositeKey: 'Las tablas con clave primaria compuesta todavía no se pueden editar.',
    selectKey: 'Selecciona la columna de la clave primaria ({name}) para editar las filas.',
  },
  import: {
    incomplete: 'No se pudieron leer algunas filas del archivo, así que no se importó nada. Elige el archivo de nuevo.',
  },
  completion: {
    table: 'tabla',
    schema: 'esquema',
    operator: 'operador',
  },
} satisfies Translation<typeof en>;
