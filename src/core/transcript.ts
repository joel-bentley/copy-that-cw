// Transcript tracker: turns the recognizer's growing, rewritten and late results into
// "words that are new since the tone ended". Pure: no browser or React imports.
import type { RecognitionResult } from './device';

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
const same = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]/g, '') === b.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Sees every recognizer result for the whole session (so it always knows each result's
 * latest transcript), but only reports new text while a trial is open:
 * - when a trial opens (tone end), each result index's transcript is snapshotted;
 * - a result that grows from its snapshot counts only the added words;
 * - a result that no longer starts with its snapshot was rewritten and counts in full;
 * - a final result for an index that existed at tone end, with no interim result for it
 *   in this trial, is a late leftover and is ignored;
 * - so is a final result, with no interim, that just repeats what was heard last trial;
 * - nothing counts while the trial is closed (the app is making sound);
 * - after a miss, the tracker can listen again for an overturn ("right"), the spoken answer
 *   included. That doesn't change what was heard for the answer.
 */
export class TranscriptTracker {
  private latest = new Map<number, string>();
  private snapshot = new Map<number, string>();
  private interim = new Set<number>();
  private mode: 'closed' | 'trial' | 'overturn' = 'closed';
  private heardThisTrial = '';
  private heardLastTrial = '';

  /** The tone has ended: start counting new words. */
  openTrial(): void {
    this.snapshot = new Map(this.latest);
    this.interim.clear();
    this.heardThisTrial = '';
    this.mode = 'trial';
  }

  /**
   * The trial was a miss: count new words again, to hear an overturn. Results already seen in the
   * trial keep counting from where they were, so "Charlie" growing to "Charlie right" adds "right",
   * even if it arrives as a final result straight away.
   */
  openOverturn(): void {
    this.snapshot = new Map(this.latest);
    this.mode = 'overturn';
  }

  /** Stop listening for an overturn (the window has closed); a no-op otherwise. */
  closeOverturn(): void {
    if (this.mode === 'overturn') this.mode = 'closed';
  }

  /** The latest new text heard for the answer in the current (or just closed) trial; '' if none. */
  get heard(): string {
    return this.heardThisTrial;
  }

  /** The trial is over (or the app is about to make sound): stop counting. */
  closeTrial(): void {
    if (this.mode === 'trial') this.heardLastTrial = this.heardThisTrial;
    this.mode = 'closed';
  }

  /**
   * The recognizer restarted: its new session numbers results from 0 again, so forget the old
   * transcripts. Anything the new session hears is new speech.
   */
  recognizerRestarted(): void {
    this.latest.clear();
    this.snapshot.clear();
    this.interim.clear();
  }

  /** Record a result; returns the text it adds since the tone ended ('' if none or ignored). */
  observe(result: RecognitionResult): string {
    const transcript = result.alternatives[0] ?? '';
    this.latest.set(result.index, transcript);
    if (this.mode === 'closed') return '';

    const sawInterim = this.interim.has(result.index);
    if (!result.isFinal) this.interim.add(result.index);
    if (result.isFinal && !sawInterim && this.snapshot.has(result.index)) return '';

    const now = words(transcript);
    const before = words(this.snapshot.get(result.index) ?? '');
    const grew = before.length <= now.length && before.every((w, k) => same(w, now[k]));
    const fresh = (grew ? now.slice(before.length) : now).join(' ');
    if (!fresh) return '';

    if (result.isFinal && !sawInterim && this.heardLastTrial && same(fresh, this.heardLastTrial)) return '';
    if (this.mode === 'trial') this.heardThisTrial = fresh;
    return fresh;
  }
}
