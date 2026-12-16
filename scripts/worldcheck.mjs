// Smoke test for the world build. Usage: npx vite --port 5179 & node scripts/worldcheck.mjs [outDir]
import { chromium } from 'playwright-core'
const out = process.argv[2] ?? '.'
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--use-angle=metal'] })
const errors = []
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } })
  p.on('pageerror', e => errors.push('pageerror ' + e.message))
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ' ' + m.text().slice(0, 160)) })
  await p.goto('http://127.0.0.1:5179/')
  await p.getByText('New Game', { exact: true }).waitFor({ state: 'visible', timeout: 120000 })
  await p.screenshot({ path: out + '/title.png' })
  await p.getByText('New Game', { exact: true }).click()
  await p.waitForTimeout(2500)
  await p.screenshot({ path: out + '/act0.png' })
  const key = async (k, ms = 400) => { await p.keyboard.down(k); await p.waitForTimeout(ms); await p.keyboard.up(k) }
  await p.keyboard.press('F5'); await p.waitForTimeout(2500)
  await key('KeyW', 1200); await p.keyboard.press('Space'); await p.waitForTimeout(500)
  for (let i = 0; i < 3; i++) { await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(220) }
  await p.keyboard.press('F3'); await p.waitForTimeout(1500)
  await p.screenshot({ path: out + '/zone1.png' })
  for (const f of ['F6', 'F7', 'F8']) { await p.keyboard.press(f); await p.waitForTimeout(2500); await p.screenshot({ path: `${out}/${f}.png` }) }
  await p.keyboard.press('KeyI'); await p.waitForTimeout(600); await p.screenshot({ path: out + '/inventory.png' }); await p.keyboard.press('KeyI')
  await p.keyboard.press('Escape'); await p.waitForTimeout(600); await p.screenshot({ path: out + '/pause.png' })
  console.log('fps', (await p.locator('text=/FPS/').first().textContent().catch(() => '?'))?.slice(0, 40))
} finally {
  console.log(errors.length ? errors.join('\n') : 'no console errors')
  await b.close()
}
