# Member phone-browser screenshots

Chromium (Playwright) captures from the self-contained local stack, signed in as the seeded
demo members. The call screenshots use Chromium's fake camera and microphone devices, so the
remote video is Playwright's test pattern — not a real person or physical phone camera.

Run the capture script below to write these five files into this folder. The binary images
are not committed in this pass.

| File                | Viewport | Screen                                                                      |
| ------------------- | -------- | --------------------------------------------------------------------------- |
| `home-390x844.webp` | 390×844  | Signed-in Home: one Start button and the two-item bottom bar                |
| `menu-390x844.webp` | 390×844  | Mobile nav: Menu bottom sheet with secondary pages                          |
| `call-390x844.webp` | 390×844  | Connected call: full-screen remote video, Mute / Next / Camera / End        |
| `call-320x568.webp` | 320×568  | Same call on a small phone                                                  |
| `call-844x390.webp` | 844×390  | Same call in phone landscape                                                |

Captures are taken at device pixel ratio 2 with reduced motion enabled, then downscaled to
1× WebP with `sharp` (already a root dev dependency) to keep the files small.

Regenerate on a machine where Playwright Chromium can launch:

```bash
npx tsx e2e/screenshots-member-mobile.ts
```

The automated phone-viewport flow (Start, Menu, call, Next skip, small-phone and landscape
fit) is `e2e/mobile-flow.spec.ts`. Real-device checks still needed are listed in
[`docs/BROWSER_SUPPORT.md`](../../BROWSER_SUPPORT.md).
