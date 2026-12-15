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
| changelog / What's New | Novidades | Novedades |

Notes:

- pt-BR keeps `schema`, `view` and `procedure` as developers say them in Brazil. Those leaves are identical to English by design and are listed in `allowIdentical` where a test checks them.
- The enforced keychain term in pt-BR is "chaves do sistema"; "chaveiro" and "Acesso às Chaves" (the macOS app name) are also accepted, so natural macOS wording passes.
- "Delete" for a row and "Drop" for an object both read `excluir` / `eliminar`. "Truncate" and "Empty" read `esvaziar` / `vaciar`.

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
