# Localization guide

How Bizzi DB reads in English, Brazilian Portuguese (`pt-BR`) and Latin American Spanish (`es`), in the desktop app and on the landing page. Every translation follows this file. The glossary and forbidden words are also enforced by tests (`packages/i18n/src/glossary.ts`, checked by `@db/i18n/testing`).

## Audience and voice

The reader is a developer or analyst working in a database client. Write like a good tool does: short, direct, calm. Say what happened and what to do next.

- Idiomatic, never literal. Translate the meaning of the sentence, not its words.
- No exclamation marks, no filler ("Please", "Oops"), no marketing tone in the app. The landing page may be warmer, still plain.
- Keep the English text as the source of truth for meaning. English strings are never edited when moved into a catalog.

| | English | pt-BR | es |
|---|---|---|---|
| Address the user | imperative, no pronoun | `você` forms, mostly imperative or impersonal | `tú` forms, mostly imperative or impersonal |
| Region | US | Brazil | Neutral Latin American (`es-419`) |

Do and don't:

- pt-BR: "Salve as alterações" or "Salvar alterações", never the European "Guarde" / "Grave". Never "deletar" and its forms ("deletado"), "ficheiro", "utilizador", "ecrã", "registo", "ligação", "ligações".
- es: "Guarda los cambios", never vosotros forms ("guardad", "pulsad", "haced"). Never "ordenador" (use "computadora"), "fichero" (use "archivo"), "clave ajena" (use "clave foránea"), "pincha" (use "haz clic").

## Glossary

The baseline. Entries in bold are enforced by tests: a message whose English text contains the term must contain the locale term (case and accents ignored; plurals accepted).

| English | pt-BR | es |
|---|---|---|
| table / row / column | tabela / linha / coluna | tabla / fila / columna |
| query | consulta | consulta |
| query tab / SQL editor | aba de consulta / **editor SQL** | pestaña de consulta / **editor SQL** |
| schema | schema | esquema |
| view (database object) | view | vista |
| routine / function / procedure | rotina / função / procedure | rutina / función / procedimiento |
| index | índice | índice |
| **primary key** / **foreign key** | **chave primária** / **chave estrangeira** | **clave primaria** / **clave foránea** |
| constraint | restrição | restricción |
| **connection** | **conexão** | **conexión** |
| tab | aba | pestaña |
| **pending changes** | **alterações pendentes** | **cambios pendientes** |
| apply / discard | aplicar / descartar | aplicar / descartar |
| drop (object) / delete (row) | excluir | eliminar |
| truncate / empty | esvaziar | vaciar |
| **collection** / document / field | **coleção** / documento / campo | **colección** / documento / campo |
| **keychain** | **Chaves do sistema** (macOS: Acesso às Chaves) | **llavero** del sistema |
| settings | Configurações | Configuración |
| keyboard shortcuts | atalhos de teclado | atajos de teclado |
| download | baixar (button: Baixar) | descargar |
| **SSH tunnel** | **túnel SSH** | **túnel SSH** |
| **schema designer** | **designer de schema** | **diseñador de esquema** |
| What's New (the sheet) | Novidades | Novedades |
| changelog (full history) | Novidades | Registro de cambios |
| grid (data grid) | grade | cuadrícula |
| activity log | log de atividade | registro de actividad |
| stage / staged | preparar / preparado | preparar / preparado |
| workspace | espaço de trabalho | espacio de trabajo |
| write (database) | gravação | escritura |
| not supported (feature or syntax) | não é suportado | no se admite / no se admite |
| save | salvar | guardar |
| report an issue | relatar um problema | reportar un problema |
| statement | instrução | instrucción |
| pane | painel | panel |
| collation | collation | intercalación |
| database engine | tipo de banco de dados | motor |
| release | versão | versión |
| index scan | varredura | escaneo |
| release notes | notas de versão | notas de la versión |

Notes:

- pt-BR keeps `schema`, `view` and `procedure` as developers say them in Brazil. Those leaves are identical to English by design and are listed in `allowIdentical` where a test checks them.
- The enforced keychain term in pt-BR is "chaves do sistema"; "chaveiro" and "Acesso às Chaves" (the macOS app name) are also accepted, so natural macOS wording passes.
- "Delete" for a row and "Drop" for an object both read `excluir` / `eliminar`. "Truncate" and "Empty" read `esvaziar` / `vaciar`.

## Review rules

Findings from the native-speaker review that keep recurring. Forbidden forms are enforced by `FORBIDDEN_TERMS`.

### pt-BR

- Unsupported features and syntax read "não é suportado/suportada", never "não é compatível". "Compatível" stays for engines, versions and platforms ("bancos compatíveis", "macOS 12 ou superior").
- Saving is "salvar/salvo", never "guardar/guardado". Storage in prose can also use "armazenar".
- Database writes are "gravações", never "escritas".
- A row is always "linha", never "registro". The activity log is "Log de atividade" everywhere; "registro de auditoria" is not used.
- The system keychain is "chaves do sistema" mid-sentence and "Chaves do sistema" only at the start of a label. The macOS app name "Acesso às Chaves" keeps its capitals.
- Gender: procedure and view are feminine ("a procedure", "nova view"), schema is masculine.
- Staging is "preparar/preparado" in the app and on the landing page, never "em espera" or "aguardando". Write "em Alterações pendentes", not "aguardando em Alterações pendentes".
- Drawer close buttons read "Fechar exclusão de X", "Fechar edição de X", "Fechar adição de X", never "Fechar excluir X".
- Dialog titles are "Nova conexão" and "Editar conexão", never "perfil de conexão".
- "Reportar" is a calque; use "relatar". A banner is dismissed with "Fechar", not "Dispensar".
- Prose says "espaço de trabalho", not "workspace".
- Join is "join" in running text ("usam em joins", "fazer join com"); do not use "juntar".
- Compact ERD labels use "lin." for rows, since a lone "l" reads as litres.
- Keep a short toggle or chip within about 1.6 times the English length.

### es

- `{store}` and similar interpolated platform names already carry the noun ("llavero del sistema"). Write "el {store}", never "almacén seguro del sistema ({store})".
- "In place" is "directamente", not "en el lugar". "Carry over" is "trasladar", not "pasar". "Follow" in the sense of adapt is "adaptarse", not "seguir".
- Closing a panel reads "Cerrar panel de <nombre>", never "Cerrar <infinitivo> <objeto>" ("Cerrar eliminar tabla").
- Never "Falló al" plus an infinitive; write "No se pudo" plus the infinitive.
- Staging is "preparar/preparado" (never "en espera", "esperando"). Committing a staged change is "aplicar", never "confirmar". A banner is dismissed with "Cerrar", never "Descartar".
- One word per concept: "tipo de dato" (singular), "escaneo" for an index scan (not "recorrido"), "versión" (never "lanzamiento"), "registro de actividad", "notas de la versión", "motor" for the database engine, "instrucción" for a SQL statement (not "sentencia"), "intercalación" for collation.
- Region: avoid "seguido" for "often", "liviano", "letra chica", "letra pequeña", "grilla". Use "con frecuencia", "ligero", "sin condiciones ocultas", "cuadrícula". "Pulsa/pulse" is Spain-only; use "presiona" or "haz clic".
- Quoted OS and vendor strings keep their own wording and are exempt from the `tú` rule: the Windows SmartScreen text "Windows protegió su PC" keeps `su`.
- A count such as "affected" is a plural object with `one` and `other`, never a bare plural adjective.
- Prefer `Orden ascendente` to `Ordenar de forma ascendente`, `Distinguir mayúsculas` to `Distinguir mayúsculas y minúsculas`, `Usar NULL` to `Establecer como NULL`.

### Both

- Never translate a code identifier inside a placeholder or hint (`deleted_at`, `shop.user_role`, `{ field: value }`); translate only the surrounding prose. The forbidden-term check skips snake_case identifiers.
- Use the single ellipsis `…` even where the English source has `...`.
- A plural that can render 0 needs a `zero` form where the language reads badly without it (pt-BR field and item counts, "search in N tables", affected counts).
- A number embedded in a message is a parameter filled by `format`, so each locale gets its own decimal separator (`metrics.throughputTrend`); never write "12,4%" in a catalog.

## Never translate

- Product and engine names: Bizzi DB, PostgreSQL, MySQL, SQL Server, MongoDB, mongosh, Tauri, Rust.
- SQL and shell keywords and code samples, `NULL`, data values, keyboard shortcut glyphs.
- Messages a database server returns. Show them as received.
- Language names: `English`, `Português (Brasil)`, `Español`, in that order.

## Punctuation and casing

- Keep the ellipsis `…` on a label that opens a form or dialog ("Nova conexão…", "Nueva conexión…"). Use the single character, not three dots.
- pt-BR and es use sentence case for headings, buttons and menu items, even where English uses Title Case: "Pending Changes" becomes "Alterações pendentes" and "Cambios pendientes". Proper nouns and product names keep their capitals.
- No exclamation marks.
- Numbers, dates and lists come from the formatters (`useI18n().format`), never from hand-built strings.
- Quotes: use the straight quotes already used in the app for code and identifiers; use typographic quotes only in prose that already has them.

## Shared keys and casing

The English `common` values are not a style choice; each one is byte-identical to a string an app or the site already shows. The desktop app mostly uses Title Case ("Open in SQL Editor"), the site mostly sentence case. English must stay byte-identical on each surface, so a surface uses a `common` key only where its English text is exactly the `common` value; otherwise it keeps its own key. Consistency across surfaces comes from the glossary check over the translations (`glossaryIssues`), not from sharing English keys.

## Counts and plurals

A message that shows a count is a plural object with `one` and `other`, plus `zero` when "0" would read badly. CLDR puts 0 in `one` for Portuguese, so "0 linha" would appear without a `zero` form.

```ts
rows: { zero: 'Nenhuma linha', one: '{count} linha', other: '{count} linhas' }
```

Spanish reads "0 filas" naturally, so `zero` is optional there.

## Adding a string

1. Add the key to the English catalog (`src/locales/en/<namespace>.ts`), with the exact current English text.
2. Add it to `pt-BR` and `es` in the same change. A key never lands in one locale only.
3. For a shared concept (the words in the glossary, common buttons) use a key from `common` in `@db/i18n/catalogs` instead of a new one.
4. Keep every `{placeholder}` and rich tag (`<b>…</b>`) from the English text, with the same names.
5. Run the package tests. They report missing or extra keys, placeholder mismatches, bad plural forms, leaves left in English, forbidden words and glossary misses.

## Adding a language

1. Add the code to `SUPPORTED_LOCALES`, its endonym to `LOCALE_LABELS` and its `Intl` tag to `INTL_LOCALE` in `packages/i18n/src/locales.ts`. Extend `detect.ts` if the browser language needs a mapping.
2. Add its column to the glossary table here and to `GLOSSARY` and `FORBIDDEN_TERMS` in `glossary.ts`.
3. Add a `common` catalog under `packages/i18n/src/catalogs/`, then a catalog per namespace in each app.
4. Add the locale to the landing page build so its page is emitted.
5. Run the tests and do a screenshot pass; longer languages overflow fixed-width controls first.
