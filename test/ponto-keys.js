/* Ponto e Caminho em caminhos independentes da mesma origem. Chaves fictícias. */
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const fs = require('node:fs'), path = require('node:path');
const html = path.join(process.env.PONTO_DOCS || path.join(__dirname, '../docs'), 'index.html');
const site = 'https://antrologos.github.io/tempo-no-ponto/';
const keys = ['A', 'B', 'C'].map(letter => 'AIza' + letter.repeat(35));

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH ||
    (!fs.existsSync(chromium.executablePath()) ? '/usr/bin/chromium' : undefined)});
  try {
    const context = await browser.newContext({viewport:{width:320,height:680}, isMobile:true, hasTouch:true, serviceWorkers:'block'});
    const errors = [], leaks = [];
    await context.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      const payload = [req.url(), req.postData(), JSON.stringify(req.headers())].join(' ');
      if (/googleapis\.com$|google\.com$/.test(url.hostname) || keys.some(k => payload.includes(k))) leaks.push(url.hostname);
      if (req.url() === site) return route.fulfill({path:html, contentType:'text/html;charset=utf-8'});
      if (req.isNavigationRequest()) return route.fulfill({body:'<!doctype html>', contentType:'text/html'});
      return route.abort();
    });
    const point = await context.newPage(), trip = await context.newPage(), other = await context.newPage();
    point.on('pageerror', e => errors.push(e.message));
    await trip.goto(new URL('/tempo-no-caminho/',site).href);
    await other.goto('https://example.org/tempo-no-ponto/');
    await trip.evaluate(() => {
      localStorage.setItem('tnc-guso','contador');
      localStorage.setItem('tnp-pins','[]');
    });
    const keyAt = page => page.evaluate(() => localStorage.getItem('tnc-gkey'));
    const open = async () => {
      await point.click('#intro');
      await point.locator('#content button').filter({hasText:/Chave do Google|Chaves e permissões/}).click();
      await point.waitForSelector('#point-key-status');
    };
    const confirm = async (button, yes) => {
      // O clique pode terminar antes de o diálogo ser aceito e da
      // propagação de localStorage para o processo da outra aba.
      const handle = point.waitForEvent('dialog').then(async dialog => {
        const message = dialog.message();
        if (yes) await dialog.accept();
        else await dialog.dismiss();
        return message;
      });
      const [message] = await Promise.all([handle, point.click(button)]);
      const local = await keyAt(point);
      await trip.waitForFunction(k => localStorage.getItem('tnc-gkey') === k, local, {timeout:3000});
      assert.match(message, /dois aplicativos/);
      assert.ok(keys.every(k => !message.includes(k)));
    };
    await point.goto(site,{waitUntil:'domcontentloaded'});
    await open();
    const input = point.locator('#point-gkey'), save = '#point-key-save', remove = '#point-key-remove';
    const status = point.locator('#point-key-status');
    assert.ok(await point.isHidden(remove));
    assert.equal(await input.getAttribute('type'), 'password');
    assert.ok(await point.locator('#dialog').evaluate(el => el.scrollWidth <= el.clientWidth+1));
    await input.fill('   ');
    await point.click(save);
    assert.match(await status.textContent(), /Cole a chave/);
    await input.fill(' ' + keys[0] + ' ');
    await confirm(save,false);
    assert.equal(await keyAt(trip),null);
    await confirm(save,true);
    assert.equal(await keyAt(trip),keys[0]);
    assert.equal(await keyAt(other),null);
    assert.equal(await input.inputValue(),'');
    assert.ok(await point.isVisible(remove));

    await trip.evaluate(() => localStorage.setItem('tnc-gmap-v1','sessão'));
    await input.fill(keys[0]);
    await point.click(save);
    assert.equal(await trip.evaluate(() => localStorage.getItem('tnc-gmap-v1')),'sessão');
    await input.fill(keys[1]);
    await confirm(save,true);
    assert.equal(await keyAt(trip),keys[1]);
    assert.equal(await trip.evaluate(() => localStorage.getItem('tnc-gmap-v1')),null);
    await input.fill(keys[0]);
    await trip.evaluate(k => localStorage.setItem('tnc-gkey',k),keys[2]);
    await point.waitForFunction(() => document.querySelector('#point-key-status').textContent.includes('outra aba'));
    assert.equal(await input.inputValue(),'');
    const content = await point.locator('#content').innerHTML();
    assert.ok(keys.every(k => !content.includes(k)));
    await confirm(remove,false);
    assert.equal(await keyAt(trip),keys[2]);
    await confirm(remove,true);
    assert.equal(await keyAt(trip),null);
    assert.deepEqual(await trip.evaluate(() => [localStorage.getItem('tnc-guso'),localStorage.getItem('tnp-pins')]),['contador','[]']);

    await trip.evaluate(k => localStorage.setItem('tnc-gkey',k),keys[1]);
    await point.waitForSelector(remove);
    await trip.evaluate(() => localStorage.clear());
    await point.waitForSelector(remove,{state:'hidden'});
    await input.fill(keys[0]);
    await point.click('#close');
    assert.equal(await input.inputValue(),'');
    await open();
    await point.evaluate(() => {
      Storage.prototype.setItem = () => { throw new DOMException('Bloqueado','SecurityError'); };
    });
    await input.fill(keys[2]);
    await confirm(save,true);
    assert.match(await status.textContent(),/Não foi possível alterar/);
    assert.equal(await keyAt(trip),null);
    await point.click('#close');
    await point.evaluate(() => {
      Storage.prototype.getItem = () => { throw new DOMException('Bloqueado','SecurityError'); };
    });
    await open();
    assert.ok(await point.isDisabled(save));
    assert.match(await status.textContent(), /indisponível/);
    assert.deepEqual(leaks,[]);
    assert.deepEqual(errors,[]);
    console.log('OK · Chave compartilhada, autorização de alterações, isolamento, falhas e sincronização entre abas.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
