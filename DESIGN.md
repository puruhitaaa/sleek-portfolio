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

## Seasonal artwork

The profile stamp doubles as the preview menu. The everyday rice terraces, Christmas cabin and Harkitnas schoolbook share the same proportions so switching scenes preserves the reading position. The stamp uses a separate illustration palette. The surrounding controls and text retain the site tokens.

Automatic mode uses Jakarta time. Christmas runs from 20 through 25 December inclusive and Harkitnas appears on 20 May. Open `/?season=christmas`, `/?season=harkitnas` or `/?season=everyday` to force a scene on any date. Choose Automatic to clear the URL override.

Seasonal motion is an exception to the usual motion setting. Decorations appear for less than five seconds in the outer margins, clipped outside the reading column. On narrow screens the decorations scroll away with the profile and stay within the top padding so they never resemble list markers. Select a stamp again to replay both layers, or enable continuous effects for the selected holiday. Manual previews follow in-app navigation. Choose Automatic to restore the calendar.

Imlek lanterns rise, Ramadan stars glint, and Nyepi fireflies drift. Idulfitri palm leaves blow sideways. Harkitnas books unfold, Waisak petals float down, Independence Day ribbons tumble, and Christmas snow falls. The motion preference is saved locally, and reduced motion and post detail pages always use still artwork.

### Indonesian calendar and preview links

Select the stamp and choose a scene to play it again. The menu marks each active occasion. On overlapping days the caption lists both, with Nyepi ahead of Ramadan and Harkitnas ahead of Waisak. The visitor can select either artwork.

| Preview | Artwork and motion |
| --- | --- |
| `/?season=imlek` | Three red lanterns sway at different times. |
| `/?season=ramadan` | Stars shimmer above a crescent moon and mosque. |
| `/?season=nyepi` | Dusk fades once into a quiet temple silhouette. |
| `/?season=idulfitri` | Two woven ketupat bob on their ties. |
| `/?season=waisak` | Ripples spread around a lotus. |
| `/?season=independence` | The red and white flag flutters above pennants on 17 August. |

The original dates were checked against the [2026 decree](https://www2.kemenkopmk.go.id/sites/default/files/pengumuman/2025-09/SKB%20Libur%20Nasional%20dan%20Cuti%20Bersama%20Tahun%202026.pdf#page=3) and [2027 decree](https://data-jdih.menpan.go.id/dokumen/2026skb002.pdf#page=4). Kemenag confirmed [Ramadan 2026](https://dki.kemenag.go.id/berita/pemerintah-tetapkan-1-ramadan-1447-h-jatuh-pada-19-februari-2026-0pIkk) and [Idulfitri 2026](https://dki.kemenag.go.id/berita/pemerintah-tetapkan-1-syawal-1447-h-bertepatan-21-maret-2026-zqvEE). The 8 February start for Ramadan 2027 is a projection from the [BMKG almanac](https://content.bmkg.go.id/wp-content/uploads/Almanak_2027.pdf#page=14). Check the Islamic dates against Kemenag determinations when announced. Previews work every year.

### Calendar refresh

The [scheduled workflow](.github/workflows/seasonal-calendar.yml) runs on the default branch each Monday at 06:17 Jakarta time. It also supports a manual run in GitHub Actions. It checks this year and next in [BMKG's annual almanacs](https://www.bmkg.go.id/tanda-waktu/almanak). The [importer](scripts/calendar/update.py) reads the Hisab column and the Tionghoa, Hindu and Buddhist holiday tables. It expects a text PDF. Layout changes, missing rows, ambiguous dates and implausible months leave that year's last good data intact.

Only a changed [cache](src/components/seasonal/calendar-cache.json) is committed, by a separate job with write access. The normal site build bundles the JSON. Visitors never contact the source. There is no API key or application database dependency. An unavailable current or previously cached almanac fails the workflow. Missing next-year data becomes an error in November. Check failed runs and use overrides if BMKG changes its format. The 2026 decree entry is retained as reviewed historical data.

To reproduce the import locally with uv, run `uv run --with pypdf==7.4.2 python scripts/calendar/update.py`. Append a year to check a single publication. Run `uv run --with pypdf==7.4.2 python -B -m unittest discover -s scripts/calendar` and `bun test src/components/seasonal/calendar.test.ts` to check both layers offline after installing the tools.

### Manual corrections

Use [calendar-overrides.json](src/components/seasonal/calendar-overrides.json) for confirmed Kemenag dates or corrections from a joint ministerial decree. Keep the source in the change description. The importer never writes this file.

- Each year maps holiday IDs (`imlek`, `nyepi`, `waisak`, `ramadan`, `idulfitri`) to arrays of Jakarta start dates in `MM-DD` format. For example, the confirmed 2026 entry includes `"idulfitri": ["03-21"]`.
- Each supplied list replaces only that holiday for the year. Use two dates if it occurs twice, an empty list to disable it, or remove the key to resume automatic dates. An override can supply dates before a PDF is available.
- Idulfitri lasts two days. Ramadan stops before Idulfitri or after 30 days, including across New Year. Fixed holidays and manual previews remain available without an almanac.
