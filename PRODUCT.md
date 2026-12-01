# CEMS Travel

<!-- impeccable:product-schema 1 -->

## Platform
web — existing Vue 3, TypeScript, Vite, Pinia, Vue Router and Element Plus application.

## Users
CEMS exchange students organizing individual or group travel in Europe. Broader access for European travelers is a later product stage.

## Product Purpose
Discover prepared destination material, turn useful ideas into editable travel plans, coordinate with companions, execute trips and keep expenses and memories together.

## Operating Context
The discovery map shows Europe only. The first prepared editorial topics are Barcelona, Switzerland and Vienna. Switzerland is a country topic covering Lucerne, Interlaken and Lauterbrunnen, not a promise of complete Swiss coverage. Highlights require a prepared guide and route; arbitrary location counts do not qualify a destination.

## Brand Commitments
Confirmed name: CEMS Travel. On 2026-10-15 the user selected prototype B, Dispatch / 旅行杂志, and explicitly requested its integration into the real website. Its original C-and-compass logo, deep navy, muted gold, ivory paper, self-hosted DM Sans, Chinese typography, destination photography and horizontal navigation are the approved visual direction. The prototype is the visual reference, not a source of live people, weather, prices or financial records. Preserve a coherent editorial travel character rather than generic AI styling.

## Capabilities and Constraints
Existing account, group, schedule, plan generation, booking, expense and trip-execution handlers remain in use. Guests can create and resume browser-local travel drafts. Public guides are platform editorial starter references based on existing project destination material and explicitly authored route frameworks. They are not verified CEMS classmate posts. No classmate sharing backend or content-access policy is created by the visual integration. Currency calculations, permissions, auth providers and database schema are unchanged.

## Product Principles
- Prepared content drives Europe map highlights.
- Explain source and scope; do not invent users, endorsements, prices or live travel facts.
- Preserve existing user data and functional flows while replacing the old visual identity.
- Use meaningful responsive layouts, readable Chinese copy and keyboard-accessible controls.
- Dates and bookings remain traveler decisions; starter routes are inspiration, not confirmed itineraries.

## Evidence on Hand
Current product baseline: specs/website-v2/SPEC.md. Approved visual reference: client/prototypes/cems-ui, variant B. Production entry: client/src/App.vue. Theme source: client/src/styles/main.css. Original assets and provenance: client/public/brand. Existing auth, group, itinerary and ledger stores own production data. The public website changes are local source and build changes; external publication is a separate operation.
