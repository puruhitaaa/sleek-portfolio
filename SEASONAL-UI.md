# Seasonal illustrations for Baiq’s portfolio

## Recommendation

Create a small illustrated postage stamp beside the profile. Give every occasion its own composition, with the same paper edge, ink weight and date lettering. Draw original SVG artwork and animate individual groups with CSS. Add Canvas 2D only if snow extends into the page margins.

This needs no paid editor, asset subscription, calendar service, animation library or new backend. Budget time for illustration, testing and an annual calendar review. Judge the artwork at its final size with motion disabled first.

## Where it belongs

The [design guide](DESIGN.md) sets a warm paper and charcoal palette, Geist typography, restrained motion and a centered reading measure. The [shared layout](src/app/%28app%29/layout.tsx) already has floating chat. The [homepage](src/app/%28app%29/page.tsx) has listening activity and social links. Give the illustration a place in the [header](src/components/shared/Header.tsx) so the reading column stays clear.

- **Every day.** Keep avatar, name and role together. Give the name slightly more weight, keep the role readable and simplify desktop navigation to a hairline and its active underline. Retain the mobile menu, theme control and visible keyboard focus. Keep the trailing tilde on section titles.
- **Wide screens.** Try a 112 × 64 px landscape illustration at the right of the profile row. The [profile editor](src/components/shared/HeaderProfile.tsx) uses that space for admin controls, so let editing take priority. Put the occasion name in real HTML and allow it to wrap independently of the drawing.
- **Small screens.** Switch to a 40 px close-up with a label. At 320 px or large text sizes, stack the label below the profile or omit the drawing. Disable margin effects.
- **Reading pages.** Use only the still stamp on post details. Keep illustrations out of forms, menus and dialogs. Preserve link and focus colors.

## First two scenes

**Natal · 25 Desember.** A warm window, a paper star, a fir sprig and a snowy sill. On light paper use blue-gray shadows to make white flakes visible. On charcoal let the amber light define the window. Start with 12 flakes in two depth planes, each following a slightly different drift. Let the last few settle on the sill within four seconds. Keep the lit window and snowcap visible. Offer “Keep snowing” for continuous snowfall and “Stop snow” while it runs. Try 20–25 December inclusive as an editorial window. Keep the actual holiday date in the caption.

**Hari Kebangkitan Nasional · 20 Mei.** Draw an open schoolbook with fine engraved page edges, a red-and-white bookmark and 1908 printed in the margin. A line of amber sunlight crosses the pages once over 1.5 seconds. At phone size simplify the page lines and retain the bookmark. The education motif connects to the students who founded Budi Utomo. See the historical reference below.

## Free options compared

| Approach | Library JS, gzip | Best use and trade-off |
|---|---:|---|
| [SVG](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/svg) with [transforms](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/transform) | None | Crisp typography-free illustrations, cut paper and a few moving parts. Simplify small-screen geometry by hand. |
| [Canvas 2D](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas) | None | Many independent flakes. Requires drawing, sizing and stopping the animation yourself. |
| [tsParticles snow](https://github.com/tsparticles/presets/tree/main/presets/snow) 4.6.0 | 29.5 KiB | Fast preset to try if the site accumulates several particle effects. Still needs custom boundaries and art direction. |
| [Lottie Web](https://github.com/airbnb/lottie-web) 5.13.0 | 47.9 KiB light, 77.0 KiB full | Useful for an existing authored timeline. Test the actual export in the selected player. Animation files add bytes separately. |
| [PixiJS](https://github.com/pixijs/pixijs) 8.24.0 | 279.7 KiB | Consider for interactive scenes with many sprites. A small header gives little reason to initialize a GPU renderer. |
| [Rive](https://rive.app/pricing) | Untested | Free exports include a splash screen. Skip it for an unbranded experience at zero cost. |

**Local measurements.** Isolated temporary directory, Bun 1.4.4, browser target, minified single entry per option, gzip level 9. Retained imports by assigning them to a browser global. Snow used the engine singleton and loadSnowPreset, both 4.6.0. Lottie used the default and build/player/lottie_light.js entries separately. Pixi used Application and Sprite from the root package. Compressed sizes were 30,181, 49,019, 78,885 and 286,420 bytes respectively. These measure library imports only. They exclude artwork, application code and framework chunk sharing. They do not measure frame rate or predict the final Next.js build.

**Asset workflow.** Draw original paths in [Inkscape](https://inkscape.org/), keep editable masters outside the public folder, then optimize copies with [SVGO](https://github.com/svg/svgo). Preserve the viewBox and animation targets. Prefix gradient and mask IDs per instance. Check the still at 1× and 2×. Keep source and license records for any third-party artwork. A player’s license does not establish rights to a downloaded illustration.

## Indonesian calendar and seasonal motifs

**20 May 2027 needs two entries.** Hari Kebangkitan Nasional (Harkitnas) is an annual commemoration on 20 May. In 2027 the public holiday on that date is Waisak. Show both names on separate lines and let visitors open each illustration independently. [Monumen Pers Nasional](https://mpn.komdigi.go.id/index.php/mengenang-budi-utomo-sebagai-ide-kebangkitan-nasional-2/) · [2027 joint ministerial decree, pp. 4–5](https://data-jdih.menpan.go.id/dokumen/2026skb002.pdf#page=4)

The dates below follow the 2027 calendar. The artwork suggestions draw on the linked cultural references.

| Occasion | 2027 date | Suggested widget detail |
|---|---|---|
| Imlek | 6 February | Hang one red lantern from a corner, echoing [Kemenag’s Imlek decorations](https://khonghucu.kemenag.go.id/berita/semarak-tahun-baru-imlek-2575-kongzili-di-kantor-kementerian-agama-UaKrM). |
| Nyepi | 8 March | Use a still, silent night sky in keeping with [Catur Brata Penyepian](https://kemenag.go.id/video/selamat-hari-raya-nyepi-tahun-baru-saka-1944-lhdoh). |
| Idulfitri | 10–11 March | Pair woven ketupat with “Mohon maaf lahir dan batin”, drawing on [the tradition of asking forgiveness](https://jateng.kemenag.go.id/filosofi-lebaran-indentik-dengan-ketupat/). |
| Harkitnas | 20 May every year | An open book with a red-and-white bookmark recalls [the students and education campaign behind Budi Utomo](https://mpn.komdigi.go.id/index.php/mengenang-budi-utomo-sebagai-ide-kebangkitan-nasional-2/). |
| Waisak | 20 May | Float a single lotus on still water, drawing on [Buddhist lotus symbolism](https://bimasbuddha.kemenag.go.id/buka-pameran-sutra-bunga-teratai-caliadi-ajak-persatuan-maknai-bunga-teratai-berita-510.html). |
| Natal | 25 December every year | Give a fir sprig a few warm lights, a reference to [the meaning of Christmas tree lights](https://bimaskatolik.kemenag.go.id/index.php/glosarium/istilah/pohon-natal). |

**Scheduling.** Keep collective leave (*cuti bersama*) separate from holiday greetings. In 2027, 24 December is collective leave, 25 December is Natal and 26 December is Isra Mikraj. Store a separate record for each occurrence, since Isra Mikraj also falls on 5 January that year. Refresh movable dates from each year’s decree. [Education Ministry copy, pp. 4–5](https://bbpmpjateng.kemendikdasmen.go.id/ppid/wp-content/uploads/2026/09/SKB-Libur-Nasional-dan-Cuti-Bersama-Tahun-2027.pdf#page=4)

For Ramadan, Idulfitri and Iduladha, allow date corrections following Kemenag’s official determinations of the starts of Ramadan, Syawal and Zulhijah. [Religious Affairs Regulation 1/2026](https://jdih.kemenag.go.id/regulation-download/peraturan-menteri-agama-nomor-1-tahun-2026-tentang-penyelenggaraan-sidang-isbat#page=2)

## Implementation and checks

1. **Calendar.** Use a versioned local TypeScript file. Store an occurrence ID, kind, official dates, display window, source URL and illustration key. Resolve all matches using [Intl.DateTimeFormat.formatToParts](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat/formatToParts) with Asia/Jakarta as a proposed site-wide default. The [footer clock](src/components/shared/RealtimeClock.tsx) currently uses the visitor’s local time. Recheck after midnight and when a tab resumes. If a year is missing, show verified fixed dates only.
2. **Overlap.** An exact observance takes precedence over a seasonal lead-in. If two exact dates coincide, show both names with a manually selectable still for each. Never alternate automatically. Use 20 May 2027 and 25–26 December 2027 as regression cases. See also the [Education Ministry’s historical guide](https://repositori.kemendikdasmen.go.id/20149/1/buku%20panduan%2017.pdf#page=23).
3. **Loading.** Keep the profile stable on first paint. Use a small client selector and [lazy-load](https://nextjs.org/docs/app/guides/lazy-loading) only the matching scene. Reserve its space within the header or supply the date at initial render with a suitable cache lifetime. No holiday artwork requests on ordinary days.
4. **Motion.** Document the seasonal exception to the current design guide. Respect [existing reduced motion CSS](src/styles/globals.css) and separately prevent JavaScript animation when reduced motion is enabled. Stop immediately if the setting changes. Cancel frames when the scene leaves the viewport or the [tab is hidden](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API). Keep controls keyboard accessible and remember the off choice. [WCAG pause, stop, hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) covers qualifying automatic motion lasting over five seconds.
5. **Snow boundaries.** If the stamp feels too small, try two narrow canvases outside the reading column on desktop. Clear the chat corner. Ignore pointer events, hide decorative layers from assistive technology and keep labels in HTML. Start at 30 fps with pixel ratio capped at 2. Cache the flake shapes and move them using elapsed time. These are tuning targets.
6. **Acceptance.** Preview ordinary, Natal, Harkitnas and overlapping dates at 320, 390, 768 and 1440 px, both themes, 200% zoom, signed in and out. Check [4.5:1 contrast for normal text](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), keyboard navigation, reduced motion, chat and admin editing. Compare a production build with and without effects on a phone. Check for layout shifts, excess frame time and animation work after stopping. Aim for under 10 KiB compressed per still and under 5 KiB for custom motion code, then measure.

Start with the two still illustrations in both themes. Add the short animation once the artwork reads clearly. Only add margin snow if the reading and performance checks still pass.
