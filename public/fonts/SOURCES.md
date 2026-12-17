# Self-hosted interface fonts

Downloaded on 17 December 2026 using Impeccable 4.13.16 `font-fetch` from Google Fonts. The application serves these WOFF2 files from its own origin; visitors do not contact Google Fonts.

- **Gelasio**: https://github.com/SorkinType/Gelasio and https://fonts.google.com/specimen/Gelasio. Metrics-compatible with Georgia, preserving the existing serif heading character. License: [SIL Open Font License 1.1](gelasio/OFL.txt).
- **Arimo**: https://fonts.google.com/specimen/Arimo and https://github.com/google/fonts/tree/main/ofl/arimo. Metrics-compatible with Arial, preserving the existing sans-serif interface density. License: [SIL Open Font License 1.1](arimo/OFL.txt).

The previously declared Zodiak and Work Sans were not loaded by the application, so the reviewed Windows previews rendered with Georgia and Arial. These self-hosted substitutes intentionally preserve that appearance instead of introducing the unused declared faces. Local installed fonts are not preferred over the bundled faces.

Both families include normal and italic variable fonts with weights 400–700, split into Latin and Latin Extended subsets. The latter covers Croatian letters such as Č, Ć, Đ, Š and Ž. CSS registers regular (400) and bold (700) faces from each shared file so the existing 500/550/600/650 requests resolve like the previous Georgia/Arial pairing, rather than introducing newly available intermediate weights. Each subset/style is downloaded once even when both weights are used. CSS uses `font-display: swap` and Georgia/Arial fallbacks. Only the normal Latin body font is preloaded; other subsets/styles load when used. Scripts beyond the provided subsets may use system fallbacks.

The original license files are retained beside the fonts. No font files were modified.
