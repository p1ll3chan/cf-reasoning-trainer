---
# gstack: design-md-format=spec
name: mycpteam
description: A school or college CP club's own space; printed-poster neo-brutalism with black ink, hard shadows and club colours, calm enough for daily practice.
colors:
  ink: "#111111"
  paper: "#FFFFFF"
  canvas: "#F4F4F0"
  text: "#111111"
  text-muted: "#52525B"
  primary: "#EC4899"
  on-primary: "#111111"
  highlight: "#FBBF24"
  success: "#4ADE80"
  warning: "#FBBF24"
  error: "#EF4444"
  error-text: "#B91C1C"
  role-owner: "#EC4899"
  role-mentor: "#FBBF24"
  role-student: "#4ADE80"
  dark-canvas: "#121212"
  dark-paper: "#1C1C1C"
  dark-ink: "#F4F4F0"
  dark-text-muted: "#A1A1AA"
typography:
  display:
    fontFamily: Bricolage Grotesque
    fontWeight: 800
    fontSize: clamp(2rem, 6vw, 3.5rem)
    letterSpacing: -0.01em
    textTransform: uppercase
  heading:
    fontFamily: Bricolage Grotesque
    fontWeight: 800
    fontSize: clamp(1.5rem, 4vw, 2.25rem)
    textTransform: uppercase
  body:
    fontFamily: Instrument Sans
    fontSize: 1rem
    lineHeight: 1.5
  label:
    fontFamily: Instrument Sans
    fontWeight: 700
    fontSize: 0.8125rem
    letterSpacing: 0.03em
    textTransform: uppercase
  mono:
    fontFamily: JetBrains Mono
    fontSize: 0.875rem
    fontFeature: tnum
rounded:
  none: 0px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  2xl: 48px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.none}"
    borderColor: "{colors.ink}"
    borderWidth: 3px
    boxShadow: 4px 4px 0 #111111
  button-primary-pressed:
    boxShadow: 2px 2px 0 #111111
    transform: translate(2px, 2px)
  button-secondary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.text}"
    rounded: "{rounded.none}"
    borderColor: "{colors.ink}"
    borderWidth: 3px
    boxShadow: 4px 4px 0 #111111
  input:
    backgroundColor: "{colors.paper}"
    borderColor: "{colors.ink}"
    borderWidth: 2px
    rounded: "{rounded.none}"
  card:
    backgroundColor: "{colors.paper}"
    borderColor: "{colors.ink}"
    borderWidth: 3px
    boxShadow: 4px 4px 0 #111111
    rounded: "{rounded.none}"
  card-featured:
    boxShadow: 8px 8px 0 #111111
  page-title:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.canvas}"
    transform: rotate(-1.5deg)
    boxShadow: 6px 6px 0 #EC4899
  nav-link-active:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    boxShadow: 4px 4px 0 #111111
---

# mycpteam

## Overview

**Creative North Star:** A club's own space. Students should open it and think "this is ours": black ink, square corners, offset shadows and club colours, the same language as the club's website, made calm enough for daily practice.

**Product context:** A web app for school and college competitive-programming clubs. Students get daily Codeforces practice, mentors assign problems and follow students, and owners run the club. People use it every day on laptops and phones.

**Mode per surface:**
- **Persuade:** the public site, meaning the front page, About, Contact, Privacy, Terms and sign-in (amended 2026-12-20, U1).
- **Operate:** Dashboard, Today's training, Clubs, Sheets, Settings and Progress.
- **Read:** debriefs and the legal pages' body text.

**Reference sites:** https://icpc-amrita.vercel.app, the club's own site. Its tokens were measured: 2–4px black borders, radius 0, 4px and 8px hard shadows, pink, amber and green accents, and `//` mono subtitles.

**Key characteristics:**
- A tilted black title sticker on every page.
- Black borders with offset shadows, never soft blur.
- Mono `//` subtitles under headings.
- Colour carries meaning: role, solved, today, error.
- A faint λ Σ {} pattern on the page background.

## Colors

**Strategy:** a full palette, taken from the club's site.
- **Ink and paper** carry every surface.
- **Pink** is the club's brand and the primary action.
- **Amber** means today, warning and mentor.
- **Green** means solved, success and student.
- **Red** is used only for errors: `#EF4444` as a fill, `#B91C1C` as text (6.4:1 on paper; the lighter red fails as small text).

Role colours (owner pink, mentor amber, student green) are reserved. Don't use them for decoration, so a roster reads at a glance.

**Text on colour is always ink**, never white. White text on pink fails contrast at small sizes.

**Light or dark:** light by default. Students use it in classrooms, labs and at home in daylight, and the club site is light. Dark mode swaps the surfaces and turns the ink, borders and shadows light, so hierarchy keeps its borders and offsets instead of becoming a plain inversion. The accent colours stay the same, with ink text on them. Large black bands stay black and gain a light border. Members choose Light, Dark or Same as device in Settings.

## Typography

- **Bricolage Grotesque 800, uppercase,** sets page titles and section headings. Its chunky, slightly irregular grotesk reads like a student-printed poster or zine, which suits a club.
- **Instrument Sans 400–700** is body and UI on Operate surfaces. It stays readable in dense tables and forms. It's on the overused-as-display list, which is why it is used only for body text here.
- **JetBrains Mono** sets every number a student compares (ratings, minutes, problem IDs, timers) and the `//` subtitles that echo the club site.

**Loading:** one Google Fonts request, verified 2026-12-14:

`https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,800&family=Instrument+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&display=swap`

**Scale:**

| Element | Size |
|---|---|
| Page title | 32–56px |
| Section heading | 24–36px |
| Card title | 22px |
| Body | 16px |
| Labels | 13px uppercase |
| Mono | 14px |

Headings differ from body by size and face, not by weight alone.

## Layout

- **Structure:** a sidebar on desktop, a top bar with a menu on mobile, and content up to 1200px wide. Pages with the problem and editor side by side (Today and Practice) use the full window, up to 1920px.
- **Grid:** disciplined. Poster energy lives only in the page-title sticker and section heads.
- **Spacing:** a 4px base unit. Sections are 48px apart, cards have 16–24px padding, and fields have 14px gaps.
- **Tables** are preferred to card grids for lists of people and problems.
- **Mobile:** at 375px, tables collapse to two-line rows and no element scrolls sideways.

## Elevation & Depth

- **Depth is a hard offset shadow in ink**, never a blur and never a zero-offset glow.
- **Shadow sizes:**
  - 4px for cards and buttons;
  - 8px for one featured block per page;
  - the pink 6px sticker shadow only on the page title.
- **Pressing** a button moves it 2px into its shadow.

## Shapes

- **Corners:** radius 0 everywhere, including inputs, badges, dialogs and toasts.
- **Border weights:**
  - 3px for cards, buttons and dialogs;
  - 2px for inputs, table rows, badges and nav links.
- **Dashed 2px borders** mark explanatory boxes, such as "Why this problem".

## Components

- **Buttons:**
  - **Primary:** pink with ink text.
  - **Secondary:** paper.
  - **Ghost:** a 2px border with no shadow, for Cancel.
  - **Labels:** uppercase, 13px, weight 700.
  - **Hover:** the background moves one step toward the canvas.
  - **Active:** translate(2px, 2px) with a 2px shadow.
  - **Focus-visible:** a 3px pink outline, offset 3px.
  - **Disabled:** 45% opacity and no shadow.
  - **Tap targets:** at least 44px.
- **Inputs:** paper with a 2px ink border, square, 44px tall; a pink focus outline; error text in red below the field.
- **Cards:** paper, a 3px border and a 4px shadow. Never nest a card inside a card; use a dashed box or a table inside.
- **Badges:** mono, 11px, uppercase, a 2px border, square. Role badges use the role colours; others are paper.
- **League shields:** a flat shield with a 3px ink edge and an ink emblem, one colour per league (`shared/leagues.ts`: bronze #D99A6C, silver #D4D4D8, gold #FDE047, platinum #5EEAD4, diamond #7DD3FC, crown #C4B5FD, champion #FB923C). These colours are only for leagues, and the league is always named in text beside the shield.
- **Alerts:** a 3px border. Green for success, amber for warning, red for error, paper for info. Always ink text, always a sentence that says what happened and what to do.
- **Page title:** a black sticker tilted −1.5° with the pink 6px shadow, followed by a mono `//` subtitle with the page's key numbers.
- **Navigation:** uppercase links with a 2px border. The active link is pink with a shadow. Inside a club the sidebar lists that club's sections instead of the general pages, with "All clubs" first to go back. Pages don't repeat navigation as a row of tabs.
- **Tables:** mono uppercase headers with a 3px rule below them, 2px row rules, and mono numbers.
- **Empty, loading and error states:** an empty state is a dashed-border box with one sentence and one action. Loading uses skeletons with the same borders. Errors use the error alert.

## Public site (Persuade surfaces, added 2026-12-20)

- **Hero:** a full-width ink band with the λ Σ {} pattern drawn in paper at 10% opacity. One brand sticker, one headline, one supporting sentence, one CTA group.
- **Type and width:** display type is at most 4.5rem, even on the hero, and content is at most 1100px wide.
- **The one authored motion:** the hero sticker settles from 0° to −1.5° once on load (400ms, ease-out). It is off under `prefers-reduced-motion`.
- **Big-number tiles:** mono 48–56px numbers (36px at 375px) with a 13px uppercase label. No more than four numbers above the fold.
- **Proof is real or absent:** no invented testimonials, user counts or logos.

## Copy rule: effort yes, promises no

Copy may celebrate effort and evidence: streaks, solves, and skill estimates with how many attempts back them. It never promises a rating outcome ("reach 1600 in 60 days"). Necessary disclaimers live in an (i) tooltip or a footnote, not in paragraphs.

## Do's and Don'ts

- **Do:**
  - keep corners square and borders ink;
  - make every shadow an offset with no blur;
  - put ink text on pink, amber and green;
  - use mono for every rating, minute count, ID and timer;
  - give every page a title sticker and a `//` subtitle with real numbers;
  - keep role colours for roles, and solved and today states.
- **Don't:**
  - tilt anything except the page-title sticker;
  - use white text on colour, gradients, glows, rounded corners or blurred shadows;
  - nest cards, or build a page as a grid of identical cards;
  - show the background pattern inside cards or tables;
  - use emoji as decoration, or icon tiles above headings.

## Motion

- **Approach:** minimal-functional.
- **Easing:** ease-out `cubic-bezier(0.16, 1, 0.3, 1)` to enter and exit; never ease-in on UI.
- **Duration:**
  - 100ms for the button press;
  - 150–250ms for menus and popovers;
  - 250ms for dialogs and toasts.
- **The one authored moment:** the button press into its shadow.
- **Just for fun:** the pixel crew on Home hops, blinks and cheers (user request, 2026-12-27). It plays by itself for everyone, `prefers-reduced-motion` included (user decision), and has a Pause button that is remembered.

## Decisions Log

| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-12-20 | Public site rules and the copy rule | U1 design review (D49, D55, Pass 5): the front page, About and Contact became Persuade surfaces. |
| 2026-12-14 | Added error-text #B91C1C | Found in the app browser check: #EF4444 as small text on paper is about 3.8:1, below AA. |
| 2026-12-14 | Initial design system created | Created by /design-consultation from the club site icpc-amrita.vercel.app (measured tokens) and the goal "it's our club's space". Risks accepted: sticker page titles, role colours, λ Σ {} background. |
