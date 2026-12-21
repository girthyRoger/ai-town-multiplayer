// The address of a built art file (public/assets/tiny/, npm run art), with this page build's
// version on it.
//
// The art files keep their names from one build to the next while their contents change (a taller
// tile atlas, a new row on the character sheets), and a browser or the CDN in front of the page
// may keep a copy for hours whatever the web server says. The page's code is never stale (its
// file name is a content hash), so without a version a returning viewer runs new code on old
// images: frames that do not fit the image, and most of the town not drawn. Every art file the
// page loads goes through here.
declare const __ART_VERSION__: string;

export function artUrl(url: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}v=${__ART_VERSION__}`;
}
