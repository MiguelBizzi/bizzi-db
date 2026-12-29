import { describe, expect, test } from 'bun:test';
import type { SshHostKeyQuestion } from '@db/shared';
import { serverLabel, withHostKeyCheck } from './sshHostKey';

const FIRST: SshHostKeyQuestion = {
  host: 'bastion',
  port: 22,
  offered: { algorithm: 'ssh-ed25519', fingerprint: 'SHA256:new' },
  trusted: null,
};

function setup(answers: boolean[], failures: unknown[]) {
  const steps: string[] = [];
  const run = () =>
    withHostKeyCheck(
      async () => {
        steps.push('connect');
        if (failures.length > 0) throw failures.shift();
        return 'connected';
      },
      async (question) => {
        steps.push(`ask ${question.offered.fingerprint}`);
        return answers.shift()!;
      },
      async (question) => {
        steps.push(`trust ${question.offered.fingerprint}`);
      }
    );
  return { steps, run };
}

describe('connecting through an SSH server', () => {
  test('a trusted server raises no question', async () => {
    const { steps, run } = setup([], []);
    expect(await run()).toBe('connected');
    expect(steps).toEqual(['connect']);
  });

  test('an accepted key is saved and the connection is tried again', async () => {
    const { steps, run } = setup([true], [{ sshHostKey: FIRST }]);
    expect(await run()).toBe('connected');
    expect(steps).toEqual(['connect', 'ask SHA256:new', 'trust SHA256:new', 'connect']);
  });

  test('a refused key is not saved and nothing is tried again', async () => {
    const { steps, run } = setup([false], [{ sshHostKey: FIRST }]);
    await expect(run()).rejects.toMatchObject({ key: 'connection.hostKey.notAccepted' });
    expect(steps).toEqual(['connect', 'ask SHA256:new']);
  });

  test('a key that changes between the two tries is asked about again', async () => {
    const second = { ...FIRST, offered: { ...FIRST.offered, fingerprint: 'SHA256:third' } };
    const { steps, run } = setup([true, false], [{ sshHostKey: FIRST }, { sshHostKey: second }]);
    await expect(run()).rejects.toThrow();
    expect(steps.slice(3)).toEqual(['connect', 'ask SHA256:third']);
  });

  test('any other error is passed on', async () => {
    for (const error of ['SSH authentication failed', null, { message: 'x' }, new Error('y')]) {
      const { steps, run } = setup([], [error]);
      expect(await run().catch((e: unknown) => e)).toBe(error);
      expect(steps).toEqual(['connect']);
    }
  });
});

test('the server is named with its port only when it is not the usual one', () => {
  expect(serverLabel({ host: 'bastion', port: 22 })).toBe('bastion');
  expect(serverLabel({ host: 'bastion', port: 2222 })).toBe('bastion:2222');
});
