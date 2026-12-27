// The delay the device adds on each audio route: sound on its way to the ear, and speech on its way
// to the app. Measured in Step 0b (DESIGN.md); why it's fixed per route: docs/adr/0004.
// iOS doesn't report these delays usefully (`outputLatency` is 10 ms on AirPods), and no browser says
// whether a device is Bluetooth, so the route is told from the label of the mic it opened.

export interface RouteDelay {
  /** From Web Audio's 'ended' event to the user hearing the tone end. */
  outputMs: number;
  /** From the user starting to speak to the mic level meter seeing it. */
  inputMs: number;
}

/** Measured on AirPods; used for every Bluetooth headset. */
export const BLUETOOTH: RouteDelay = { outputMs: 40, inputMs: 250 };
/** Measured on the iPhone's speaker and built-in mic; used for everything that isn't Bluetooth. */
export const NOT_BLUETOOTH: RouteDelay = { outputMs: 0, inputMs: 70 };

/** Built-in and wired mics have generic labels ("iPhone Microphone", "Wired headset"). */
const GENERIC_LABEL = /microphone|built-in|internal|speakerphone|earpiece|wired|usb|^default$/i;

/**
 * The delay for a mic label. A Bluetooth headset is labelled with its own name, which can be anything,
 * so any label that isn't a generic one counts as Bluetooth. No label: not Bluetooth.
 */
export function delayForMic(label: string): RouteDelay {
  if (/bluetooth|airpods/i.test(label)) return BLUETOOTH;
  return label.trim() === '' || GENERIC_LABEL.test(label) ? NOT_BLUETOOTH : BLUETOOTH;
}

let current = NOT_BLUETOOTH;

/** Set the route from the label of the mic track just opened (each Play and each resume). */
export function setRouteFromMic(label: string): void {
  current = delayForMic(label);
}

/** The delay on the route in use when the mic was last opened. */
export function routeDelay(): RouteDelay {
  return current;
}
