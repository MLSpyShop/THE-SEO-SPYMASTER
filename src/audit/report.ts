import { chromium } from 'playwright-core';
import { findChromiumExecutable } from './auditor.ts';
import { buildHtmlReport } from './htmlReport.ts';

export { buildHtmlReport };

export async function generatePdfFromHtml(htmlContent: string, outputPdfPath: string): Promise<void> {
  const executablePath = findChromiumExecutable();
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const page = await browser.newPage();
    await page.setContent(htmlContent, { waitUntil: 'load' });
    await page.pdf({
      path: outputPdfPath,
      format: 'Letter',
      printBackground: true,
      margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
    });
  } finally {
    await browser.close();
  }
}
