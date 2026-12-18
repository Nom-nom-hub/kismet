# Browser Compatibility Matrix

Status: Phase 10. The production build targets modern evergreen browsers with WebRTC,
ES modules and `fetch`. Kismet is desktop-first for 1:1 video and responsive for messaging,
rooms, events, discovery and settings.

## Supported matrix

| Browser             | Minimum version      | 1:1 video (WebRTC)         | Group video (SFU)                  | Realtime (WebSocket) | Notes                                                                                      |
| ------------------- | -------------------- | -------------------------- | ---------------------------------- | -------------------- | ------------------------------------------------------------------------------------------ |
| Chrome (desktop)    | Last 2 stable (120+) | Supported                  | Supported when LiveKit configured  | Supported            | Primary CI/browser target via Playwright Chromium                                          |
| Edge (desktop)      | Last 2 stable        | Supported                  | Supported when configured          | Supported            | Chromium-based; same engine as Chrome                                                      |
| Firefox (desktop)   | Last 2 stable (120+) | Supported                  | Supported when configured          | Supported            | Verify camera/mic permissions UI; ICE candidate semantics tested by library                |
| Safari (macOS)      | 17+                  | Supported (HTTPS required) | Supported when configured          | Supported            | Requires HTTPS for camera/mic; autoplay needs user gesture; test media devices in Settings |
| Safari (iOS/iPadOS) | 17+                  | Supported (HTTPS required) | Limited (screen share unavailable) | Supported            | Backgrounding pauses media; no `getDisplayMedia`; layout checked at phone width            |
| Chrome (Android)    | Last 2 stable        | Supported (HTTPS required) | Supported when configured          | Supported            | Test with TURN relay on mobile networks                                                    |

Unsupported: Internet Explorer, legacy Edge, browsers without WebRTC/ES2022 support, and
in-app webviews that block camera/microphone access.

## Feature requirements and fallbacks

- **Camera/microphone**: requires HTTPS (or localhost) and user permission. If denied or no
  device exists, the UI shows an honest error state; chat still works where available.
- **1:1 calls**: use WebRTC with STUN/TURN. Production defaults to `ICE_TRANSPORT_POLICY=relay`
  so TURN over TCP/TLS 443 is important on restrictive networks. Calls cannot connect if TURN
  is misconfigured; the UI reports connection failure rather than pretending to connect.
- **Group video**: requires `LIVEKIT_ENABLED=true` with reachable LiveKit URL. Without it the
  room shows "Group video is not configured on this server yet." and the token endpoint
  returns 503 honestly.
- **Screen sharing**: uses `getDisplayMedia` where available (desktop Chromium/Firefox/Safari);
  iOS Safari has no screen sharing support.
- **Realtime**: Socket.IO with WebSocket transport; falls back to HTTP long-polling if
  WebSocket is blocked (proxy must allow both; `Caddyfile.prod` proxies `/socket.io/*`).
- **Reduced motion**: `prefers-reduced-motion: reduce` is honored across the design system
  (animations/transitions reduced to 0.01 ms, smooth scrolling disabled).
- **Keyboard/accessibility**: skip link, semantic landmarks, labelled forms, visible focus
  ring; tested in Playwright (`e2e/a11y-flow.spec.ts`).

## Verification honesty

- **Automated**: Playwright Chromium runs on CI for auth, onboarding, matchmaking/calls
  (fake media devices), messaging, rooms, safety, admin, advanced flows and Phase 10
  accessibility checks. CI is the source of truth for the green count.
- **Not executed in the build sandbox**: Firefox, WebKit/Safari and real mobile devices were
  not run here (Playwright Chromium cannot launch locally in the sandbox and CI installs only
  Chromium). The matrix above is a support target based on web standards and library
  support, not a claim that every cell was tested.
- **Before public launch**: run a manual pass (or add Playwright projects) on Safari macOS/iOS,
  Firefox, Android Chrome over a mobile network with TURN, and test camera/mic permission
  prompts, screen sharing, group video, and prefers-reduced-motion. Record results in this
  document.
