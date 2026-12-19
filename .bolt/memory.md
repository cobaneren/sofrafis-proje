# Project memory

## Product intent & audience

- SofraFiş: Turkish food-tracking app (meals, nutrition, calendar/planning, AI Chef chat, reports/analytics, profile/settings).
- Mobile-first (Android/iOS) but must remain usable on tablet/desktop.
- Backend: Firebase (Google sign-in, Firestore sync) — real integrations, must not be replaced or mocked.

## Brand personality & voice

- Premium, warm, food-tech feel; tactile and soft rather than flat or corporate.
- Playful but restrained: elegant micro-interactions, no exaggerated motion, no emoji as UI icons.

## Visual design & UX direction

- Design identity: "Liquid Glass Kitchen" — token-driven system in CSS custom properties; all screens consume shared tokens/classes, so restyling propagates app-wide.
- Light theme: warm ivory canvas, soft lavender/peach pastels. Dark theme: deep midnight navy with violet/blue reflections. Shared coral accent (buttons, charts, water, macros, budget), replacing a previous flat blue.
- Ambient decorative aurora layer (fixed, blurred pastel gradients) behind glass surfaces so backdrop blur has content to diffuse.
- Four-intensity glass material system: Glass Regular (nav/key controls), Glass Thin, Glass Clear (overlays on rich backgrounds), Glass Solid (data-heavy cards, sheets — stronger readability). Fallbacks for missing `backdrop-filter`; avoid blur overuse on mobile for performance.
- Glossy jelly button system: pill geometry, gradient bodies, top gloss highlight, inner reflection, soft colored shadows, spring press compression (subtle, not bouncy). Variants: primary, secondary glass, accent gradient, soft icon, FAB, destructive, compact. States: hover, press (scale), active, visible focus ring, disabled, loading.
- Floating glass bottom nav dock on mobile: translucent, rounded, specular edges, luminous coral active pill, comfortable touch targets, safe-area insets. Preserve all existing routes/tabs.
- BottomSheet/modal styling: glass-solid surfaces, hairline borders, dimensional close button, smooth entry/exit transitions, accessible focus management.
- Typography: strong hierarchy, comfortable body, clear numeric styling, mobile-readable. Icons: lucide-react consistently (already in use); no mixed icon styles.
- Motion: transform/opacity only where possible; respect `prefers-reduced-motion`.

## Decisions, constraints & rationale

- Stack: React 19, Vite, Tailwind 4, Motion, lucide-react, Firebase. App is a large single-file `App` orchestrating tabs (Overview, AI Chef, Calendar/Reports, Profile) plus sheets/modals; heavily token-driven.
- Redesign implemented at the design-system layer (tokens + shared primitives like BottomSheet) rather than per-screen rewrites — preserves business logic, routes, Firebase auth/collections, env variables.
- Strict preservation rules apply: no feature removal, no schema/Firestore changes, no auth changes, no new dependencies without justification, no hardcoded credentials.
- Typecheck and production build both pass. Dependency install required relaxed peer-dependency checking (package conflict); app unaffected.

## Open questions & assumptions

- Full-screen visual verification is pending: user should reload preview and check light/dark toggle in Profile.
- Reduced-motion, responsive behavior, and cross-screen consistency have been addressed at token level but not yet fully verified on device.
- One token fix was applied mid-implementation (duplicate line in dark theme block); worth watching for visual anomalies in dark mode.