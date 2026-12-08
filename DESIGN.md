# Design Direction

> Reading this as: a personal developer portfolio and writing site for peers and recruiters, in a warm-stone technical-journal minimalist style, dial **ENERGY 1 / RHYTHM 2 / MOTION 1**.

## Dials

- **ENERGY 1 (Calm):** Quiet editorial restraint. Content (bio, logs, posts, projects) carries the visual weight rather than decorative flourishes.
- **RHYTHM 2 (Consistent with deliberate breaks):** Shared warm-stone canvas and container rhythm, differentiated by content type: prose + listening widget + socials on Home, editorial title rows on Posts, compact categorized timeline entries on Logs, quote-style notes on Guestbook, and full media cards reserved for Projects.
- **MOTION 1 (Hover and state transitions only):** Subtle color/border/underline transitions on interactive controls and Radix dialog/popover open-close animations. No floating loops, bouncing elements, or decorative pulses. All non-essential motion stops under `prefers-reduced-motion: reduce`.

## Color Palette

A single warm-stone neutral scale across Light and Dark themes, paired with **one deliberate accent** (`--brand`) and semantic states only where meaningful:

- **Light Mode (Warm Paper):**
  - Canvas `--background`: `40 18% 97%` (`#f9f8f6`)
  - Surface `--card`: `40 14% 94%` (`#f2f0ee`)
  - Primary Ink `--foreground`: `30 12% 11%` (`#1f1c19`, 15.98:1 on canvas)
  - Secondary Ink `--muted-foreground`: `30 8% 36%` (`#635c54`, 6.20:1 on canvas, 5.79:1 on card)
  - Interactive Border `--input`: `32 9% 50%` (`#8b8074`, 3.64:1 on canvas, 3.40:1 on card)
- **Dark Mode (Warm Charcoal):**
  - Canvas `--background`: `24 10% 7%` (`#141110`)
  - Surface `--card`: `24 9% 11%` (`#1f1c1a`)
  - Primary Ink `--foreground`: `38 14% 94%` (`#f2f0ee`, 16.53:1 on canvas)
  - Secondary Ink `--muted-foreground`: `34 8% 68%` (`#b4aea7`, 8.55:1 on canvas, 7.71:1 on card)
  - Interactive Border `--input`: `30 8% 44%` (`#797067`, 3.87:1 on canvas, 3.49:1 on card)
- **Single Deliberate Accent (`--brand` / `--ring`: Warm Terracotta / Burnt Amber):**
  - Light: `24 76% 38%` (`#ab5217`, 5.01:1 on canvas, 4.68:1 on card)
  - Dark: `28 82% 62%` (`#ee994f`, 8.33:1 on canvas, 7.51:1 on card)
  - Used strictly for active navigation indicator, link hover/underline accents, pinned labels, and keyboard focus rings.
- **Semantic States Only:**
  - Live listening (`--status-live`): `148 56% 28%` light (5.40:1) / `148 58% 58%` dark (8.89:1)
  - Destructive (`--destructive` / `--destructive-text`): `0 72% 45%` light / `0 68% 44%` (fill) & `0 84% 70%` (text) dark.

## Typography

- **Primary Sans (`Geist Sans`):** Headings (`tracking-tight`), body prose, navigation, and form controls. Chosen for crisp screen legibility and geometric balance on a developer site.
- **Metadata Mono (`Geist Mono`):** Structural metadata only: role line, timestamps (`tabular-nums`), category tags, pinned indicators, live footer clock, and inline code. Never used for large decorative headings.

## Identity Motif & Layout Rules

- **Reading measure:** Centered `max-w-2xl` (`lg:max-w-3xl`) single reading column with responsive padding (`py-8 sm:py-14 lg:py-20`).
- **Signature motif:** Hairline `border-border` dividers, monospace metadata rhythm, and the trailing `~` section signature (`Hello ~`, `Find me here ~`, `Logs ~`, `Guestbook ~`, `Projects ~`, `Posts ~`).
- **Icons:** Lucide icons used sparingly as functional UI controls (theme, auth, menu, edit, delete) paired with accessible labels (`aria-label` or visible text), never as decorative feature badges.
- **Glassmorphism & Shadows:** Avoided on static surfaces; elevation relies on surface contrast (`--card` vs `--background`) and crisp borders.
