/**
 * Meridian Desk — Notebook shared selection keys.
 * The left pane selection is a plain string:
 *   'all' | 'fav' | 'tpl' | `folder:<id>`
 */
export const FOLDER_KEY_PREFIX = 'folder:'
export const SELECTION_ALL = 'all'
export const SELECTION_FAVORITES = 'fav'
export const SELECTION_TEMPLATES = 'tpl'

export function folderKey(id: string): string {
  return FOLDER_KEY_PREFIX + id
}
