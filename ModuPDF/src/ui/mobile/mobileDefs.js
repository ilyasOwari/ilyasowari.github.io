// Declarative categories and contextual rows for the Mobile / Tablet 2-tier Bottom Dock.
// Phone (< 540px): 5 balanced tabs (Blok Düzeni · Ekle · Sayfa · Zemin · Görünüm); Depo sits on left edge.
// Tablet / Wide (>= 540px): 6th tab (PC Modu) automatically appears to the right of Görünüm.

export const STICKY_TOOL_CMDS = new Set([
  'tool:split',
  'tool:crop',
  'tool:cover',
  'tool:erase',
  'tool:scanArea',
  'tool:restoreArea',
]);

export const MOBILE_TABS = [
  {
    id: 'blocks',
    label: 'mTabBlocks',
    icon: 'blocksCat',
    color: '#7c3aed',
    items: [
      { cmd: 'mobilePaste', icon: 'paste', label: 'ctxPasteAction', primary: true, requireClip: true },
      { cmd: 'tool:split', icon: 'split', label: 'split', stickyTool: 'split' },
      { cmd: 'tool:crop', icon: 'crop', label: 'crop', stickyTool: 'crop' },
      { cmd: 'tool:cover', icon: 'cover', label: 'cover', stickyTool: 'cover' },
      { cmd: 'tool:erase', icon: 'erase', label: 'erase', stickyTool: 'erase' },
      { cmd: 'merge', icon: 'merge', label: 'merge' },
      { cmd: 'ungroup', icon: 'ungroup', label: 'ungroup' },
    ],
  },
  {
    id: 'insert',
    label: 'mTabInsert',
    icon: 'plusCircle',
    color: '#16a34a',
    items: [
      { cmd: 'insertText', icon: 'text', label: 'rbInsertText' },
      { cmd: 'insertImage', icon: 'image', label: 'rbInsertImage' },
      { cmd: 'insertShapeMenu', icon: 'shape', label: 'rbInsertShape', menu: true },
      { cmd: 'insertTableMenu', icon: 'table', label: 'insertTable', menu: true },
      { cmd: 'blankPage', icon: 'page', label: 'blankPage' },
    ],
  },
  {
    id: 'page',
    label: 'mTabPage',
    icon: 'pageSetup',
    color: '#e11d48',
    items: [
      { cmd: 'pageSetup', icon: 'pageSetup', label: 'pageSetup' },
      { cmd: 'pageNums', icon: 'pageNum', label: 'pageNums' },
      { cmd: 'resetPage', icon: 'reset', label: 'resetPage' },
    ],
  },
  {
    id: 'bg',
    label: 'mTabBg',
    icon: 'bgWhite',
    color: '#d97706',
    items: [
      { cmd: 'toggleImageMode', icon: 'image', label: 'imageModeBtn' },
      { cmd: 'whiteAll', icon: 'bgWhite', label: 'rbWhite' },
      { cmd: 'watermarkMenu', icon: 'cover', label: 'rbRemoveWm', menu: true },
      { cmd: 'scanMenu', icon: 'scanText', label: 'scanMenuLabel', menu: true, requireOcr: true },
      { cmd: 'tool:restoreArea', icon: 'reset', label: 'restoreAreaShort', stickyTool: 'restoreArea', requireOcr: true, requireRestoreArea: true },
    ],
  },
  {
    id: 'view',
    label: 'mTabView',
    icon: 'eye',
    color: '#2563eb',
    items: [
      { cmd: 'fitWidth', icon: 'fitWidth', label: 'fitWidth' },
      { cmd: 'zoomOut', icon: 'zoomOut', label: 'zoomOut' },
      { cmd: 'zoomIn', icon: 'zoomIn', label: 'zoomIn' },
      { cmd: 'beforeAfter', icon: 'beforeAfter', label: 'beforeAfter', hold: true },
      { cmd: 'settings', icon: 'settings', label: 'settings' },
      { cmd: 'uiMode:pc', icon: 'desktop', label: 'mPcViewBtn' },
    ],
  },
];

// Extra 6th tab shown to the right of Görünüm on tablet / wide portrait screens (>= 540px)
export const MOBILE_PC_TAB = {
  id: 'pcMode',
  label: 'mPcViewBtn',
  icon: 'desktop',
  color: '#475569',
  action: 'uiMode:pc',
};

// Single-block contextual upper row: Düzenle · Gelişmiş (sliders) · Depola · Sil
export const MOBILE_SINGLE_ACTIONS = [
  { cmd: 'edit', icon: 'edit', label: 'edit', primary: true },
  { cmd: 'mobileAdvanced', icon: 'sliders', label: 'mAdvancedBtn' },
  { cmd: 'addToDepot', icon: 'depot', label: 'depotShort' },
  { cmd: 'delete', icon: 'trash', label: 'del', danger: true },
];

// Multi-block contextual upper row: Blokları birleştir · Depola · Sil
export const MOBILE_MULTI_ACTIONS = [
  { cmd: 'merge', icon: 'merge', label: 'mergeBlocks', primary: true },
  { cmd: 'addToDepot', icon: 'depot', label: 'depotShort' },
  { cmd: 'delete', icon: 'trash', label: 'del', danger: true },
];
