# Time to recognize without the device's delay, and a 900 ms instant mark

Time to recognize (TTR) ran from Web Audio's `ended` event to the moment the mic level meter saw a voice. That counted the device's delay as the user's time: sound on its way to the ear, and speech on its way to the app. On AirPods it added up to about 0.3 s. The instant mark, 600 ms, had no source, and was almost never reached.

The Step 0b reaction-time test (DESIGN.md) measured the delay on the iPhone. TTR now runs from when the user *hears* the tone end to when they *start speaking*, with these fixed delays taken off:

| Route | Output | Input | Total |
|---|---|---|---|
| Bluetooth (measured on AirPods) | 40 ms | 250 ms | 290 ms |
| Not Bluetooth (measured on the iPhone speaker and built-in mic) | 0 ms | 70 ms | 70 ms |

No browser says whether a device is Bluetooth, so the route is told from the mic track's label. Built-in and wired mics have generic labels ("iPhone Microphone", "Wired headset"). A Bluetooth headset is labelled with its own name, so any other label counts as Bluetooth.

- **The instant mark is 900 ms**: the user's median time to name a character by sight on AirPods (882.5 ms), rounded up to the nearest 50 ms. That rule was fixed before the test ran.
- **The 2 s answer limit (ADR 0003) is judged on the corrected time.** An onset just inside 2 s can reach the app after 2 s, so a silent trial is only called a miss 0.3 s after the limit. The sweep still takes 2 s, and an onset after 2 s is still a miss.
- **Old character stats and session summaries are cleared** (saved-state version 3), because their TTRs include the delay. Settings, alias changes and the "I was right" log are kept.

## Considered options

- **The browser's reported delay plus a fixed input allowance.** `outputLatency` differs by only 8 ms between the two routes, but the measured total differs by 222 ms.
- **A "say go to the beeps" calibration in Settings.** Not needed, since iOS's labels tell the routes apart.
- **A 650 ms instant mark.** The 882.5 ms still contains the AirPods input delay, which corrected TTRs don't. Like for like, sight naming is about 633 ms, so 900 ms is lenient. We kept 900 ms for now, by the rule fixed in advance, and may revisit it.
- **Converting old TTRs by an estimated offset.** The route each one was recorded on wasn't saved.

## Consequences

- The correction lives in the browser adapters (`src/browser/route.ts`). The core knows only the longest an onset can take to be reported (`MAX_ONSET_REPORT_MS`). A slower route would need that raised.
- The AirPods total is an estimate, good to roughly 30–60 ms: the loopback test failed on AirPods, so it comes from comparing reaction times on the two routes.
- Only AirPods and the iPhone's own speaker and mic were measured. Another Bluetooth headset's delay may differ from 290 ms, so its TTRs may read slow or fast.
- The label can mislead. A wired mic with a brand name for a label is taken for Bluetooth, and its TTRs read about 220 ms too fast. Bluetooth headphones used with the phone's own mic get the 70 ms, so their TTRs may read slow.
- The route is read when the mic opens. Switching route during a session takes effect after a pause and resume.
