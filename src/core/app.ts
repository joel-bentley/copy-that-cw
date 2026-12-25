// Wires the core together: the session engine and the progress service share the device's storage,
// and reset is only allowed on Home. Pure: no browser or React imports.
import type { Device } from './device';
import { createSessionEngine, type EngineSettings, type SessionEngine } from './engine';
import type { AliasList } from './forms';
import { createProgress, type Progress } from './progress';

export interface Core {
  engine: SessionEngine;
  progress: Progress;
}

export interface CoreOptions {
  device: Device;
  /** Overrides the saved settings (tests). */
  settings?: Partial<EngineSettings>;
  /** The built-in alias list (from code); the learner's saved changes are applied to it. */
  builtInAliases?: AliasList;
}

export function createCore({ device, settings, builtInAliases }: CoreOptions): Core {
  const progress = createProgress({
    storage: device.storage,
    clock: device.clock,
    builtInAliases,
    resetAllowed: () => engine.getView().phase === 'idle',
  });
  const engine: SessionEngine = createSessionEngine({ device, settings, progress });
  return { engine, progress };
}
