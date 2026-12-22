// Loja: cabeçalho e rodapé compartilhados, vitrine, página de produto, carrinho e pedido.
(function () {
  const { esc, moeda, busca: normalizar } = window.fmt;
  const raiz = document.body.dataset.raiz || '';
  const produtos = window.PRODUTOS.map(p => ({ ...p, disponivel: true }));
  const porId = id => produtos.find(p => p.id === id);
  const foto = nome => raiz + 'img/' + encodeURIComponent(nome);
  const link = p => raiz + 'Produtos/' + encodeURIComponent(p.pagina);
  const $ = s => document.querySelector(s);
  const MAXIMO = 20;

  // ---------- componentes compartilhados ----------
  $('#cabecalho').innerHTML = `
    <header class="topo"><div class="largura">
      <a href="${raiz}index.html"><img src="${raiz}img/Logo.png" width="380" height="221" alt="Clube da Sobrevivência, página inicial"></a>
      <button class="botao-topo abrir-menu" type="button" aria-expanded="false" aria-controls="menu">Menu</button>
      <nav id="menu" aria-label="Principal">
        <a href="${raiz}index.html#produtos">Produtos</a>
        <a href="${raiz}index.html#sobre">Sobre</a>
        <a href="${raiz}index.html#contato">Contato</a>
      </nav>
      <button class="botao-topo" type="button" id="abrir-carrinho">Carrinho (<span id="contador">0</span>)</button>
    </div></header>`;
  $('#rodape').innerHTML = `
    <footer class="rodape"><div class="largura">
      <span>© ${new Date().getFullYear()} Clube da Sobrevivência. Todos os direitos reservados.</span>
      <a href="${raiz}admin.html">Área do administrador</a>
    </div></footer>`;

  const menu = $('#menu'), botaoMenu = $('.abrir-menu');
  function alternarMenu(aberto) {
    menu.classList.toggle('aberto', aberto);
    botaoMenu.setAttribute('aria-expanded', String(aberto));
  }
  botaoMenu.addEventListener('click', () => alternarMenu(!menu.classList.contains('aberto')));
  menu.addEventListener('click', e => { if (e.target.closest('a')) alternarMenu(false); });

  let tempoAviso;
  function avisar(texto) {
    let el = $('.aviso');
    if (!el) {
      el = document.createElement('div');
      el.className = 'aviso'; el.setAttribute('role', 'status');
      document.body.append(el);
    }
    el.hidden = false; el.textContent = texto;
    clearTimeout(tempoAviso);
    tempoAviso = setTimeout(() => { el.hidden = true; }, 3000);
  }

  // ---------- vitrine ----------
  function cartao(p) {
    const acao = !p.disponivel
      ? '<button class="botao" type="button" disabled>Esgotado</button>'
      : p.variacoes
        ? `<a class="botao" href="${link(p)}">Escolher cor</a>`
        : `<button class="botao" type="button" data-adicionar="${p.id}" aria-label="Adicionar ${esc(p.nome)} ao carrinho">Adicionar</button>`;
    return `<article class="cartao">
      <a href="${link(p)}">
        <div class="foto"><img src="${foto(p.imagens[0])}" loading="lazy" alt=""></div>
        <div class="dados"><h3>${esc(p.nome)}</h3><p class="preco">${moeda(p.preco)}</p></div>
      </a>${acao}</article>`;
  }

  let categoria = '';
  function desenharVitrine() {
    const grade = $('#grade');
    if (!grade) return;
    const termo = normalizar($('#busca').value.trim());
    const lista = produtos.filter(p =>
      (!categoria || p.categoria === categoria) && normalizar(p.nome + ' ' + p.descricao).includes(termo));
    grade.innerHTML = lista.map(cartao).join('') ||
      '<p class="vazio">Nenhum produto encontrado. Tente outra palavra ou categoria.</p>';
  }
  if ($('#grade')) {
    $('#categorias').innerHTML = [['', 'Todos'], ...Object.entries(window.CATEGORIAS)]
      .map(([id, nome]) => `<button type="button" data-categoria="${id}" aria-pressed="${id === ''}">${nome}</button>`).join('');
    $('#categorias').addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      categoria = b.dataset.categoria;
      document.querySelectorAll('#categorias button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      desenharVitrine();
    });
    $('#busca').addEventListener('input', desenharVitrine);
  }

  // ---------- página de produto ----------
  let fotoAtual = 0;
  function desenharProduto() {
    const p = porId(document.body.dataset.produto);
    if (!p) return;
    const outros = produtos.filter(x => x.id !== p.id)
      .sort((a, b) => (b.categoria === p.categoria) - (a.categoria === p.categoria)).slice(0, 4);
    $('#conteudo').innerHTML = `
      <a class="voltar" href="${raiz}index.html#produtos">Voltar para os produtos</a>
      <div class="produto">
        <div class="galeria">
          <div class="principal"><img id="foto" src="${foto(p.imagens[fotoAtual])}" alt="${esc(p.nome)}"></div>
          ${p.imagens.length > 1 ? `<div class="miniaturas">${p.imagens.map((n, i) => `
            <button type="button" data-foto="${i}" aria-pressed="${i === fotoAtual}" aria-label="Ver foto ${i + 1} de ${p.imagens.length}">
              <img src="${foto(n)}" alt=""></button>`).join('')}</div>` : ''}
        </div>
        <div>
          <h1>${esc(p.nome)}</h1>
          <p class="preco">${moeda(p.preco)}</p>
          <p>${esc(p.descricao)}</p>
          <div class="compra">
            ${p.variacoes ? `<label>Cor
              <select id="variacao">${p.variacoes.map((v, i) => `<option ${i === fotoAtual ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>` : ''}
            <button class="botao" type="button" data-adicionar="${p.id}" ${p.disponivel ? '' : 'disabled'}>${p.disponivel ? 'Adicionar ao carrinho' : 'Esgotado'}</button>
            <a class="botao claro" target="_blank" rel="noopener" href="${whatsapp(`Olá! Tenho uma dúvida sobre: ${p.nome}.`)}">Tirar dúvida no WhatsApp</a>
          </div>
          ${p.restrito ? '<p class="nota" style="margin-top:18px">Venda somente para maiores de 18 anos.</p>' : ''}
        </div>
      </div>
      <section class="relacionados"><h2>Veja também</h2><div class="grade">${outros.map(cartao).join('')}</div></section>`;
  }
  function trocarFoto(i) {
    const p = porId(document.body.dataset.produto);
    fotoAtual = i;
    $('#foto').src = foto(p.imagens[i]);
    document.querySelectorAll('[data-foto]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.foto) === i)));
    if (p.variacoes) $('#variacao').selectedIndex = i;
  }
  document.addEventListener('change', e => { if (e.target.id === 'variacao') trocarFoto(e.target.selectedIndex); });

  // ---------- carrinho ----------
  const CHAVE = 'cds-carrinho';
  const carregar = () => {
    const salvo = armazenamento.ler(CHAVE, []);
    return (Array.isArray(salvo) ? salvo : []).filter(i => {
      const p = porId(i?.id);
      return p && Number.isInteger(i.qtd) && i.qtd >= 1 && i.qtd <= MAXIMO &&
        (p.variacoes ? p.variacoes.includes(i.variacao) : !i.variacao);
    });
  };
  let itens = carregar();
  let etapa = 'itens';       // itens | dados | pronto
  let idPedido = null;       // o mesmo id é reenviado se a internet falhar, para não duplicar
  let recibo = null;

  const modal = document.createElement('dialog');
  modal.className = 'carrinho';
  modal.setAttribute('aria-label', 'Carrinho');
  document.body.append(modal);

  const contar = () => itens.reduce((s, i) => s + i.qtd, 0);
  const somar = () => itens.reduce((s, i) => s + Math.round(porId(i.id).preco * 100) * i.qtd, 0) / 100;
  const nomeItem = i => porId(i.id).nome + (i.variacao ? ` (${i.variacao})` : '');
  function whatsapp(texto) { return `https://wa.me/${window.CONFIG.whatsapp}?text=${encodeURIComponent(texto)}`; }

  function atualizar() {
    armazenamento.gravar(CHAVE, itens);
    idPedido = null;
    $('#contador').textContent = contar();
  }

  function adicionar(id, variacao) {
    const p = porId(id);
    if (!p.disponivel) return;
    const existente = itens.find(i => i.id === id && i.variacao === variacao);
    if (existente && existente.qtd >= MAXIMO) return avisar(`O limite é de ${MAXIMO} unidades por produto.`);
    if (existente) existente.qtd++;
    else itens.push({ id, variacao, qtd: 1 });
    atualizar();
    avisar(`${p.nome} adicionado ao carrinho.`);
  }

  const topoCarrinho = titulo => `<header><h2>${titulo}</h2><button class="link" type="button" data-fechar>Fechar</button></header>`;

  function desenharCarrinho() {
    let html;
    if (etapa === 'pronto') {
      html = `${topoCarrinho('Pedido registrado')}
        <p>${window.api.online ? `Seu pedido é o <strong>nº ${recibo.numero}</strong>, no valor de` : 'Valor do pedido:'} <strong>${moeda(recibo.total)}</strong>${window.api.online ? '' : '.'}${window.api.online ? ', sem frete.' : ' Frete não incluso.'}</p>
        <p>Falta só um passo: envie a mensagem no WhatsApp para combinarmos o frete e o pagamento.</p>
        <a class="botao" target="_blank" rel="noopener" href="${recibo.link}">Enviar no WhatsApp</a>`;
    } else if (!itens.length) {
      html = `${topoCarrinho('Carrinho')}<p>Seu carrinho está vazio.</p>
        <a class="botao" href="${raiz}index.html#produtos" data-fechar>Ver produtos</a>`;
    } else if (etapa === 'itens') {
      const esgotado = itens.some(i => !porId(i.id).disponivel);
      html = `${topoCarrinho('Carrinho')}
        <ul>${itens.map((i, n) => {
          const p = porId(i.id);
          const imagem = p.imagens[Math.max(0, p.variacoes ? p.variacoes.indexOf(i.variacao) : 0)];
          return `<li><img src="${foto(imagem)}" alt="">
            <div><strong>${esc(nomeItem(i))}</strong>${p.disponivel ? '' : '<span class="erro">Esgotado</span><br>'}
              <span class="qtd" role="group" aria-label="Quantidade de ${esc(nomeItem(i))}">
                <button type="button" data-menos="${n}" aria-label="Diminuir">−</button><span>${i.qtd}</span>
                <button type="button" data-mais="${n}" aria-label="Aumentar" ${i.qtd >= MAXIMO ? 'disabled' : ''}>+</button></span></div>
            <div><strong>${moeda(p.preco * i.qtd)}</strong><button class="link" type="button" data-remover="${n}" aria-label="Remover ${esc(nomeItem(i))}">Remover</button></div></li>`;
        }).join('')}</ul>
        <p class="total"><span>Total</span><span>${moeda(somar())}</span></p>
        <p class="nota">O frete é combinado pelo WhatsApp.</p>
        ${esgotado ? '<p class="erro">Remova os produtos esgotados para continuar.</p>' : ''}
        <button class="botao" type="button" data-continuar ${esgotado ? 'disabled' : ''}>Continuar</button>`;
    } else {
      const restrito = itens.some(i => porId(i.id).restrito);
      html = `${topoCarrinho('Seus dados')}
        <form id="form-pedido">
          <label>Nome<input name="cliente" autocomplete="name" required minlength="2" maxlength="80"></label>
          <label>WhatsApp com DDD<input name="telefone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="(61) 99999-9999" required maxlength="20"></label>
          <label>Bairro e cidade para entrega<input name="local" required minlength="2" maxlength="160"></label>
          <label>Forma de pagamento<select name="pagamento"><option>Pix</option><option>Cartão</option><option>Dinheiro</option></select></label>
          <label>Observação (opcional)<textarea name="observacao" rows="2" maxlength="500"></textarea></label>
          ${restrito ? '<label class="marcar"><input type="checkbox" name="maior" required><span>Tenho 18 anos ou mais (o carrinho contém lâminas).</span></label>' : ''}
          <p class="total"><span>Total</span><span>${moeda(somar())}</span></p>
          <p class="nota">Usamos seus dados apenas para atender este pedido.</p>
          <p class="erro" role="alert" hidden></p>
          <button class="botao" type="submit">Fazer pedido</button>
          <button class="link" type="button" data-voltar>Voltar ao carrinho</button>
        </form>`;
    }
    modal.innerHTML = `<div>${html}</div>`;
  }

  function abrirCarrinho() {
    itens = carregar();      // pode ter mudado em outra aba
    $('#contador').textContent = contar();
    etapa = 'itens';
    desenharCarrinho();
    modal.showModal();
  }
  $('#abrir-carrinho').addEventListener('click', abrirCarrinho);

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-adicionar],[data-foto]');
    if (!b) return;
    if (b.dataset.foto !== undefined) return trocarFoto(Number(b.dataset.foto));
    adicionar(b.dataset.adicionar, b.closest('.compra')?.querySelector('#variacao')?.value || '');
  });

  modal.addEventListener('click', e => {
    if (e.target === modal) return modal.close();
    const b = e.target.closest('button,a');
    if (!b) return;
    const d = b.dataset;
    if ('fechar' in d) return modal.close();
    if ('continuar' in d) etapa = 'dados';
    else if ('voltar' in d) etapa = 'itens';
    else if (d.mais !== undefined) itens[d.mais].qtd++;
    else if (d.menos !== undefined) { if (--itens[d.menos].qtd < 1) itens.splice(d.menos, 1); }
    else if (d.remover !== undefined) itens.splice(d.remover, 1);
    else return;
    const foco = ['mais', 'menos'].find(k => d[k] !== undefined);
    if (foco || d.remover !== undefined) atualizar();
    desenharCarrinho();
    (foco && modal.querySelector(`[data-${foco}="${d[foco]}"]:not(:disabled)`) || modal.querySelector('input, .botao, button'))?.focus();
  });

  function mensagem(dados, numero, total) {
    return [
      `Olá! Quero confirmar meu pedido${numero ? ` nº ${numero}` : ''} no Clube da Sobrevivência:`, '',
      ...itens.map(i => `${i.qtd}x ${nomeItem(i)}`), '',
      `Total: ${moeda(total)} (sem frete)`,
      `Nome: ${dados.cliente}`, `Entrega: ${dados.local}`, `Pagamento: ${dados.pagamento}`,
      ...(dados.observacao ? [`Observação: ${dados.observacao}`] : [])
    ].join('\n');
  }

  modal.addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target, erro = form.querySelector('.erro'), botao = form.querySelector('[type=submit]');
    const f = Object.fromEntries(new FormData(form));
    const dados = {
      cliente: f.cliente.trim(), telefone: f.telefone.replace(/\D/g, ''), local: f.local.trim(),
      pagamento: f.pagamento, observacao: f.observacao.trim(), maiorIdade: f.maior === 'on'
    };
    const falhar = texto => { erro.textContent = texto; erro.hidden = false; };
    erro.hidden = true;
    if (dados.cliente.length < 2 || dados.local.length < 2) return falhar('Preencha seu nome e o local de entrega.');
    if (!/^(\d{10,11}|55\d{10,11})$/.test(dados.telefone)) return falhar('Confira o WhatsApp: use DDD e número, como (61) 99999-9999.');

    botao.disabled = true; botao.textContent = 'Enviando...';
    idPedido ??= window.api.novoId();
    try {
      const r = await window.api.criarPedido({
        id: idPedido, ...dados,
        itens: itens.map(i => ({ produto_id: i.id, variacao: i.variacao, quantidade: i.qtd }))
      });
      recibo = { ...r, link: whatsapp(mensagem(dados, window.api.online ? r.numero : null, r.total)) };
      itens = []; atualizar();
      etapa = 'pronto';
      desenharCarrinho();
      modal.querySelector('.botao').focus();
    } catch (falha) {
      falhar(`${falha.message} `);
      // Não perde a venda se o banco estiver fora do ar.
      const a = document.createElement('a');
      a.href = whatsapp(mensagem(dados, null, somar())); a.target = '_blank'; a.rel = 'noopener';
      a.textContent = 'Se preferir, envie o pedido direto pelo WhatsApp.';
      erro.append(a);
      botao.disabled = false; botao.textContent = 'Fazer pedido';
    }
  });

  // ---------- início ----------
  desenharVitrine();
  desenharProduto();
  $('#contador').textContent = contar();
  window.api.listarProdutos().then(lista => {
    for (const r of lista) {
      const p = porId(r.id);
      if (p) { p.preco = Number(r.preco); p.disponivel = r.disponivel; }
    }
    desenharVitrine();
    desenharProduto();
  }).catch(e => console.warn('Usando preços do catálogo local:', e.message));
})();
