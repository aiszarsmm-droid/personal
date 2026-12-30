import fs from 'node:fs';
import { HttpError } from './auth';

export async function renderPdf(url: string): Promise<Buffer> {
  const { chromium } = await import('playwright-core');
  const exe = [process.env.CHROMIUM_PATH, '/usr/bin/chromium', '/usr/bin/google-chrome', '/opt/pw-browsers/chromium', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && fs.existsSync(p));
  const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] }).catch(() => { throw new HttpError(501, 'На сервере нет браузера для PDF. Откройте отчёт и нажмите «Печать» → «Сохранить как PDF».'); });
  try {
    const p = await browser.newPage({ viewport: { width: 710, height: 1000 } });
    await p.goto(url, { waitUntil: 'networkidle', timeout: 45000 });
    await p.waitForSelector('[data-report-ready]', { timeout: 20000 });
    return Buffer.from(await p.pdf({ format: 'A4', printBackground: true, margin: { top: '12mm', bottom: '12mm', left: '11mm', right: '11mm' } }));
  } finally { await browser.close(); }
}
