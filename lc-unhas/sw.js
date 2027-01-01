importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyBESpeE799zOInMruGjY5zLaws9-onrmjQ",
  authDomain: "lc-unhas-e-beleza.firebaseapp.com",
  databaseURL: "https://lc-unhas-e-beleza-default-rtdb.firebaseio.com",
  projectId: "lc-unhas-e-beleza",
  storageBucket: "lc-unhas-e-beleza.firebasestorage.app",
  messagingSenderId: "106759798211",
  appId: "1:106759798211:web:750963493770a1fa431176",
  measurementId: "G-XNVDY8KS2R"
});

firebase.messaging.isSupported().then(supported => {
  if (!supported) return;
  const messaging = firebase.messaging();
  messaging.onBackgroundMessage(payload => {
  const data = payload.data || {};
  const title = data.title || "Novo agendamento • Painel LB";
  const options = {
    body: data.body || "Uma cliente acabou de agendar um horário.",
    icon: "../agenda-demo/Monograma%20Dourado%20de%20Nail%20Designer.png",
    badge: "../agenda-demo/Monograma%20Dourado%20de%20Nail%20Designer.png",
    tag: data.date && data.time ? "lb-booking-" + data.date + "-" + data.time : "lb-new-booking",
    data: { url: data.url || "./admin.html" }
  };
    return self.registration.showNotification(title, options);
  });
}).catch(error => {
  console.warn("Firebase Messaging não está disponível neste navegador.", error);
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "./admin.html", self.location.href).href;
  event.waitUntil((async () => {
    const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (client.url.startsWith(self.registration.scope) && "focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(target);
        return;
      }
    }
    if (clients.openWindow) await clients.openWindow(target);
  })());
});

const CACHE_NAME = 'lc-unhas-pwa-v43';
const APP_FILES = ['./','./index.html','./admin.html','./instalar.html','./manifest.webmanifest','./manifest-painel.webmanifest','./instalar-painel.html','./icon.svg'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key.startsWith('lc-unhas-pwa-') && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request).then(response => {
      if (response && response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      }
      return response;
    }).catch(async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      if (request.mode === 'navigate') {
        return (await caches.match('./index.html')) || Response.error();
      }
      return Response.error();
    })
  );
});
