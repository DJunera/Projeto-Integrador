// Acompanhamento do pedido: status, pagamento por Pix e rastreio.
// O endereço da página leva o código secreto do pedido depois do "#" (não é enviado ao servidor do site).
(function () {
  const { esc, moeda, dataHora } = window.fmt;
  const alvo = document.querySelector('#conteudo');
  const ETAPAS = [['novo', 'Aguardando Pix'], ['confirmado', 'Pago'], ['enviado', 'Enviado'], ['entregue', 'Entregue']];
  const ajuda = numero => `https://wa.me/${window.CONFIG.whatsapp}?text=${encodeURIComponent(`Olá! Preciso de ajuda com o pedido nº ${numero}.`)}`;
  const nomeStatus = s => s === 'cancelado' ? 'Cancelado' : ETAPAS.find(e => e[0] === s)?.[1] || s;
  let atual = '', desenhado = '';
  let cobranca = null, cobradoEm = 0; // resposta do Mercado Pago para o pedido aberto

  // Código "copia e cola" do Pix (padrão EMV do Banco Central), já com o valor do pedido.
  function codigoPix(pix, valor, numero) {
    const campo = (id, v) => id + String(v.length).padStart(2, '0') + v;
    const simples = (t, max) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 ]/g, '').trim().toUpperCase().slice(0, max);
    const texto = campo('00', '01') + campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', pix.chave.trim())) +
      campo('52', '0000') + campo('53', '986') + campo('54', Number(valor).toFixed(2)) + campo('58', 'BR') +
      campo('59', simples(pix.nome, 25) || 'RECEBEDOR') + campo('60', simples(pix.cidade, 15) || 'BRASILIA') +
      campo('62', campo('05', `PEDIDO${numero}`)) + '6304';
    let crc = 0xFFFF;
    for (const b of new TextEncoder().encode(texto)) {
      crc ^= b << 8;
      for (let i = 0; i < 8; i++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xFFFF;
    }
    return texto + crc.toString(16).toUpperCase().padStart(4, '0');
  }

  function pagamento(p) {
    if (p.status !== 'novo') return '';
    if (cobranca?.modo === 'conferir') {
      return `<section class="caixa"><h2>Pagamento em conferência</h2>
        <p>Recebemos um pagamento com valor diferente do pedido. Não pague de novo: fale com a gente pelo WhatsApp.</p></section>`;
    }
    const automatico = cobranca?.modo === 'automatico';
    if (!automatico && !p.pix) {
      return `<section class="caixa"><h2>Pagamento</h2>
        <p>Recebemos seu pedido. Os dados do Pix aparecerão nesta página em breve.</p></section>`;
    }
    const codigo = automatico ? cobranca.codigo : codigoPix(p.pix, p.total, p.numero);
    const qr = qrcode(0, 'M'); qr.addData(codigo); qr.make();
    return `<section class="caixa"><h2>Pague ${moeda(p.total)} com Pix</h2>
      <div class="qr" role="img" aria-label="QR Code do Pix">${qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true })}</div>
      <label class="so-leitor" for="copia">Código Pix copia e cola</label>
      <textarea id="copia" class="copia" rows="3" readonly>${esc(codigo)}</textarea>
      <button class="botao" type="button" data-copiar="#copia">Copiar código Pix</button>
      <p class="nota">${automatico ? 'O pagamento é confirmado automaticamente. Depois de pagar, aguarde nesta página: o status muda sozinho.'
        : `Recebedor: ${esc(p.pix.nome || 'confira no app do banco')}. Conferimos o pagamento manualmente e atualizamos o status aqui.`}</p></section>`;
  }

  function desenhar(p) {
    const posicao = ETAPAS.findIndex(e => e[0] === p.status);
    const html = `<h1>Pedido nº ${p.numero}</h1>
      ${p.status === 'cancelado' ? '<p class="erro">Este pedido foi cancelado.</p>' : `<ol class="etapas">${ETAPAS.map(([, nome], i) =>
        `<li class="${i <= posicao ? 'feita' : ''}" ${i === posicao ? 'aria-current="step"' : ''}>${nome}</li>`).join('')}</ol>`}
      ${pagamento(p)}
      ${p.rastreio ? `<section class="caixa"><h2>Rastreio</h2><p>Código: <strong>${esc(p.rastreio)}</strong></p>
        <button class="botao claro" type="button" data-copiar-texto="${esc(p.rastreio)}">Copiar código</button>
        <a href="https://rastreamento.correios.com.br/app/index.php" target="_blank" rel="noopener">Abrir rastreamento dos Correios</a></section>` : ''}
      <section class="caixa"><h2>Resumo</h2>
        ${p.itens.map(i => `<p class="soma"><span>${i.quantidade}x ${esc(i.nome)}${i.variacao ? ` (${esc(i.variacao)})` : ''}</span><span>${moeda(i.preco_unitario * i.quantidade)}</span></p>`).join('')}
        <p class="soma"><span>Frete ${esc(p.frete_servico)}, até ${window.fmt.dias(p.frete_prazo)} após a postagem</span><span>${moeda(p.frete_valor)}</span></p>
        <p class="total"><span>Total</span><span>${moeda(p.total)}</span></p>
        <p class="nota">Feito em ${dataHora(p.criado_em)}. Entrega em ${esc(p.cidade)}, ${esc(p.uf)}.</p></section>
      <p>Guarde o link desta página para acompanhar o pedido. Quem tem o link consegue ver este resumo.</p>
      <div class="categorias"><button type="button" data-copiar-link>Copiar link do pedido</button></div>
      <p>Algum problema? <a href="${ajuda(p.numero)}" target="_blank" rel="noopener">Peça ajuda pelo WhatsApp</a>. <a href="pedido.html">Ver meus pedidos</a></p>`;
    if (html !== desenhado) { alvo.innerHTML = html; desenhado = html; }
  }

  async function mostrarPedido(id, silencioso) {
    try {
      let p = await window.api.consultarPedido(id);
      if (atual !== id) return;
      // Pede a cobrança ao abrir e confere a cada minuto, caso o aviso do Mercado Pago atrase.
      if (p?.status === 'novo' && Date.now() - cobradoEm > 60000) {
        cobradoEm = Date.now();
        try {
          const resposta = await window.api.cobrarPix(id);
          if (atual !== id) return;
          cobranca = resposta;
          if (cobranca.modo === 'encerrado') p = await window.api.consultarPedido(id);
        } catch (e) { console.warn('Pix automático indisponível:', e.message); } // segue com a chave Pix da loja
        if (atual !== id) return;
      }
      if (p) return desenhar(p);
      alvo.innerHTML = '<h1>Pedido não encontrado</h1><p>Confira se o link está completo.</p><p><a href="pedido.html">Ver meus pedidos</a></p>';
    } catch (e) {
      if (!silencioso && atual === id) alvo.innerHTML = `<h1>Não foi possível abrir o pedido</h1><p class="erro">${esc(e.message)}</p>`;
    }
  }

  async function mostrarLista() {
    const salvos = window.armazenamento.ler('cds-meus-pedidos', []);
    const ids = (Array.isArray(salvos) ? salvos : []).filter(i => typeof i === 'string');
    const lista = await Promise.all(ids.map(id => window.api.consultarPedido(id).then(p => p && { ...p, id }).catch(() => 'erro')));
    if (atual) return;
    const achados = lista.filter(p => p && p !== 'erro');
    alvo.innerHTML = `<h1>Meus pedidos</h1>
      ${lista.includes('erro') ? '<p class="erro">Alguns pedidos não puderam ser carregados. Recarregue a página para tentar de novo.</p>' : ''}
      ${achados.length ? `<ul class="lista-pedidos">${achados.map(p => `<li><a href="#${esc(p.id)}"><strong>Pedido nº ${p.numero}</strong>
        <span>${dataHora(p.criado_em)}</span><span>${moeda(p.total)}</span><strong>${esc(nomeStatus(p.status))}</strong></a></li>`).join('')}</ul>
        <p class="nota">Aqui aparecem os pedidos feitos neste navegador. Em outro aparelho, use o link do pedido.</p>`
        : '<p>Nenhum pedido foi feito neste navegador.</p><p><a class="botao" href="index.html#produtos">Ver produtos</a></p>'}`;
  }

  function abrir() {
    const codigo = location.hash.slice(1);
    atual = /^[0-9a-f-]{36}$/i.test(codigo) ? codigo : '';
    desenhado = ''; cobranca = null; cobradoEm = 0;
    alvo.innerHTML = '<p role="status">Carregando...</p>';
    if (atual) mostrarPedido(atual); else mostrarLista();
  }

  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-copiar],[data-copiar-texto],[data-copiar-link]');
    if (!b) return;
    const campo = b.dataset.copiar && document.querySelector(b.dataset.copiar);
    try {
      await navigator.clipboard.writeText(campo ? campo.value : b.dataset.copiarTexto || location.href);
      b.textContent = 'Copiado';
    } catch { if (campo) campo.select(); b.textContent = campo ? 'Selecionado: use Ctrl+C' : 'Não foi possível copiar'; }
  });
  addEventListener('hashchange', abrir);
  setInterval(() => { if (atual && !document.hidden) mostrarPedido(atual, true); }, 10000);
  abrir();
})();
