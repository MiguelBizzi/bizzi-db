import type { SshHostKeyQuestion } from '@db/shared';
import { MessageError } from './messageError';

const SSH_PORT = 22;

export function serverLabel({ host, port }: { host: string; port: number }): string {
  return port === SSH_PORT ? host : `${host}:${port}`;
}

function questionIn(error: unknown): SshHostKeyQuestion | null {
  if (!error || typeof error !== 'object' || !('sshHostKey' in error)) return null;
  return error.sshHostKey as SshHostKeyQuestion;
}

/**
 * Connects, and when the SSH server's key is not trusted yet, asks and connects again. The first try
 * ends at the key, so the user can take any time to answer without the server closing a login.
 */
export async function withHostKeyCheck<R>(
  connect: () => Promise<R>,
  ask: (question: SshHostKeyQuestion) => Promise<boolean>,
  trust: (question: SshHostKeyQuestion) => Promise<void>
): Promise<R> {
  for (;;) {
    try {
      return await connect();
    } catch (error) {
      const question = questionIn(error);
      if (!question) throw error;
      if (!(await ask(question))) throw new MessageError('connection.hostKey.notAccepted');
      await trust(question);
    }
  }
}
