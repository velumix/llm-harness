// highlight.js ships no .d.ts for individual language modules under
// lib/languages/*, so declare their (uniform) shape here. This keeps
// the bundle on a curated language set via lib/core instead of the
// full 190-language build.
declare module "highlight.js/lib/languages/*" {
  import type { LanguageFn } from "highlight.js";
  const language: LanguageFn;
  export default language;
}
