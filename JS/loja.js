// Loja: cabeçalho e rodapé compartilhados, vitrine, página de produto, carrinho e pedido.
(function () {
  const { esc, moeda, busca: normalizar } = window.fmt;
  const raiz = document.body.dataset.raiz || '';
  // estoque: { cor: unidades }. Cor ausente = sem controle de estoque.
  const produtos = window.PRODUTOS.map(p => ({ ...p, aVenda: p.preco !== null, estoque: {} }));
  const precoTexto = p => p.preco === null ? 'Preço em breve' : moeda(p.preco);
  const indisponivel = p => p.preco === null ? 'Em breve' : 'Esgotado';
  const porId = id => produtos.find(p => p.id === id);
  const foto = nome => raiz + 'img/' + encodeURIComponent(nome);
  const link = p => raiz + 'Produtos/' + encodeURIComponent(p.pagina);
  const $ = s => document.querySelector(s);
  const MAXIMO = 20, ULTIMAS = 3;
  // Quantas unidades dá para comprar agora (0 = esgotado).
  const limite = (p, variacao = '') => p.aVenda ? Math.min(MAXIMO, p.estoque[variacao] ?? MAXIMO) : 0;
  const disponivel = p => (p.variacoes || ['']).some(v => limite(p, v) > 0);
  const restam = n => n === 1 ? 'Última unidade' : `Restam ${n} unidades`;
  function poucas(p) {
    const n = (p.variacoes || ['']).reduce((s, v) => s + limite(p, v), 0);
    return n > 0 && n <= ULTIMAS ? restam(n) : '';
  }

  // ---------- componentes compartilhados ----------
  $('#cabecalho').innerHTML = `
    <header class="topo"><div class="largura">
      <a href="${raiz}index.html"><img src="${raiz}img/Logo.png" width="380" height="221" alt="Clube da Sobrevivência, página inicial"></a>
      <button class="botao-topo abrir-menu" type="button" aria-expanded="false" aria-controls="menu">Menu</button>
      <nav id="menu" aria-label="Principal">
        <a href="${raiz}index.html#produtos">Produtos</a>
        <a href="${raiz}index.html#sobre">Sobre</a>
        <a href="${raiz}index.html#contato">Contato</a>
        <a href="${raiz}pedido.html">Meus pedidos</a>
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
    const acao = !disponivel(p)
      ? '<button class="botao" type="button" disabled>' + indisponivel(p) + '</button>'
      : p.variacoes
        ? `<a class="botao" href="${link(p)}">Escolher cor</a>`
        : `<button class="botao" type="button" data-adicionar="${p.id}" aria-label="Adicionar ${esc(p.nome)} ao carrinho">Adicionar</button>`;
    return `<article class="cartao">
      <a href="${link(p)}">
        <div class="foto"><img src="${foto(p.imagens[0])}" loading="lazy" alt=""></div>
        <div class="dados"><h3>${esc(p.nome)}</h3><p class="preco">${precoTexto(p)}</p>${poucas(p) ? `<p class="ultimas">${poucas(p)}</p>` : ''}</div>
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
          <p class="preco">${precoTexto(p)}</p>
          <p>${esc(p.descricao)}</p>
          <div class="compra">
            ${p.variacoes ? `<label>Cor
              <select id="variacao">${p.variacoes.map((v, i) => `<option value="${esc(v)}" ${i === fotoAtual ? 'selected' : ''}>${esc(v)}${p.aVenda && !limite(p, v) ? ' (esgotado)' : ''}</option>`).join('')}</select></label>` : ''}
            <p class="ultimas" id="restam" role="status" hidden></p>
            <button class="botao" type="button" id="comprar" data-adicionar="${p.id}"></button>
            <a class="botao claro" target="_blank" rel="noopener" href="${whatsapp(`Olá! Tenho uma dúvida sobre: ${p.nome}.`)}">Tirar dúvida no WhatsApp</a>
          </div>
          ${p.restrito ? '<p class="nota idade">Venda somente para maiores de 18 anos.</p>' : ''}
        </div>
      </div>
      <section class="relacionados"><h2>Veja também</h2><div class="grade">${outros.map(cartao).join('')}</div></section>`;
    desenharCompra(p);
  }
  // Botão e aviso de estoque da cor escolhida.
  function desenharCompra(p) {
    const n = limite(p, $('#variacao')?.value), botao = $('#comprar'), aviso = $('#restam');
    botao.disabled = !n;
    botao.textContent = n ? 'Adicionar ao carrinho' : indisponivel(p);
    aviso.hidden = !(n > 0 && n <= ULTIMAS);
    aviso.textContent = aviso.hidden ? '' : restam(n);
  }
  function trocarFoto(i) {
    const p = porId(document.body.dataset.produto);
    fotoAtual = i;
    $('#foto').src = foto(p.imagens[i]);
    document.querySelectorAll('[data-foto]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.foto) === i)));
    if (p.variacoes) $('#variacao').selectedIndex = i;
    desenharCompra(p);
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
  let etapa = 'itens';       // itens | dados
  let fretes = window.FRETES;
  let endereco = null;       // último CEP preenchido automaticamente
  let idPedido = null;       // o mesmo id é reenviado se a internet falhar, para não duplicar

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
    const n = limite(p, variacao);
    if (!n) return;
    const existente = itens.find(i => i.id === id && i.variacao === variacao);
    if (existente && existente.qtd >= n) {
      return avisar(n === MAXIMO ? `O limite é de ${MAXIMO} unidades por produto.` : 'Você já colocou no carrinho todas as unidades disponíveis.');
    }
    if (existente) existente.qtd++;
    else itens.push({ id, variacao, qtd: 1 });
    atualizar();
    avisar(`${p.nome} adicionado ao carrinho.`);
  }

  const topoCarrinho = titulo => `<header><h2>${titulo}</h2><button class="link" type="button" data-fechar>Fechar</button></header>`;

  function desenharCarrinho() {
    let html;
    if (!itens.length) {
      html = `${topoCarrinho('Carrinho')}<p>Seu carrinho está vazio.</p>
        <a class="botao" href="${raiz}index.html#produtos" data-fechar>Ver produtos</a>`;
    } else if (etapa === 'itens') {
      const falta = itens.some(i => i.qtd > limite(porId(i.id), i.variacao));
      html = `${topoCarrinho('Carrinho')}
        <ul>${itens.map((i, pos) => {
          const p = porId(i.id), n = limite(p, i.variacao);
          const imagem = p.imagens[Math.max(0, p.variacoes ? p.variacoes.indexOf(i.variacao) : 0)];
          return `<li><img src="${foto(imagem)}" alt="">
            <div><strong>${esc(nomeItem(i))}</strong>${i.qtd <= n ? '' : `<span class="erro">${n ? restam(n) : 'Esgotado'}</span><br>`}
              <span class="qtd" role="group" aria-label="Quantidade de ${esc(nomeItem(i))}">
                <button type="button" data-menos="${pos}" aria-label="Diminuir">−</button><span>${i.qtd}</span>
                <button type="button" data-mais="${pos}" aria-label="Aumentar" ${i.qtd >= n ? 'disabled' : ''}>+</button></span></div>
            <div><strong>${moeda(p.preco * i.qtd)}</strong><button class="link" type="button" data-remover="${pos}" aria-label="Remover ${esc(nomeItem(i))}">Remover</button></div></li>`;
        }).join('')}</ul>
        <p class="total"><span>Produtos</span><span>${moeda(somar())}</span></p>
        <p class="nota">O frete é calculado na próxima etapa, pelo seu CEP.</p>
        ${falta ? '<p class="erro">Diminua ou remova os produtos sem estoque para continuar.</p>' : ''}
        <button class="botao" type="button" data-continuar ${falta ? 'disabled' : ''}>Continuar</button>`;
    } else {
      const restrito = itens.some(i => porId(i.id).restrito);
      html = `${topoCarrinho('Seus dados')}
        <form id="form-pedido">
          <label>Nome<input name="cliente" autocomplete="name" required minlength="2" maxlength="80"></label>
          <label>WhatsApp com DDD<input name="telefone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="(61) 99999-9999" required maxlength="20"></label>
          <label>E-mail<input name="email" type="email" autocomplete="email" required maxlength="120"></label>
          <label>CEP<input name="cep" inputmode="numeric" autocomplete="postal-code" placeholder="00000-000" required maxlength="9"></label>
          <p class="nota" id="aviso-cep" role="status" hidden></p>
          <label>Rua<input name="rua" autocomplete="address-line1" required minlength="2" maxlength="120"></label>
          <div class="dupla">
            <label>Número<input name="numero_casa" required maxlength="20" placeholder="Ex.: 12 ou s/n"></label>
            <label>Complemento<input name="complemento" autocomplete="address-line2" maxlength="80"></label>
          </div>
          <label>Bairro<input name="bairro" required minlength="2" maxlength="80"></label>
          <div class="dupla cidade">
            <label>Cidade<input name="cidade" autocomplete="address-level2" required minlength="2" maxlength="80"></label>
            <label>UF<input name="uf" autocomplete="address-level1" required pattern="[A-Za-z]{2}" title="Sigla do estado, como DF" maxlength="2"></label>
          </div>
          <fieldset><legend>Frete</legend><div id="fretes"><p class="nota">Digite o CEP para ver as opções.</p></div></fieldset>
          <label>Observação (opcional)<textarea name="observacao" rows="2" maxlength="500"></textarea></label>
          ${restrito ? '<label class="marcar"><input type="checkbox" name="maior" required><span>Tenho 18 anos ou mais (o carrinho tem itens restritos).</span></label>' : ''}
          <p class="total"><span>Total</span><span id="total-final">${moeda(somar())}</span></p>
          <p class="nota">Pagamento por Pix, na próxima tela. Usamos seus dados apenas para atender este pedido; o e-mail é enviado ao Mercado Pago para gerar o Pix.</p>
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

  const itensPedido = () => itens.map(i => ({ produto_id: i.id, variacao: i.variacao, quantidade: i.qtd }));

  function mostrarFretes(form) {
    const cep = form.cep.value.replace(/\D/g, ''), alvo = form.querySelector('#fretes');
    const antes = form.querySelector('[name=frete]:checked')?.value;
    const opcoes = window.frete.opcoes(fretes, cep, itensPedido());
    alvo.innerHTML = opcoes.map((f, i) => `<label class="opcao-frete"><input type="radio" name="frete" value="${esc(f.servico)}" data-valor="${f.valor}" required
        ${(antes ? antes === f.servico : i === 0) ? 'checked' : ''}><span>${esc(f.servico)}<small>até ${window.fmt.dias(f.prazo)} após a postagem</small></span><strong>${moeda(f.valor)}</strong></label>`).join('') ||
      `<p class="nota">${cep.length < 8 ? 'Digite o CEP para ver as opções.' : 'Não encontramos frete para este CEP. Confira o número ou peça ajuda pelo WhatsApp.'}</p>`;
    mostrarTotal(form);
  }
  function totalFinal(form) {
    const valor = Number(form.querySelector('[name=frete]:checked')?.dataset.valor || 0);
    return (Math.round(somar() * 100) + Math.round(valor * 100)) / 100;
  }
  function mostrarTotal(form) { form.querySelector('#total-final').textContent = moeda(totalFinal(form)); }

  async function buscarCep(form) {
    const cep = form.cep.value.replace(/\D/g, ''), aviso = form.querySelector('#aviso-cep');
    if (cep.length !== 8 || cep === endereco) return;
    endereco = cep;
    aviso.hidden = false; aviso.textContent = 'Buscando endereço...';
    try {
      const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: AbortSignal.timeout?.(6000) });
      const d = await r.json();
      if (endereco !== cep) return; // o cliente já digitou outro CEP
      if (d.erro) { aviso.textContent = 'CEP não encontrado. Confira o número ou preencha o endereço.'; return; }
      form.rua.value = d.logradouro || ''; form.bairro.value = d.bairro || '';
      form.cidade.value = d.localidade || ''; form.uf.value = d.uf || '';
      aviso.hidden = true;
      if (document.activeElement === form.cep) (d.logradouro ? form.numero_casa : form.rua).focus();
    } catch { if (endereco === cep) aviso.textContent = 'Não foi possível buscar o CEP. Preencha o endereço abaixo.'; }
  }

  modal.addEventListener('input', e => {
    const form = e.target.form;
    if (!form) return;
    idPedido = null; // dados mudaram: é outro pedido
    if (e.target.name === 'cep') { mostrarFretes(form); buscarCep(form); }
    if (e.target.name === 'frete') mostrarTotal(form);
  });

  modal.addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target, erro = form.querySelector('.erro'), botao = form.querySelector('[type=submit]');
    const f = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim()]));
    const falhar = texto => { erro.textContent = texto; erro.hidden = false; };
    erro.hidden = true;
    const telefone = f.telefone.replace(/\D/g, ''), cep = f.cep.replace(/\D/g, '');
    if (['cliente', 'rua', 'bairro', 'cidade'].some(k => f[k].length < 2) || !f.numero_casa) return falhar('Preencha seu nome e o endereço completo.');
    if (!/^(\d{10,11}|55\d{10,11})$/.test(telefone)) return falhar('Confira o WhatsApp: use DDD e número, como (61) 99999-9999.');
    if (!f.frete) return falhar('Confira o CEP para escolher o frete.');

    botao.disabled = true; botao.textContent = 'Enviando...';
    const id = idPedido ??= window.api.novoId();
    try {
      await window.api.criarPedido({
        id, cliente: f.cliente, telefone, email: f.email, cep, rua: f.rua, numero_casa: f.numero_casa, complemento: f.complemento,
        bairro: f.bairro, cidade: f.cidade, uf: f.uf.toUpperCase(), observacao: f.observacao,
        maior_idade: f.maior === 'on', frete_servico: f.frete, total_esperado: totalFinal(form), itens: itensPedido()
      });
      armazenamento.gravar('cds-meus-pedidos', [id, ...armazenamento.ler('cds-meus-pedidos', [])].slice(0, 30));
      itens = []; atualizar();
      location.href = `${raiz}pedido.html#${id}`;
    } catch (falha) {
      falhar(falha.message + ' ');
      const a = document.createElement('a');
      a.href = whatsapp('Olá! Preciso de ajuda para finalizar um pedido no site.'); a.target = '_blank'; a.rel = 'noopener';
      a.textContent = 'Pedir ajuda no WhatsApp';
      erro.append(a);
      botao.disabled = false; botao.textContent = 'Fazer pedido';
      if (/estoque|esgotado/i.test(falha.message)) sincronizar(); // o carrinho passa a mostrar o que faltou
    }
  });

  // ---------- início ----------
  desenharVitrine();
  desenharProduto();
  $('#contador').textContent = contar();
  window.api.listarFretes().then(lista => { fretes = lista; })
    .catch(e => console.warn('Usando fretes do catálogo local:', e.message));
  async function sincronizar() {
    const [precos, estoque] = await Promise.allSettled([window.api.listarProdutos(), window.api.consultarEstoque()]);
    if (precos.status === 'fulfilled') {
      for (const r of precos.value) {
        const p = porId(r.id);
        if (p) { p.preco = r.preco === null ? null : Number(r.preco); p.aVenda = r.disponivel && p.preco !== null; }
      }
    } else console.warn('Usando preços do catálogo local:', precos.reason.message);
    if (estoque.status === 'fulfilled') {
      for (const p of produtos) p.estoque = {};
      for (const e of estoque.value) { const p = porId(e.produto_id); if (p) p.estoque[e.variacao] = e.quantidade; }
    } else console.warn('Estoque não carregado; o banco confere na hora do pedido:', estoque.reason.message);
    desenharVitrine();
    desenharProduto();
  }
  sincronizar();
})();
