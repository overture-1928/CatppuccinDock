import { createStore } from 'zustand/vanilla';
import { appUrl } from './navigation.js';
import { isCodeServerProxy, retireProxyPwa } from './pwaPolicy.js';
const proxy = isCodeServerProxy(appUrl());
export const installState = createStore(() => ({
  pending: null, busy: false, proxy, secure: window.isSecureContext,
  installed: !proxy && (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true),
}));
let started = false;
export function initializePwa() {
  if (started) return;
  started = true;
  const icon = document.createElement('link'); icon.rel = 'icon'; icon.href = appUrl('app-icons/icon-192.png'); document.head.append(icon);
  if (proxy) {
    void retireProxyPwa(navigator.serviceWorker, window.caches, appUrl());
    return;
  }
  const manifest = document.createElement('link'); manifest.rel = 'manifest'; manifest.crossOrigin = 'use-credentials'; manifest.href = appUrl('manifest.webmanifest'); document.head.append(manifest);
  const apple = document.createElement('link'); apple.rel = 'apple-touch-icon'; apple.href = appUrl('app-icons/icon-192.png'); document.head.append(apple);
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installState.setState({ pending: event }); });
  window.addEventListener('appinstalled', () => { installState.setState({ installed: true, pending: null }); });
  if (window.isSecureContext && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register(appUrl('sw.js'),{scope:appUrl(),updateViaCache:'none'}).catch(() => {});
  }
}
export async function install() {
  const { pending, busy } = installState.getState();
  if (!pending || busy) return;
  installState.setState({ busy: true, pending: null });
  try {
    await pending.prompt();
    const choice = await pending.userChoice;
    if (choice.outcome === 'accepted') installState.setState({ installed: true });
  } catch { /* Browser menus remain available when a prompt expires or is blocked. */ }
  finally { installState.setState({ busy: false }); }
}
