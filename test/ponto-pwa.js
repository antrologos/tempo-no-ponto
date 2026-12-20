/* Testa o instalador publicado e o início offline no caminho real do Pages.
   A verificação de instalabilidade precisa de um perfil comum, fora da janela
   anônima. A opção --install usa exclusivamente um perfil Linux temporário. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const output = process.env.PONTO_DOCS || path.resolve(__dirname, '../docs');
const prefix = '/tempo-no-ponto/';
const types = {
  html: 'text/html; charset=utf-8', js: 'application/javascript', webmanifest: 'application/manifest+json',
  css: 'text/css', png: 'image/png'
};

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const name = pathname.slice(prefix.length) || 'index.html';
  const type = types[path.extname(name).slice(1)];
  const file = path.join(output, name);
  if (!pathname.startsWith(prefix) || name.includes('/') || !type || !fs.existsSync(file))
    return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(file));
});

async function run() {
  const install = process.argv.includes('--install');
  if (install) assert.equal(process.platform, 'linux');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponto-pwa-'));
  let context;
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port + prefix;
    const env = { ...process.env };
    for (const key of ['HOME', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME']) {
      env[key] = path.join(tmp, key);
      fs.mkdirSync(env[key]);
    }
    context = await chromium.launchPersistentContext(path.join(tmp, 'perfil'), {
      env, executablePath: process.env.CHROMIUM_PATH ||
        (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : chromium.executablePath()),
      args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
    });
    await context.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const start = base + '?app=ponto';
    for (const name of ['android.html', 'instalar.html', '']) {
      const response = await page.goto(base + name);
      assert.equal(response.status(), 200);
      await page.waitForFunction(url => navigator.serviceWorker.controller?.scriptURL === url, base + 'sw.js');
      const { manifest, errors } = await cdp.send('Page.getAppManifest');
      assert.deepEqual(errors, []);
      // O Chromium resolve o id a partir da origem. Um id "./" colidiria com outros aplicativos.
      assert.equal((await cdp.send('Page.getAppId')).appId, base);
      assert.equal(manifest.name, 'Tempo no Ponto');
      assert.equal(manifest.startUrl, start);
      assert.equal(manifest.scope, base);
      assert.deepEqual((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors, []);
    }
    if (install) {
      const browser = await context.browser().newBrowserCDPSession();
      const manifestId = base;
      await browser.send('PWA.install', { manifestId, installUrlOrBundleUrl: base + 'android.html' });
      try {
        const { targetId } = await browser.send('PWA.launch', { manifestId });
        assert.ok(targetId);
      } finally {
        await browser.send('PWA.uninstall', { manifestId });
      }
      console.log('OK · instalado, aberto e removido no perfil temporário.');
    }
    await context.setOffline(true);
    const offline = await page.goto(start, { waitUntil: 'domcontentloaded' });
    assert.ok(offline.ok() && offline.fromServiceWorker());
    assert.equal(await page.title(), 'Tempo no Ponto');
    console.log('OK · os dois instaladores e o mapa têm a mesma identidade, com abertura offline.');
  } finally {
    await context?.close();
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
