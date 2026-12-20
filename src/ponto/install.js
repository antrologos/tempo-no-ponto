/* A janela do WebAPK antigo pode capturar qualquer link dentro do projeto,
   inclusive um intent dirigido ao próprio Chrome. Não navegar para o mapa
   para instalar. A página de instalação e seu manifesto não estão na lista
   de URLs interceptadas pelo antigo cache do Ponto. */
const PointInstall = (() => {
  const standalone = matchMedia('(display-mode: standalone)');
  const android = navigator.userAgentData?.platform === 'Android' || /Android/i.test(navigator.userAgent);
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const icon = new URLSearchParams(location.search).get('app') === 'ponto';
  const link = new URL(android ? 'android.html' : 'instalar.html', location.href).href;
  const browser = ios ? 'Safari' : android ? 'Chrome' : 'Chrome ou o Edge';
  const byId = id => document.getElementById(id);
  let offered, installed = false, onChange = () => {};
  function isApp(){
    return installed || navigator.standalone === true || (standalone.matches && (!android || icon));
  }
  function update(confirmed = false){
    const go = byId('install-now');
    if(go) {
      go.hidden = !offered || installed;
      byId('manual-install').hidden = !!offered || (installed && !byId('dialog'));
    }
    onChange(confirmed === true);
  }
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    offered = event;
    update();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    offered = null;
    update(true);
  });
  standalone.addEventListener?.('change', update);

  // O convite nativo é de uso único e deve ser acionado pelo próprio toque.
  async function prompt(){
    const event = offered;
    offered = null;
    update();
    try {
      const result = await event.prompt();
      return (result || await event.userChoice)?.outcome;
    } catch { return 'failed'; }
  }
  function render(container, action){
    const embedded = android && (standalone.matches || /; wv\)/i.test(navigator.userAgent));
    const steps = ios
      ? 'No <b>Safari</b>, toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.'
      : android
        ? 'No menu <b>⋮ do Chrome</b>, escolha <b>Adicionar à tela inicial</b> e depois <b>Instalar</b>. A opção também pode se chamar <b>Instalar aplicativo</b>.'
        : 'No Chrome ou no Edge, procure a opção de instalar na barra de endereços ou no menu do navegador.';
    const help = embedded
      ? '<p>Para instalar o Tempo no Ponto, abra o endereço em uma nova guia do Chrome.</p>'
      : '<p>' + steps + '</p>';
    container.innerHTML =
      '<button class="primary" id="install-now" hidden>Instalar agora</button>' +
      '<div id="manual-install">' + help +
      (embedded ? '' : '<p><b>Não vê a barra de endereços?</b> Siga estes passos.</p>') +
      '<button id="copy-install" class="' + (embedded ? 'primary' : '') + '">Copiar link de instalação</button>' +
      '<p id="copy-status" role="status"></p>' +
      '<ol class="install-steps"><li>Abra o <b>' + browser + '</b>' +
      (android || ios ? ' pelo ícone no celular.' : '.') + '</li>' +
      '<li>Cole o link na barra de uma <b>nova guia</b> e toque em <b>Ir</b>.</li>' +
      '<li>' + (embedded ? steps : 'Use a opção de instalar indicada acima.') + '</li></ol>' +
      '<div id="install-link" tabindex="0"></div></div>';
    const address = byId('install-link'), status = byId('copy-status'), copy = byId('copy-install');
    address.textContent = link;
    byId('install-now').onclick = action;
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(link);
        copy.textContent = 'Link copiado ✓';
        status.textContent = 'Agora abra o ' + browser + ' pelo ícone e cole o link em uma nova guia.';
      } catch {
        if(!address.isConnected) return;
        copy.textContent = 'Copiar link de instalação';
        address.focus();
        window.getSelection()?.selectAllChildren(address);
        status.textContent = 'Selecione o endereço abaixo e escolha Copiar.';
      }
    };
    update();
  }
  return { render, prompt, isApp, canPrompt:() => !!offered,
    listen(fn){ onChange = fn; update(); } };
})();
