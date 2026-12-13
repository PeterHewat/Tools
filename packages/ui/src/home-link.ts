/**
 * "‹ Tools" in an app's header goes back when the page before it is the index, so the index
 * comes back as it was left: scrolled to the card that was opened, from the browser's own
 * history. Followed as a link instead, it would open at the top. From anywhere else (the app
 * opened from a bookmark, a new tab, or another app) it is a plain link.
 *
 * The page before is the Navigation API's previous entry where there is one. Without it, the
 * referrer stands in, decided once at load: only for a fresh navigation (not a reload or a
 * return through history) in a tab that already had an entry, which is then the page that
 * linked here. A new tab opened from the index has the index as referrer but nothing to go back
 * to, so it gets the plain link, as does a page that has added a history entry of its own since
 * (a hash change). A click with a modifier key, or one another handler took, is left to the
 * browser. Inlined in each app's head by `headTags`, so every app gets it without calling it.
 */
export const HOME_LINK_SCRIPT = `(function(){var t=performance.getEntriesByType&&performance.getEntriesByType("navigation")[0],r=t&&t.type==="navigate"&&history.length>1?document.referrer:"";function off(){r=""}addEventListener("hashchange",off);addEventListener("popstate",off);document.addEventListener("click",function(e){var a=e.target instanceof Element&&e.target.closest("a.ui-home");if(!a||e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;var n=window.navigation,p=r;if(n&&n.currentEntry){var b=n.entries()[n.currentEntry.index-1];p=b&&b.url||""}if(p&&p.split("#")[0]===a.href){e.preventDefault();history.back()}})})();`;
