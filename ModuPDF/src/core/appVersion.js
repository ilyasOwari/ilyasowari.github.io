// Central app version & cache-busting asset tag (bump together with sw.js and index.html).
import { APP_VERSION as RAW_VERSION } from './version.js';

export const APP_ASSET_V = RAW_VERSION;
export const APP_VERSION = `v${RAW_VERSION}`;
