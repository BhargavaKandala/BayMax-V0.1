if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {
    console.warn('Offline app files are unavailable. Keep this tab open while offline.');
  });
}
