// Limited-time PFM (Precision for Medicine) theme. To end the campaign, set
// CAMPAIGN_THEME to 'default' (or delete this file's call in main.tsx); no
// component changes are needed. `?theme=default` or `?theme=pfm` previews either
// look without a deploy.
export type ThemeName = 'default' | 'pfm';

export const CAMPAIGN_THEME: ThemeName = 'pfm';

export function activeTheme(): ThemeName {
  if (typeof window === 'undefined') return CAMPAIGN_THEME;
  const requested = new URLSearchParams(window.location.search).get('theme');
  return requested === 'pfm' || requested === 'default' ? requested : CAMPAIGN_THEME;
}

export function applyTheme(theme: ThemeName = activeTheme()) {
  const root = document.documentElement;
  if (theme === 'default') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
  // PDFs print on white paper, so print in the default light theme.
  if (theme !== 'default' && !printHooked) {
    printHooked = true;
    window.addEventListener('beforeprint', () => root.removeAttribute('data-theme'));
    window.addEventListener('afterprint', () => root.setAttribute('data-theme', theme));
  }
}
let printHooked = false;

export const isPfm = () => typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'pfm';
