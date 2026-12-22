// "Open in Gramwell" links: gramwell.app/app#recipe=... opens a ready-made recipe in the editor, unsaved.
import { decodeRecipe, type LinkedRecipe } from './recipeCheck.ts'

let waiting: LinkedRecipe | undefined

/** Takes a recipe out of the address, if there is one, and keeps it for the Recipes screen. */
export function stashLinkedRecipe(): boolean {
  const m = window.location.hash.match(/^#recipe=([A-Za-z0-9_-]+)$/)
  if (!m) return false
  waiting = decodeRecipe(m[1])
  history.replaceState(null, '', '#recipes')
  return true
}

export function takeLinkedRecipe(): LinkedRecipe | undefined {
  stashLinkedRecipe()
  const r = waiting
  waiting = undefined
  return r
}
