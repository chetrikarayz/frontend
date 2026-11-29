/**
 * Browser notification helpers for the load-balancing advisor.
 *
 * NOTE: these are local browser notifications (delivered while the admin panel
 * is open, and visible even if the tab is in the background). True server push
 * that arrives with the app fully closed requires a push subscription and VAPID
 * keys on the backend - see docs/load-balancing-advisor.md.
 */

const SERVICE_WORKER_URL = "/sw.js";
const CLICK_URL = "/admin/phase-swappers";

let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return Promise.resolve(null);
  }
  if (!registrationPromise) {
    registrationPromise = navigator.serviceWorker
      .register(SERVICE_WORKER_URL)
      .catch(() => null);
  }
  return registrationPromise;
}

export function notificationsSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

export function getNotificationPermission(): NotificationPermission | "unsupported" {
  if (!notificationsSupported()) return "unsupported";
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<
  NotificationPermission | "unsupported"
> {
  if (!notificationsSupported()) return "unsupported";
  if (Notification.permission !== "default") return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export interface PhaseAlert {
  title: string;
  body: string;
  /** Collapses repeat alerts for the same suggestion. */
  tag?: string;
}

export async function showPhaseAlert(alert: PhaseAlert): Promise<boolean> {
  if (!notificationsSupported() || Notification.permission !== "granted") {
    return false;
  }

  const options: NotificationOptions = {
    body: alert.body,
    icon: "/logo.png",
    tag: alert.tag,
    data: { url: CLICK_URL },
  };

  try {
    const registration = await registerServiceWorker();
    if (registration) {
      await registration.showNotification(alert.title, options);
      return true;
    }
  } catch {
    // Fall through to the plain Notification API.
  }

  try {
    new Notification(alert.title, options);
    return true;
  } catch {
    return false;
  }
}
