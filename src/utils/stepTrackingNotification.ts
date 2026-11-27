const TRACKING_NOTIFICATION_TAG = 'afzyfit-step-tracking';

let fallbackNotification: Notification | null = null;

export async function showStepTrackingNotification(): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;

  try {
    let permission = Notification.permission;
    if (permission === 'default') {
      permission = await Notification.requestPermission();
    }
    if (permission !== 'granted') return false;

    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification('Step tracking is active', {
        body: 'AfzyFit will keep counting while you move between app pages. Tap to return.',
        icon: '/afzyfit-icon.svg',
        badge: '/afzyfit-icon.svg',
        tag: TRACKING_NOTIFICATION_TAG,
        requireInteraction: true,
        data: { url: '/' },
      });
    } else {
      fallbackNotification?.close();
      fallbackNotification = new Notification('Step tracking is active', {
        body: 'AfzyFit will keep counting while you move between app pages. Tap to return.',
        icon: '/afzyfit-icon.svg',
        tag: TRACKING_NOTIFICATION_TAG,
        requireInteraction: true,
      });
    }

    return true;
  } catch {
    return false;
  }
}

export async function closeStepTrackingNotification(): Promise<void> {
  fallbackNotification?.close();
  fallbackNotification = null;

  if (!('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const notifications = await registration?.getNotifications({ tag: TRACKING_NOTIFICATION_TAG });
    notifications?.forEach((notification) => notification.close());
  } catch {
    // Notification cleanup is best-effort; stopping the pedometer does not depend on it.
  }
}
