// Pages with unsaved work register a function here; leaving the page (tab change, back button,
// closing the tab) asks first. Returns true when it is fine to go.
import { t } from '../i18n'
let dirtyFn = null
export function setLeaveGuard(fn) { dirtyFn = fn }
export function confirmLeave() {
  try { if (dirtyFn && dirtyFn()) return window.confirm(t('predict.leaveConfirm')) } catch (e) { /* ignore */ }
  return true
}
export function isDirty() { try { return !!(dirtyFn && dirtyFn()) } catch (e) { return false } }
