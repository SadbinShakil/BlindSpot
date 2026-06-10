const puppeteer = require('puppeteer');

(async () => {
  try {
    console.log("Launching browser...");
    const browser = await puppeteer.launch({ headless: 'new', args: ['--use-fake-ui-for-media-stream', '--disable-gpu', '--no-sandbox'] });
    const page = await browser.newPage();
    
    page.on('console', msg => console.log('BROWSER LOG:', msg.text()));
    page.on('pageerror', err => console.log('BROWSER ERROR:', err.message));
    
    console.log("Navigating to localhost:5173...");
    await page.goto('http://localhost:5173', { waitUntil: 'networkidle0', timeout: 10000 });
    
    console.log("Clicking start button...");
    await page.click('button:has-text("Start Eye Tracking")');
    
    await new Promise(r => setTimeout(r, 2000));
    console.log("Wait complete.");
    
    await browser.close();
  } catch (err) {
    console.error("Script failed:", err);
  }
})();
