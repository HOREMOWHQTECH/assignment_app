import { api } from '../api/client.js'

// Browser push subscription backed by the backend /push endpoints.
// Public key comes from VITE_VAPID_PUBLIC_KEY (set in frontend/.env);
// without it web push is simply unavailable (no-op).

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i += 1) outputArray[i] = rawData.charCodeAt(i)
  return outputArray
}

export function webPushSupported() {
  return Boolean(
    import.meta.env.VITE_VAPID_PUBLIC_KEY
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window,
  )
}

export async function subscribeWebPush() {
  if (!webPushSupported()) throw new Error('This browser does not support web notifications, or web push is not configured.')
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Notification permission was not granted.')
  const registration = await navigator.serviceWorker.register(`/sw.js?v=${BUILD_ID}`)
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(import.meta.env.VITE_VAPID_PUBLIC_KEY),
  })
  await api('/push/subscribe', {
    method: 'POST',
    body: {
      platform: 'web',
      subscription: subscription.toJSON(),
      userAgent: navigator.userAgent,
    },
  })
  return subscription
}

export async function unsubscribeWebPush() {
  if (!webPushSupported()) return false
  const registration = await navigator.serviceWorker.getRegistration()
  const subscription = await registration?.pushManager.getSubscription()
  if (subscription) {
    await api('/push/unsubscribe', {
      method: 'DELETE',
      body: { platform: 'web', endpoint: subscription.endpoint },
    }).catch(() => {})
    await subscription.unsubscribe().catch(() => {})
    return true
  }
  return false
}

export async function isWebPushSubscribed() {
  if (!webPushSupported()) return false
  const registration = await navigator.serviceWorker.getRegistration()
  const subscription = await registration?.pushManager.getSubscription()
  return Boolean(subscription)
}
