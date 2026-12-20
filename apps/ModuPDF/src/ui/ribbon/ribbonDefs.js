// Ribbon layout: groups -> items. kind: big | stack(small items) | zoom
export const RIBBON = [
  { id: 'history', label: 'gHistory', items: [{ kind: 'stack', items: [{ cmd: 'undo', icon: 'undo', label: 'undo', tip: 'tipUndo' }, { cmd: 'redo', icon: 'redo', label: 'redo', tip: 'tipRedo' }] }] },
  { id: 'select', label: 'gSelect', items: [
    { cmd: 'tool:select', icon: 'pointer', label: 'select', tip: 'tipSelect' }] },
  { id: 'blocks', label: 'gBlocks', items: [
    { cmd: 'edit', icon: 'edit', label: 'edit', tip: 'tipEdit' },
    { cmd: 'delete', icon: 'trash', label: 'del', tip: 'tipDelete' },
    { cmd: 'tool:split', icon: 'split', label: 'split', tip: 'tipSplit' },
    { cmd: 'tool:crop', icon: 'crop', label: 'crop', tip: 'tipCrop' },
    { cmd: 'tool:cover', icon: 'cover', label: 'cover', tip: 'tipCover' },
    { cmd: 'tool:erase', icon: 'erase', label: 'erase', tip: 'tipErase' },
    { kind: 'stack', items: [
      { cmd: 'merge', icon: 'merge', label: 'merge', tip: 'tipMerge' },
      { cmd: 'ungroup', icon: 'ungroup', label: 'ungroup', tip: 'tipUngroup' }] }] },
  { id: 'insert', label: 'gInsert', items: [
    { cmd: 'insertText', icon: 'text', label: 'rbInsertText', tip: 'tipInsertText' },
    { cmd: 'insertImage', icon: 'image', label: 'rbInsertImage', tip: 'tipInsertImage' },
    { cmd: 'insertShapeMenu', icon: 'shape', label: 'rbInsertShape', tip: 'tipInsertShape', menu: true },
    { cmd: 'insertTableMenu', icon: 'table', label: 'insertTable', tip: 'tipInsertTable', menu: true },
    { cmd: 'blankPage', icon: 'page', label: 'blankPage', tip: 'tipBlank' }] },
  { id: 'flow', label: 'gFlow', items: [
    { cmd: 'freeFlow', icon: 'freeFlow', label: 'freeFlow', tip: 'tipFreeFlow' },
    { cmd: 'magnet', icon: 'magnet', label: 'magnet', tip: 'tipMagnet' },
    { cmd: 'bgLock', icon: 'lockPage', label: 'bgLock', tip: 'tipBgLock' }] },
  { id: 'pageBg', label: 'gPageBg', items: [
    { cmd: 'alignCenter', icon: 'alignCenter', label: 'alignCenter', tip: 'tipAlignCenter' },
    { cmd: 'bgMenu', icon: 'bgRemove', label: 'rbBgRemove', tip: 'tipBgRemove', menu: true },
    { cmd: 'whiteAll', icon: 'bgWhite', label: 'rbWhite', tip: 'tipWhiteAll' },
    { cmd: 'toggleImageMode', icon: 'image', label: 'imageModeBtn', tip: 'tipImageMode' },
    { cmd: 'pageSetup', icon: 'pageSetup', label: 'pageSetup', tip: 'tipPageSetup' },
    { cmd: 'pageNums', icon: 'pageNum', label: 'pageNums', tip: 'tipPageNums' },
    { cmd: 'resetPage', icon: 'reset', label: 'resetPage', tip: 'tipReset' },
    { cmd: 'beforeAfter', icon: 'beforeAfter', label: 'beforeAfter', tip: 'tipBefore', hold: true }] },
  { id: 'ocr', label: 'gOcr', items: [
    { cmd: 'scanMenu', icon: 'scanText', label: 'scanMenuLabel', tip: 'tipScanMenu', menu: true },
    { cmd: 'tool:restoreArea', icon: 'reset', label: 'restoreAreaShort', tip: 'tipRestoreArea' }] },
  { id: 'view', label: 'gView', items: [
    { kind: 'zoom' },
    { cmd: 'findText', icon: 'search', label: 'findBtn', tip: 'tipFind' }] },
  { id: 'file', label: 'gFile', cls: 'rb-file', items: [
    { cmd: 'settings', icon: 'settings', label: 'settings', tip: 'tipSettings' },
    { cmd: 'open', icon: 'open', label: 'open', tip: 'tipOpen' },
    { cmd: 'saveAs', icon: 'saveAs', label: 'saveAs', tip: 'tipSaveAs', primary: true, menu: true }] },
];
