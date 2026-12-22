// Single source of identity. Everything that must be unique to THIS app on a shared github.io domain derives from APP_ID.
export const APP_ID = 'stockcount-7f3a9c';
export const APP_VERSION = '1.8.2';
export const DB_NAME = `${APP_ID}-db`;
export const LS_PREFIX = `${APP_ID}:`;
export const CACHE_PREFIX = `${APP_ID}-cache-`;
export const VIS_CACHE = `${APP_ID}-vis-v1`;   // photo-recognition engine (vision/*); keep equal to sw.js
export const SHARE_CACHE = `${APP_ID}-share`;   // files shared into the app wait here until it opens; keep equal to sw.js
