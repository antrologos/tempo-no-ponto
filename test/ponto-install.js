// Emula a janela do Caminho, o navegador e o ícone próprio, sem acionar o SO.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.PONTO_DOCS || path.join(__dirname, '../docs');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest')));
const installManifest = JSON.parse(fs.readFileSync(path.join(root, 'instalar.webmanifest')));
assert.deepEqual(installManifest, manifest);
const url = 'https://antrologos.github.io/tempo-no-ponto/';
const start = new URL(manifest.start_url, url);
const androidLink = url + 'android.html';
// O id é relativo à origem, diferentemente de scope e start_url.
assert.equal(new URL(manifest.id, start.origin).href, url);
assert.equal(new URL(manifest.scope, url).href, url);
assert.equal(start.pathname, new URL(url).pathname);
assert.equal(start.searchParams.get('app'), 'ponto');

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ||
      (!fs.existsSync(chromium.executablePath()) ? '/usr/bin/chromium' : undefined)
  });
  const errors = [];
  async function open(standalone, target, ua = 'Android 14') {
    const file = new URL(target).pathname.split('/').pop();
    const installer = ['instalar.html', 'android.html'].includes(file);
    const page = await browser.newPage({
      viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true,
      userAgent: 'Mozilla/5.0 (' + ua + ')', serviceWorkers: 'block'
    });
    page.setDefaultTimeout(16000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((isApp) => {
      const match = window.matchMedia;
      window.matchMedia = (query) => query === '(display-mode: standalone)'
        ? { matches: isApp } : match.call(window, query);
      Object.defineProperty(navigator, 'clipboard', { value: {
        async writeText(value) {
          if (window.deny) throw new Error('Sem permissão');
          window.copied = value;
        }
      } });
      window.prompts = 0;
      window.offer = (outcome) => {
        const event = new Event('beforeinstallprompt', { cancelable: true });
        event.prompt = async () => {
          window.prompts++;
          if (!outcome) throw new Error('Convite expirado');
          return { outcome };
        };
        return !window.dispatchEvent(event);
      };
    }, standalone);
    await page.route('**/*', (route) => {
      const requestURL = route.request().url();
      if (installer && !requestURL.startsWith(url)) errors.push(requestURL);
      if (route.request().isNavigationRequest())
        return route.fulfill({ path: path.join(root, installer ? file : 'index.html'),
          contentType: 'text/html;charset=utf-8' });
      if (requestURL === url + 'icon-192.png')
        return route.fulfill({ path: path.join(root, 'icon-192.png'), contentType: 'image/png' });
      if (requestURL === url + 'instalar.webmanifest')
        return route.fulfill({ json: installManifest, contentType: 'application/manifest+json' });
      if (requestURL === url + 'manifest.webmanifest')
        return route.fulfill({ json: manifest, contentType: 'application/manifest+json' });
      return route.abort();
    });
    await page.goto(target);
    await page.evaluate(() => document.fonts.ready);
    return page;
  }
  try {
    const p = await open(true, url + 'index.html?from=chat#-22.1,-43.2');
    await p.tap('#install');
    assert.match(await p.innerText('#content'), /Tempo no Ponto/);
    assert.equal(await p.locator('[href^="intent:"], #open-chrome').count(), 0);
    assert.ok(await p.isVisible('#copy-install.primary'));
    assert.match(await p.innerText('#content'), /nova guia/);
    assert.equal(await p.innerText('#install-link'), androidLink);
    assert.ok(await p.evaluate(() => ['header', '#dialog'].every((s) => {
      const el = document.querySelector(s);
      return el.scrollWidth <= el.clientWidth + 1;
    })));
    if (process.env.PONTO_SHOTS) await p.screenshot({ path: process.env.PONTO_SHOTS + '/install.png' });
    await p.tap('#copy-install');
    assert.equal(await p.evaluate(() => window.copied), androidLink);
    assert.match(await p.innerText('#copy-install'), /Link copiado/);
    assert.match(await p.innerText('#copy-status'), /nova guia/);
    await p.evaluate(() => { window.deny = true; });
    await p.tap('#copy-install');
    assert.equal(await p.evaluate(() => window.getSelection().toString()), androidLink);
    assert.match(await p.innerText('#copy-status'), /Selecione/);

    const app = await open(true, start.href);
    assert.ok(await app.isHidden('#install'));
    await app.tap('#intro');
    await app.getByText('Instalação e link do aplicativo').tap();
    assert.equal(await app.innerText('#install-link'), androidLink);

    const web = await open(false, url);
    const cdp = await web.context().newCDPSession(web);
    const parsed = await cdp.send('Page.getAppManifest');
    assert.deepEqual(parsed.errors, []);
    assert.equal(parsed.manifest.scope, url);
    assert.equal(parsed.manifest.startUrl, start.href);
    assert.equal((await cdp.send('Page.getAppId')).appId, url);
    await cdp.detach();
    await web.tap('#install');
    assert.ok(await web.isHidden('#install-now'));
    assert.ok(await web.evaluate(() => offer('dismissed')));
    await web.tap('#install-now');
    assert.match(await web.textContent('#msg'), /cancelada/);
    await web.tap('#install');
    assert.equal(await web.evaluate(() => window.prompts), 1);
    await web.tap('#close');
    await web.evaluate(() => offer(null));
    await web.tap('#install');
    assert.ok(await web.isVisible('#copy-install'));
    assert.equal(await web.locator('[href^="intent:"], #open-chrome').count(), 0);
    await web.tap('#close');
    await web.evaluate(() => offer('accepted'));
    await web.tap('#intro');
    await web.getByText('Instalar este aplicativo').tap();
    assert.equal(await web.evaluate(() => window.prompts), 3);
    await web.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    assert.ok(await web.isHidden('#install'));
    assert.match(await web.textContent('#msg'), /confirmada/);

    const ios = await open(false, url, 'iPhone');
    await ios.tap('#install');
    assert.match(await ios.innerText('#content'), /Safari.*Compartilhar/);
    assert.equal(await ios.locator('#open-chrome').count(), 0);

    // O link de instalação contorna o HTML e o manifesto em cache do Ponto antigo.
    const direct = await open(true, url + 'instalar.html?from=chat#-22.1,-43.2');
    const protocol = await direct.context().newCDPSession(direct);
    const installPage = await protocol.send('Page.getAppManifest');
    assert.deepEqual(installPage.errors, []);
    assert.equal(installPage.url, url + 'instalar.webmanifest');
    assert.equal(installPage.manifest.id, url);
    await protocol.detach();
    assert.equal(await direct.locator('[href^="intent:"], #open-chrome').count(), 0);
    assert.equal(await direct.evaluate(() => document.querySelector('#open-app').href), url);
    assert.ok(await direct.evaluate(() => document.body.scrollWidth <= innerWidth));
    if (process.env.PONTO_SHOTS) await direct.screenshot({ path: process.env.PONTO_SHOTS + '/direct.png' });
    await direct.tap('#copy-install');
    assert.equal(await direct.evaluate(() => window.copied), androidLink);
    // Colar no Chrome leva ao instalador, mesmo se o Android já entregou o
    // primeiro link ao Caminho. Não transferir localização ou parâmetros.
    const chrome = await open(false, await direct.evaluate(() => window.copied));
    assert.equal(chrome.url(), androidLink);
    assert.equal(await chrome.locator('#map, [href^="intent:"]').count(), 0);
    assert.match(await chrome.innerText('#manual-install'), /menu ⋮ do Chrome.*Adicionar à tela inicial/);
    assert.ok(await chrome.evaluate(() => document.body.scrollWidth <= innerWidth));
    if (process.env.PONTO_SHOTS) await chrome.screenshot({ path: process.env.PONTO_SHOTS + '/chrome.png' });
    await chrome.evaluate(() => offer(null));
    assert.ok(await chrome.isHidden('#manual-install'));
    await chrome.tap('#install-now');
    assert.ok(await chrome.isVisible('#manual-install'));
    assert.match(await chrome.innerText('#status'), /menu/);
    assert.ok(await direct.evaluate(() => offer('dismissed')));
    await direct.tap('#install-now');
    assert.match(await direct.innerText('#status'), /cancelada/);
    await direct.evaluate(() => offer('accepted'));
    await direct.tap('#install-now');
    assert.equal(await direct.evaluate(() => window.prompts), 2);
    await direct.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    assert.match(await direct.innerText('#status'), /confirmada/);
    assert.ok(await direct.isHidden('#install-now'));
    assert.deepEqual(errors, []);
    console.log('OK · Ponto, Android em janela do Caminho, link limpo, convite nativo, ícone e iOS.');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
