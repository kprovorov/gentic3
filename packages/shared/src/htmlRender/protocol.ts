export const HOST_CONTEXT_CHANGED_METHOD = "ui/notifications/host-context-changed";
export const OPEN_LINK_METHOD = "ui/open-link";
export const SIZE_CHANGED_METHOD = "ui/notifications/size-changed";
// Custom bridge forwards app shortcuts because focused frames otherwise capture them.
export const SHORTCUTS_METHOD = "gentic/notifications/shortcuts";
export const KEY_DOWN_METHOD = "gentic/notifications/keydown";
export const OPEN_IMAGE_METHOD = "gentic/notifications/open-image";

export const THEME_FRAGMENT_KEY = "gentic-theme";

export const CONTAIN_SCROLL_FRAGMENT_KEY = "gentic-contain-scroll";

export const FILE_PREVIEW_SCROLL_METHOD = "gentic/notifications/file-preview-scroll";
export const FILE_PREVIEW_RESTORE_SCROLL_METHOD = "gentic/file-preview/restore-scroll";
export const FILE_PREVIEW_SCROLL_RESTORED_METHOD =
  "gentic/notifications/file-preview-scroll-restored";
