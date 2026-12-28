/** One load of a Gentic App: which version, and the last time the user asked for a reload. */
export interface GenticAppLoad {
  readonly version: number;
  readonly reloadedAt: number;
}

/**
 * What an open app does about a newer load. An app the user has clicked or typed in since it loaded
 * may hold work a reload would lose, so only the user can replace it. The offer stays until the new
 * version is showing, so a reload that fails can be tried again.
 */
export const genticAppUpdate = (input: {
  readonly shown: GenticAppLoad | undefined;
  readonly latest: GenticAppLoad;
  readonly touched: boolean;
}): { readonly load: boolean; readonly offer: boolean } => {
  const { shown, latest, touched } = input;
  if (shown === undefined) return { load: true, offer: false };
  const isNewVersion = shown.version !== latest.version;
  return {
    load: shown.reloadedAt !== latest.reloadedAt || (isNewVersion && !touched),
    offer: isNewVersion && touched,
  };
};
