/** Extension popup controller. */
import browser from 'webextension-polyfill';

document.querySelector('#go-to-options').addEventListener('click', async () => {
  try {
    await browser.runtime.openOptionsPage();
  } catch {
    window.open(browser.runtime.getURL('options.html'));
  }
});
