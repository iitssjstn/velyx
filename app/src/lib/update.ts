import type { Translate } from './i18n';

/** `/api/admin/update`: a newer Vidalune and how this server was installed (administrators only). */
export interface UpdateInfo {
  current: string;
  install: 'docker' | 'deb' | 'windows' | 'other';
  latest: string | null;
  available: boolean;
  url: string | null;
}

/** The command that updates this server, by how it was installed (none for Windows: run the installer). */
export function updateCommand(install: UpdateInfo['install']): string | null {
  if (install === 'docker') return 'docker compose pull && docker compose up -d';
  if (install === 'deb') return 'sudo apt update && sudo apt upgrade';
  return null;
}

/** Whether the notice shows: a newer version, and not put off ("Later") for exactly that version. */
export function showsUpdate(info: UpdateInfo | undefined | null, later: string | null): boolean {
  return Boolean(info?.available && info.latest && info.latest !== later);
}

/** The text of the update window: what runs now and how to update this kind of install. */
export function updateMessage(info: UpdateInfo, t: Translate): string {
  const command = updateCommand(info.install);
  const how = command ? t(info.install === 'docker' ? 'update.docker' : 'update.deb', { command }) : t(info.install === 'windows' ? 'update.windows' : 'update.other');
  return `${t('update.current', { current: info.current })}\n\n${how}`;
}

/** Where the Windows installer is downloaded, next to the install page vidalune.com gave. */
export function installerUrl(info: UpdateInfo): string | null {
  if (info.install !== 'windows' || !info.url) return null;
  try {
    return `${new URL(info.url).origin}/download/windows`;
  } catch {
    return null;
  }
}
