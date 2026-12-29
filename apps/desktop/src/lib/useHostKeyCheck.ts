import { useCallback, useState } from 'react';
import { sshHostKeyTrust } from '@db/core';
import type { SshHostKeyQuestion } from '@db/shared';
import { createRunQuestions } from './destructiveWarning';
import { withHostKeyCheck } from './sshHostKey';

export function useHostKeyCheck() {
  const [question, setQuestion] = useState<SshHostKeyQuestion | null>(null);
  const [questions] = useState(() => createRunQuestions(setQuestion));
  const check = useCallback(
    function check<R>(connect: () => Promise<R>): Promise<R> {
      return withHostKeyCheck(
        connect,
        (asked) => questions.ask(asked, new AbortController().signal),
        ({ host, port, offered }) => sshHostKeyTrust(host, port, offered.fingerprint)
      );
    },
    [questions]
  );
  const trust = useCallback(() => questions.answer(true), [questions]);
  const refuse = useCallback(() => questions.answer(false), [questions]);
  return { question, check, trust, refuse };
}
