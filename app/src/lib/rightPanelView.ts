export type RightPanelView = 'files' | 'scm';
export const LS_RIGHT_PANEL_VIEW = 'multiagent.rightPanelView.v1';
export function loadRightPanelView(): RightPanelView {
  try { const value = localStorage.getItem(LS_RIGHT_PANEL_VIEW); return value === 'scm' ? value : 'files'; }
  catch { return 'files'; }
}
