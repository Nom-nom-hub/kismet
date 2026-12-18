# ADR-0004: Frontend stack and design system — React 19 + Vite 8 + Tailwind 4 + `@kismet/ui`

- Status: Accepted
- Date: 2026-12-18
- Phase: 1

## Context

Kismet's member app and public site are one browser app; the admin console is a separate app
that must not share member sessions or be reachable from the member UI. The product is
video-first, dark-first and premium; it must feel like a real social product, not a template.
The directive asks for a reusable design system and a live style guide.

## Decision

- **React 19 + Vite 8 + TypeScript 5.9**, Tailwind CSS 4 via `@tailwindcss/vite`.
- **Design tokens** are CSS custom properties in `packages/ui/src/styles/kismet.css`, mapped
  to Tailwind theme variables with `@theme inline`; components use Tailwind utilities and
  semantic token classes (for example `bg-ink-900`, `text-cream-200`, `text-ember-500`).
  Raw hex values are not allowed in app code.
- **`@kismet/ui`** holds tokens, font imports (`@fontsource-variable` Fraunces, Instrument Sans,
  JetBrains Mono), and accessible components built on native elements (plus Radix Dialog/Menu
  only where focus management and portals matter). Components forward refs, accept `className`,
  and are shown on the `/styleguide` route in the web app.
- **Icons** are small inline SVGs (lucide-react) at a single stroke weight; no icon font.
- **Admin** is a separate Vite app with `base: '/admin/'`, served by its own static server or
  behind the proxy; it will have its own auth and a deliberately denser, operational visual
  language that still uses `@kismet/ui` tokens.
- Fonts are self-hosted; no external requests at runtime. No CSS framework beyond Tailwind;
  no component library that would impose its own visual identity.
- State/data fetching will stay close to React (context for toasts/auth, plain fetch wrapper
  `lib/api.ts`) until a feature proves a router or query library is needed.
- Browser support: evergreen desktop and mobile; visual and keyboard accessibility are part
  of the component definition of done.

## Alternatives considered

- **Next.js**: SSR adds hosting and auth complexity for a mostly authenticated, realtime app;
  Vite SPA + static files behind Caddy is simpler and fast.
- **shadcn/ui / MUI / Chakra**: shadcn's look is widely recognisable and would dilute a
  distinct brand; MUI/Chakra impose their own token and class systems. Building on Radix
  primitives with our own tokens gives originality plus accessibility.
- **CSS-in-JS**: runtime cost and SSR complexity; Tailwind 4 tokens are faster and static.

## Consequences

- Distinct, coherent look; one place to change the brand.
- Radix dependencies are limited to primitives (dialog, menu, toast infrastructure is ours).
- SPA means social previews/SEO for public pages need static meta tags (present in
  `index.html`) and would need prerendering later if marketing pages grow.
- `/styleguide` is a dev-facing living catalogue and must be updated whenever a component is
  added or changed.
