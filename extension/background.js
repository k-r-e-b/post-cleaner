// Service worker: only job is the countdown badge on the extension icon.
// Content scripts can't touch chrome.action, so content.js sends the text here.
// The badge is set per tab, so it only shows on the x.com tab that's running.

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type !== 'badge' || !sender.tab) return;
  const tabId = sender.tab.id;
  chrome.action.setBadgeText({ tabId, text: msg.text || '' });
  if (msg.color) chrome.action.setBadgeBackgroundColor({ tabId, color: msg.color });
});
