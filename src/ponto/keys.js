// A mesma origem compartilha a chave com o Caminho. Aqui só há gestão local.
function pointApiSettings() {
  modal(
    'Chave do Google',
    '<p><b>As alterações valem para os dois aplicativos</b> neste perfil do navegador.</p>' +
      '<p>O Tempo no Caminho pode usar a chave para mapas, rotas e previsão do Google. Essas consultas podem gerar cobranças.</p>' +
      '<p id="point-key-status" role="status"></p>' +
      '<label for="point-gkey"><b>Chave de API do Google</b></label>' +
      '<input id="point-gkey" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" ' +
      'style="width:100%;min-height:44px;margin-top:6px;border:1px solid var(--sub);border-radius:10px;padding:8px">' +
      '<button type="button" class="primary" id="point-key-save"></button>' +
      '<button type="button" class="link" id="point-key-remove" hidden>Remover a chave</button>' +
      '<p>O Tempo no Ponto salva a chave sem testá-la. O Open-Meteo, o WeatherNext 3 via Open-Meteo e o mapa do OpenStreetMap dispensam a chave.</p>' +
      '<p><small>Use apenas em um aparelho de confiança. Restrinja a chave no Google Cloud ao site e às APIs que utiliza.</small></p>'
  );
  const key = 'tnc-gkey', input = $('point-gkey'), status = $('point-key-status');
  const save = $('point-key-save'), remove = $('point-key-remove'), {signal} = dialogController;
  let current;
  function read() {
    try { return localStorage.getItem(key) || ''; }
    catch { return null; }
  }
  function show(message = '') {
    current = read();
    input.value = '';
    input.disabled = save.disabled = current === null;
    remove.hidden = !current;
    save.textContent = current ? 'Substituir a chave' : 'Salvar a chave';
    input.placeholder = current ? 'Cole a nova chave' : 'Cole a chave';
    status.textContent = current === null
      ? 'Armazenamento indisponível. Confira as permissões deste navegador.'
      : message + (current ? 'Chave salva neste navegador.' : 'Nenhuma chave salva neste navegador.');
  }
  function changedElsewhere() {
    if (read() === current) return false;
    show('A chave mudou em outra aba. ');
    return true;
  }
  function change(clear) {
    if (changedElsewhere() || current === null) return;
    const next = clear ? '' : input.value.trim();
    if (!clear && (!next || /\s/.test(next))) {
      status.textContent = 'Cole a chave inteira, sem espaços.';
      input.focus();
      return;
    }
    if (next === current) return show('A chave é a mesma. ');
    const action = clear ? 'Remover a chave dos dois aplicativos neste navegador? A chave continuará existindo no Google Cloud.'
      : (current ? 'Substituir' : 'Salvar') + ' a chave para os dois aplicativos neste navegador? O uso no Tempo no Caminho pode gerar cobranças.';
    if (!window.confirm(action) || changedElsewhere()) return;
    try {
      // Invalide a sessão antiga antes de avisar o Caminho pelo evento storage.
      localStorage.removeItem('tnc-gmap-v1');
      if (next) localStorage.setItem(key, next);
      else localStorage.removeItem(key);
      if (read() === next) return show(clear ? 'Chave removida. ' : '');
    } catch {}
    show('Não foi possível alterar a chave. Verifique o armazenamento. ');
  }
  show();
  save.onclick = () => change(false);
  remove.onclick = () => change(true);
  input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) change(false); };
  window.addEventListener('storage', e => {
    if (e.key === key || e.key === null) changedElsewhere();
  }, {signal});
  window.addEventListener('pageshow', changedElsewhere, {signal});
  signal.addEventListener('abort', () => {
    input.value = '';
    current = null;
  }, {once:true});
}
