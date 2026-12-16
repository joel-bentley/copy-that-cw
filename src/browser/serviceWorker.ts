/** The parts of navigator.serviceWorker this uses. */
interface Container {
  register(url: string, options?: RegistrationOptions): Promise<{ update(): Promise<unknown> }>;
}
type VisibilitySource = Pick<Document, 'visibilityState'> & {
  addEventListener: (type: 'visibilitychange', listener: () => void) => void;
};

/**
 * Registers the build's service worker (see pwa/serviceWorker.ts), which caches the app for
 * instant launches. A new deploy is fetched when found and used from the next launch on.
 * An installed iPhone app usually resumes rather than reloads, so it also checks for a
 * new deploy whenever it comes back to the foreground.
 */
export async function registerServiceWorker(
  base: string,
  container: Container | undefined = navigator.serviceWorker,
  doc: VisibilitySource = document,
): Promise<void> {
  if (!container) return;
  const registration = await container.register(`${base}sw.js`, { scope: base, updateViaCache: 'none' });
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible') registration.update().catch(() => {});
  });
}
