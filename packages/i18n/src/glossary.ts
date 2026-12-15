import type { Locale } from './locales';

type Translated = Exclude<Locale, 'en'>;

export interface GlossaryEntry {
  en: string;
  'pt-BR': string;
  es: string;
  enforce: boolean;
  // Inflected forms the check also accepts, such as plurals that do not contain the base term.
  alsoAccepted?: Partial<Record<Translated, readonly string[]>>;
}

export const GLOSSARY: readonly GlossaryEntry[] = [
  { en: 'table', 'pt-BR': 'tabela', es: 'tabla', enforce: false },
  { en: 'row', 'pt-BR': 'linha', es: 'fila', enforce: false },
  { en: 'column', 'pt-BR': 'coluna', es: 'columna', enforce: false },
  { en: 'query', 'pt-BR': 'consulta', es: 'consulta', enforce: false },
  { en: 'query tab', 'pt-BR': 'aba de consulta', es: 'pestaña de consulta', enforce: false },
  {
    en: 'SQL editor',
    'pt-BR': 'editor SQL',
    es: 'editor SQL',
    enforce: true,
    alsoAccepted: { 'pt-BR': ['editores SQL'], es: ['editores SQL'] },
  },
  { en: 'schema', 'pt-BR': 'schema', es: 'esquema', enforce: false },
  { en: 'view', 'pt-BR': 'view', es: 'vista', enforce: false },
  { en: 'routine', 'pt-BR': 'rotina', es: 'rutina', enforce: false },
  { en: 'function', 'pt-BR': 'função', es: 'función', enforce: false },
  { en: 'procedure', 'pt-BR': 'procedure', es: 'procedimiento', enforce: false },
  { en: 'index', 'pt-BR': 'índice', es: 'índice', enforce: false },
  {
    en: 'primary key',
    'pt-BR': 'chave primária',
    es: 'clave primaria',
    enforce: true,
    alsoAccepted: { 'pt-BR': ['chaves primárias'], es: ['claves primarias'] },
  },
  {
    en: 'foreign key',
    'pt-BR': 'chave estrangeira',
    es: 'clave foránea',
    enforce: true,
    alsoAccepted: { 'pt-BR': ['chaves estrangeiras'], es: ['claves foráneas'] },
  },
  { en: 'constraint', 'pt-BR': 'restrição', es: 'restricción', enforce: false },
  {
    en: 'connection',
    'pt-BR': 'conexão',
    es: 'conexión',
    enforce: true,
    alsoAccepted: { 'pt-BR': ['conexões'] },
  },
  { en: 'tab', 'pt-BR': 'aba', es: 'pestaña', enforce: false },
  { en: 'pending changes', 'pt-BR': 'alterações pendentes', es: 'cambios pendientes', enforce: true },
  { en: 'apply', 'pt-BR': 'aplicar', es: 'aplicar', enforce: false },
  { en: 'discard', 'pt-BR': 'descartar', es: 'descartar', enforce: false },
  { en: 'drop', 'pt-BR': 'excluir', es: 'eliminar', enforce: false },
  { en: 'truncate', 'pt-BR': 'esvaziar', es: 'vaciar', enforce: false },
  {
    en: 'collection',
    'pt-BR': 'coleção',
    es: 'colección',
    enforce: true,
    alsoAccepted: { 'pt-BR': ['coleções'] },
  },
  { en: 'document', 'pt-BR': 'documento', es: 'documento', enforce: false },
  { en: 'field', 'pt-BR': 'campo', es: 'campo', enforce: false },
  {
    en: 'keychain',
    'pt-BR': 'chaves do sistema',
    es: 'llavero',
    enforce: true,
    alsoAccepted: { 'pt-BR': ['chaveiro', 'acesso às chaves'] },
  },
  { en: 'settings', 'pt-BR': 'configurações', es: 'configuración', enforce: false },
  { en: 'keyboard shortcuts', 'pt-BR': 'atalhos de teclado', es: 'atajos de teclado', enforce: false },
  { en: 'download', 'pt-BR': 'baixar', es: 'descargar', enforce: false },
  {
    en: 'SSH tunnel',
    'pt-BR': 'túnel SSH',
    es: 'túnel SSH',
    enforce: true,
    alsoAccepted: { 'pt-BR': ['túneis SSH'], es: ['túneles SSH'] },
  },
  { en: 'schema designer', 'pt-BR': 'designer de schema', es: 'diseñador de esquema', enforce: true },
  { en: "What's New", 'pt-BR': 'novidades', es: 'novedades', enforce: false },
];

export const FORBIDDEN_TERMS: Record<Translated, readonly string[]> = {
  'pt-BR': ['ficheiro', 'ecrã', 'utilizador', 'registo', 'ligação', 'ligações', 'delet'],
  es: ['ordenador', 'fichero', 'clave ajena', 'pincha', 'pulsad', 'haced'],
};

export const NEVER_TRANSLATE: readonly string[] = [
  'Bizzi DB',
  'PostgreSQL',
  'MySQL',
  'SQL Server',
  'MongoDB',
  'mongosh',
  'Tauri',
  'Rust',
  'SQL',
  'SSH',
  'SSL',
  'NULL',
];
