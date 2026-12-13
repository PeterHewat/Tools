/**
 * The index comes back as it was left, scrolled to the card that was opened, however it is
 * returned to. Two inlined scripts do it.
 *
 * `HOME_LINK_SCRIPT`, in each app's head (`headTags`, so every app gets it without calling it):
 * "‹ Tools" in the header goes back through history to the index when this tab has it open
 * behind the page, rather than opening it again. It need not be the page before: an entry of the
 * app's own (a note opened on a phone) or another app may be in between. That takes the
 * Navigation API; without it, or with no index behind, "‹ Tools" is a plain link. A click with a
 * modifier key, or one another handler took, is left to the browser.
 *
 * `INDEX_SCROLL_SCRIPT`, at the end of the index: for when the index is opened again by a link from
 * an app (that plain link, or the one in Help). The index keeps its scroll for the tab as it is
 * left, and puts it back before its first paint. Typed in the address bar it opens at the top,
 * and the browser itself sees to a reload and to Back.
 */
export const HOME_LINK_SCRIPT = `document.addEventListener("click",function(e){var a=e.target instanceof Element&&e.target.closest("a.ui-home"),n=window.navigation;if(!a||!n||!n.currentEntry||e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;var l=n.entries(),c=n.currentEntry.index,i=c-1;while(i>=0&&(l[i].url||"").split("#")[0]!==a.href)i--;if(i>=0){e.preventDefault();history.go(i-c)}});`;

export const INDEX_SCROLL_SCRIPT = `(function(){var k="tools.home.scroll";try{var t=performance.getEntriesByType("navigation")[0],y=sessionStorage.getItem(k);if(y&&t&&t.type==="navigate"&&document.referrer.indexOf(new URL("./",location.href).href)===0)scrollTo(0,+y)}catch(e){}addEventListener("pagehide",function(){try{sessionStorage.setItem(k,String(scrollY))}catch(e){}})})();`;
