import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Search } from 'lucide-react';
import { platformUsers } from '@db/core';
import { useI18n } from '../../i18n';
import { createUserSearch, type UserSearchState } from '../../lib/userSearch';
import { ACTION } from './parts';

/** A new `revision` repeats the search, as the users may have changed. */
export function useUserSearch(connectionId: string, revision: number) {
  const [state, setState] = useState<UserSearchState>();
  const [find] = useState(() => createUserSearch(platformUsers, setState));
  const term = useRef('');
  const connection = useRef(connectionId);

  useEffect(() => {
    if (connection.current !== connectionId) term.current = '';
    connection.current = connectionId;
    void find(connectionId, term.current);
  }, [find, connectionId, revision]);

  const search = (text: string) => {
    term.current = text;
    void find(connectionId, text);
  };
  return { state, search };
}

export function UserSearch({ busy, onSearch }: { busy: boolean; onSearch: (term: string) => void }) {
  const { t } = useI18n();
  const [term, setTerm] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSearch(term);
  };
  return (
    <form role="search" onSubmit={submit} className="flex items-center gap-2">
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 w-3.5 h-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          value={term}
          onChange={(event) => {
            setTerm(event.target.value);
            if (event.target.value === '') onSearch('');
          }}
          placeholder={t('platform.auth.search')}
          aria-label={t('platform.auth.search')}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className="w-full rounded-lg border border-border bg-background py-1.5 pl-8 pr-2.5 text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
        />
      </div>
      <button type="submit" className={ACTION} disabled={busy || term.trim() === ''}>
        {t('platform.auth.find')}
      </button>
    </form>
  );
}
