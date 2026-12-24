import type { DatabaseDialect, Paradigm } from '@db/shared';
import type { PathExpressions } from './jsonPaths';

export type { Paradigm };

export interface ConnectionParamSpec {
  key: string;
  label: string;
  kind: 'text' | 'boolean' | 'select';
  options?: { value: string; label: string }[];
  placeholder?: string;
}

export interface EngineNouns {
  namespace: string;
  container: string;
  containers: string;
  record: string;
  records: string;
}

export type EndpointIssue = 'transactionPooler' | 'poolerUser';

export interface EngineMeta {
  id: DatabaseDialect;
  label: string;
  paradigm: Paradigm;
  /** False keeps the engine out of the connection picker. */
  supported: boolean;
  defaultPort: number;
  defaultUser: string;
  defaultDatabase: string;
  defaultSsl: boolean;
  uriSchemes: string[];
  /** The connection's database field may be blank. */
  databaseOptional: boolean;
  /** Keys must match the Rust `params` allowlist. */
  connectionParams: ConnectionParamSpec[];
  /** Boolean param that, when 'true', hides the port field (SRV records carry the port). */
  portHiddenBy?: string;
  /** Hosts under these domains belong to this engine rather than the one its URI scheme names. */
  hostSuffixes?: string[];
  /** Host a new connection starts with. */
  defaultHost?: string;
  defaultPoolSize?: number;
  /** Server connections a session can open besides its pool. */
  extraConnections?: number;
  /** Why the server behind an endpoint would reject or misbehave with this connection. */
  endpointIssue?: (endpoint: { host: string; port: number; user: string }) => EndpointIssue | null;
  /** The hosted project behind an endpoint, as far as its address tells. */
  platformProject?: (endpoint: { host: string; user: string }) => { ref?: string; region?: string };
  nouns: EngineNouns;
  pathExpressions: PathExpressions;
}

export interface DocumentCapabilities {
  views: boolean;
  textIndexes: boolean;
  geoIndexes: boolean;
  hashedIndexes: boolean;
  ttlIndexes: boolean;
  hiddenIndexes: boolean;
  partialIndexes: boolean;
}

export interface DocumentEngineMeta extends EngineMeta {
  paradigm: 'document';
  editorLanguage: 'javascript';
  emptyEditorText: string;
  indexKeyKinds: { value: string; label: string }[];
  documentCapabilities: DocumentCapabilities;
  /** Quotes a field path for the shared filter expression text; the server reads clauses, not this text. */
  quoteIdent: (name: string) => string;
}
