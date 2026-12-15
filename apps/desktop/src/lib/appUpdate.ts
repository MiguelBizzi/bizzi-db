import type { UpdateChannel } from '@db/core';
import { tEn, type T } from '../i18n';
import { invokeErrorMessage } from './invokeError';

export type UpdateErrorStage = 'check' | 'download' | 'install';

export type AppUpdateStatus =
  | { phase: 'idle' }
  | { phase: 'checking' }
  | { phase: 'upToDate' }
  | { phase: 'available'; version: string; notes: string }
  | {
      phase: 'downloading';
      version: string;
      notes: string;
      received: number;
      total: number | null;
    }
  | { phase: 'ready'; version: string; notes: string }
  | { phase: 'installing' }
  | { phase: 'error'; stage: UpdateErrorStage; message: string };

export const IDLE_UPDATE_STATUS: AppUpdateStatus = { phase: 'idle' };

export const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

export type RemoteUpdate = {
  version: string;
  body?: string | null;
};

export type DownloadProgressEvent =
  | { event: 'Started'; data: { contentLength?: number } }
  | { event: 'Progress'; data: { chunkLength: number } }
  | { event: 'Finished' };

export function statusAfterCheck(update: RemoteUpdate | null): AppUpdateStatus {
  if (!update) return { phase: 'upToDate' };
  return {
    phase: 'available',
    version: update.version,
    notes: (update.body ?? '').trim(),
  };
}

function failure(
  stage: UpdateErrorStage,
  error: unknown,
  fallback: string,
  t: T,
): AppUpdateStatus {
  return { phase: 'error', stage, message: invokeErrorMessage(error, fallback, t) };
}

export function statusAfterCheckError(error: unknown, t: T = tEn): AppUpdateStatus {
  return failure('check', error, t('lib.updates.checkFailed'), t);
}

export function statusAfterDownloadFailure(error: unknown, t: T = tEn): AppUpdateStatus {
  return failure('download', error, t('lib.updates.downloadFailed'), t);
}

export function statusAfterInstallFailure(error: unknown, t: T = tEn): AppUpdateStatus {
  return failure('install', error, t('lib.updates.installFailed'), t);
}

export function statusAfterDownloadEvent(
  current: AppUpdateStatus,
  event: DownloadProgressEvent,
): AppUpdateStatus {
  if (event.event === 'Started') {
    if (current.phase !== 'available' && current.phase !== 'downloading') {
      return current;
    }
    return {
      phase: 'downloading',
      version: current.version,
      notes: current.notes,
      received: 0,
      total: event.data.contentLength ?? null,
    };
  }
  if (current.phase !== 'downloading') return current;
  if (event.event === 'Progress') {
    return {
      ...current,
      received: current.received + event.data.chunkLength,
    };
  }
  return { phase: 'ready', version: current.version, notes: current.notes };
}

/**
 * The resolved download promise is the source of truth. Progress events are
 * cosmetic: they can be lost, so they must never gate the ready state.
 */
export function statusAfterDownloadComplete(
  current: AppUpdateStatus,
): AppUpdateStatus {
  if (current.phase !== 'available' && current.phase !== 'downloading') {
    return current;
  }
  return { phase: 'ready', version: current.version, notes: current.notes };
}

export function downloadPercent(
  received: number,
  total: number | null,
): number | null {
  if (total == null || total <= 0) return null;
  return Math.min(100, Math.round((received / total) * 100));
}

export function canRestartToUpdate(status: AppUpdateStatus): boolean {
  return status.phase === 'ready';
}

/**
 * Neither a background nor a manual check may interrupt an update that is
 * already moving. A finished download may be replaced by a newer release, so
 * a user who waits through several releases installs the latest one directly.
 */
export function canStartUpdateCheck(status: AppUpdateStatus): boolean {
  switch (status.phase) {
    case 'idle':
    case 'upToDate':
    case 'ready':
    case 'error':
      return true;
    default:
      return false;
  }
}

/** True when `update` is a release other than the one already downloaded and waiting. */
export function supersedesDownloaded(
  status: AppUpdateStatus,
  update: { version: string } | null,
): boolean {
  return status.phase === 'ready' && update != null && update.version !== status.version;
}

/**
 * The banner is for things the user can act on: an update ready to install,
 * or a download/install that failed. Offline check failures stay in Settings.
 */
export function shouldShowUpdateBanner(
  status: AppUpdateStatus,
  dismissedVersion: string | null,
): boolean {
  if (status.phase === 'ready') return status.version !== dismissedVersion;
  return (
    status.phase === 'error' &&
    (status.stage === 'download' || status.stage === 'install')
  );
}

export function updateBannerCopy(
  status: Extract<AppUpdateStatus, { phase: 'ready' | 'error' }>,
  confirmingDiscard: boolean,
  t: T = tEn,
): { title: string; detail: string } {
  if (status.phase === 'error') {
    return {
      title: t(
        status.stage === 'install'
          ? 'shell.updateBanner.installFailedTitle'
          : 'shell.updateBanner.downloadFailedTitle',
      ),
      detail: t('shell.updateBanner.errorDetail', { message: status.message }),
    };
  }
  return {
    title: t('shell.updateBanner.readyTitle', { version: status.version }),
    detail: t(
      confirmingDiscard ? 'shell.updateBanner.discardWarning' : 'shell.updateBanner.restartPrompt',
    ),
  };
}

/** A manual check must always answer, even when nothing changed. */
export function manualCheckFeedback(
  status: AppUpdateStatus,
  currentVersion: string,
  t: T = tEn,
): { message: string; kind: 'success' | 'error' } | null {
  if (status.phase === 'upToDate') {
    return {
      message: t('lib.updates.upToDateToast', { version: currentVersion }),
      kind: 'success',
    };
  }
  if (status.phase === 'error' && status.stage === 'check') {
    return {
      message: t('lib.updates.checkFailedToast', { message: status.message }),
      kind: 'error',
    };
  }
  return null;
}

export const SELF_UPDATE_UNSUPPORTED_MESSAGE = tEn('lib.updates.selfUpdateUnsupported');

export function checkOptions(channel: UpdateChannel): { target: string } | undefined {
  return channel.target ? { target: channel.target } : undefined;
}

export function canAutoCheck(channel: UpdateChannel): boolean {
  return channel.selfUpdate;
}

export function manualCheckBlocked(
  channel: UpdateChannel,
  t: T = tEn,
): { message: string; kind: 'error' } | null {
  if (channel.selfUpdate) return null;
  return { message: t('lib.updates.selfUpdateUnsupported'), kind: 'error' };
}

/** Native installs (macOS, Windows) must keep updating as before if the command fails. */
export const DEFAULT_UPDATE_CHANNEL: UpdateChannel = { selfUpdate: true, target: null };

export async function resolveUpdateChannel(
  load: () => Promise<UpdateChannel>,
): Promise<UpdateChannel> {
  try {
    return await load();
  } catch {
    return DEFAULT_UPDATE_CHANNEL;
  }
}
