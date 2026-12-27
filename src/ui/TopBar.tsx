/** The bar fixed at the top of Stats and Settings: iOS layout (back on the left, centred title) in the app's own look. */
export function TopBar({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <header className="top-bar">
      <button className="top-bar-back" aria-label="Back" onClick={onBack}>
        <svg viewBox="0 0 12 20" aria-hidden="true">
          <path d="M10 2 L2 10 L10 18" />
        </svg>
      </button>
      <h1>{title}</h1>
    </header>
  );
}
