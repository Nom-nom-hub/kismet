/**
 * Single source of truth for brand strings that appear in code, metadata and API responses.
 * Visual tokens live in @kismet/ui (packages/ui/src/styles/kismet.css) and brand/BRAND.md.
 */
export const BRAND = {
  name: 'Kismet',
  wordmark: 'kismet',
  tagline: 'Meet someone new. Stay for the people.',
  shortDescription:
    'A browser-based social video network for spontaneous conversations and the communities you keep.',
  themeColor: '#0a0910',
  backgroundColor: '#0a0910',
} as const;
