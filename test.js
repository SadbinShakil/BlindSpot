const puppeteer = require('puppeteer');
(async () => {
  try {
    const browser = await puppeteer.launch({headless: 'new', args: ['--use-fake-ui-for-media-stream', '--disable-gpu']});
    const page = await browser.newPage();
    page.on('console', msg => console.log('PAGE LOG:', msg.text()));
    page.on('pageerror', error => console.log('PAGE ERROR:', error.message));
    await page.goto('http://localhost:3000');
    await page.waitForSelector('#startBtn');
    await page.click('#startBtn');
    await new Promise(r => setTimeout(r, 2000));
    const pillText = await page.$eval('#pill', el => el.textContent);
    console.log('Pill Text:', pillText);
    await browser.close();
  } catch (e) {
    console.error(e);
  }
})();
