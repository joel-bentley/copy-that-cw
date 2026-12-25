// The Stats screen's Confusions list: which character the learner said for which.
import type { Confusion } from '../core/confusions';
import { confusionLine } from './confusionLine';

export function Confusions({ confusions }: { confusions: Confusion[] }) {
  return (
    <section className="panel-section confusions">
      <h2>CONFUSIONS</h2>
      {confusions.length === 0 ? (
        <p className="note">No confusions yet.</p>
      ) : (
        <ul className="confusion-list">
          {confusions.map((c) => (
            <li key={`${c.played} ${c.said}`}>{confusionLine(c)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
