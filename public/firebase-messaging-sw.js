// DafaiBazaar Unified FCM Service Worker Bridge
// Delegates Firebase Cloud Messaging background push & click handling to the main PWA Service Worker (/sw.js)
// so a single Service Worker handles both PWA caching and FCM background push notifications cleanly.
importScripts('/sw.js');
