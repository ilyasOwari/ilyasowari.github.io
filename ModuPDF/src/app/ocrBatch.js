// Multi-page batch OCR orchestration & page range parser mixed into App.prototype.
import { showLoading, hideLoading } from '../ui/common/modal.js';
import { toast } from '../ui/common/toast.js';
import { t } from '../i18n/i18n.js';
import { openOcrVerifyPanel } from '../ui/modals/ocrVerifyPanel.js';

/**
 * Parse a 1-based page range string such as "1-3, 5, 8-10" into sorted unique 0-based indices.
 * Returns null when the input has invalid tokens or yields no in-range pages.
 */
export function parsePageRange(input, maxPages) {
  if (!maxPages || maxPages < 1) return null;
  const raw = String(input || '').trim();
  if (!raw) return null;
  const out = new Set();
  const parts = raw.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  for (const part of parts) {
    const mSingle = part.match(/^(\d+)$/);
    if (mSingle) {
      const n = parseInt(mSingle[1], 10);
      if (n < 1 || n > maxPages) return null;
      out.add(n - 1);
      continue;
    }
    const mRange = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (mRange) {
      let a = parseInt(mRange[1], 10), b = parseInt(mRange[2], 10);
      if (a < 1 || b < 1 || a > maxPages || b > maxPages) return null;
      if (a > b) [a, b] = [b, a];
      for (let k = a; k <= b; k++) out.add(k - 1);
      continue;
    }
    return null;
  }
  return out.size ? [...out].sort((a, b) => a - b) : null;
}

export const ocrBatch = {
  async scanPagesBatch(pages, { mode, cleanBg } = {}) {
    if (!pages || !pages.length) return;
    if (pages.length === 1) {
      await this.scanPageRegion(pages[0], { x: 0, y: 0, w: pages[0].w, h: pages[0].h }, { fullPage: true, mode, cleanBg });
      return;
    }

    let cancelled = false;
    let doneCount = 0;
    let totalConverted = 0;
    const allSuspects = [];

    const updateProgress = (idx, extra = '') => {
      const base = t('ocrBatchProgress')
        .replace('{i}', String(idx + 1))
        .replace('{n}', String(pages.length));
      showLoading(extra ? `${base} (${extra})` : base, {
        cancelLabel: cancelled ? t('ocrBatchStopping') : t('ocrBatchStop'),
        onCancel: () => {
          if (cancelled) return;
          cancelled = true;
          updateProgress(idx, t('ocrBatchStopping'));
        },
      });
    };

    try {
      for (let i = 0; i < pages.length; i++) {
        if (cancelled) break;
        const page = pages[i];
        const pageNum = this.session.pages.indexOf(page) + 1;
        updateProgress(i);
        const res = await this.scanPageRegion(
          page,
          { x: 0, y: 0, w: page.w, h: page.h },
          {
            fullPage: true,
            mode,
            cleanBg,
            batch: true,
            onStatus: (msg) => {
              if (!cancelled && msg) updateProgress(i, msg);
            },
          },
        );
        doneCount++;
        if (res) {
          totalConverted += res.convertedCount || 0;
          if (res.suspects && res.suspects.length && res.applySuspect) {
            for (const s of res.suspects) {
              allSuspects.push({
                ...s,
                page,
                pageNum,
                applyWord: res.applySuspect,
                ignoreWord: res.ignoreSuspect,
              });
            }
          }
        }
        if (cancelled) break;
      }
    } finally {
      hideLoading();
    }

    if (cancelled) {
      toast(t('ocrBatchCancelled').replace('{done}', String(doneCount)).replace('{n}', String(pages.length)));
    } else if (!totalConverted) {
      toast(t('ocrNone'));
      return;
    }

    if (allSuspects.length) {
      const firstPage = allSuspects[0].page || pages[0];
      openOcrVerifyPanel({
        app: this,
        page: firstPage,
        suspects: allSuspects,
        onApplyWord: async (sus, newText) => {
          if (sus.applyWord) await sus.applyWord(sus, newText);
        },
        onIgnoreWord: async (sus) => {
          if (sus.ignoreWord) await sus.ignoreWord(sus);
        },
      });
    } else if (!cancelled) {
      toast(t('ocrBatchDone').replace('{n}', String(doneCount)));
    }
  },
};
