// Dashboard de compras. Os dados vêm de window.api (Supabase ou demonstração).
(function () {
  const { esc, moeda, dataHora, busca: normalizar } = window.fmt;
  const $ = s => document.querySelector(s);
  const STATUS = { novo: 'Aguardando Pix', confirmado: 'Pago', enviado: 'Enviado', entregue: 'Entregue', cancelado: 'Cancelado' };
  const VENDIDO = ['confirmado', 'enviado', 'entregue']; // só conta como venda depois de pago
  const POR_PAGINA = 50;

  let pedidos = [], limite = POR_PAGINA, maiorNumero = null, aberto = null;
  const tituloPagina = document.title;

  // ---------- acesso ----------
  function mostrarLogin(texto) {
    pedidos = []; maiorNumero = null; aberto = null;
    $('#detalhe').close();
    $('#lista').innerHTML = ''; // não deixa dados de clientes na tela
    $('#painel').hidden = true;
    $('#login').hidden = false;
    $('#form-login').hidden = false; $('#form-codigo').hidden = true; $('#form-codigo').reset();
    fecharAtivacao();
    const erro = $('#form-login .erro');
    erro.hidden = !texto; erro.textContent = texto || '';
  }

  function tratarErro(e) {
    if (e.sessaoExpirada) return mostrarLogin(e.message);
    const el = $('#erro-geral');
    el.textContent = e.message; el.hidden = false;
  }

  $('#form-login').addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target, botao = form.querySelector('button'), erro = form.querySelector('.erro');
    botao.disabled = true; erro.hidden = true;
    try {
      const { faltaCodigo } = await window.api.entrar(form.email.value.trim(), form.senha.value);
      form.reset();
      if (faltaCodigo) {
        form.hidden = true; $('#form-codigo').hidden = false; $('#form-codigo').codigo.focus();
        return;
      }
      await iniciar();
    } catch (falha) {
      erro.textContent = /invalid login/i.test(falha.message) ? 'E-mail ou senha incorretos.' : falha.message;
      erro.hidden = false;
    } finally { botao.disabled = false; }
  });
  const erroCodigo = e => /invalid|expired/i.test(e.message) ? 'Código incorreto ou vencido. Digite o código atual do aplicativo.' : e.message;
  $('#form-codigo').addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target, botao = form.querySelector('button'), erro = form.querySelector('.erro');
    botao.disabled = true; erro.hidden = true;
    try {
      await window.api.confirmarCodigo(form.codigo.value);
      form.reset();
      await iniciar();
    } catch (falha) {
      if (falha.sessaoExpirada) return mostrarLogin(falha.message);
      erro.textContent = erroCodigo(falha); erro.hidden = false; form.codigo.select();
    } finally { botao.disabled = false; }
  });
  $('#cancelar-codigo').addEventListener('click', async () => { await window.api.sair(); mostrarLogin(); });
  $('#sair').addEventListener('click', async () => { await window.api.sair(); mostrarLogin(); });

  // ---------- dados ----------
  async function carregar() {
    const botao = $('#atualizar');
    botao.disabled = true;
    try {
      pedidos = await window.api.listarPedidos();
      $('#erro-geral').hidden = true;
      const topo = pedidos[0]?.numero || 0;
      const novos = maiorNumero === null ? 0 : pedidos.filter(p => p.numero > maiorNumero).length;
      if (novos && document.hidden) document.title = `(${novos}) Novo pedido | Dashboard`;
      if (!document.hidden || maiorNumero === null) maiorNumero = topo;
      desenhar();
    } catch (e) { tratarErro(e); } finally { botao.disabled = false; }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    document.title = tituloPagina;
    maiorNumero = pedidos[0]?.numero || 0;
  });

  function doPeriodo() {
    const dias = Number($('#periodo').value);
    if (!dias) return pedidos;
    const inicio = new Date(); inicio.setHours(0, 0, 0, 0); inicio.setDate(inicio.getDate() - dias + 1);
    return pedidos.filter(p => new Date(p.criado_em) >= inicio);
  }
  function filtrados() {
    const termo = normalizar($('#busca').value.trim()), status = $('#filtro-status').value;
    const digitos = /^[\d\s()+-]+$/.test(termo) ? termo.replace(/\D/g, '') : '';
    return doPeriodo().filter(p => (!status || p.status === status) && (!termo ||
      normalizar([p.cliente, p.bairro, p.cidade, p.uf, p.rastreio, `#${p.numero}`, p.numero, ...p.itens.map(i => i.nome)].join(' ')).includes(termo) ||
      (digitos && p.telefone.includes(digitos))));
  }
  const soma = lista => lista.reduce((s, p) => s + Math.round(p.total * 100), 0) / 100;
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const nomeItem = i => i.nome + (i.variacao ? ` (${i.variacao})` : '');
  const selo = s => `<span class="status ${esc(s)}">${esc(STATUS[s] || s)}</span>`;

  // ---------- desenho ----------
  function desenhar() {
    const lista = doPeriodo();
    const vendidos = lista.filter(p => VENDIDO.includes(p.status));
    const novos = lista.filter(p => p.status === 'novo');
    const cancelados = lista.filter(p => p.status === 'cancelado').length;
    $('#indicadores').innerHTML = [
      ['Vendas pagas', moeda(soma(vendidos)), plural(vendidos.length, 'pedido', 'pedidos')],
      ['Aguardando Pix', moeda(soma(novos)), plural(novos.length, 'pedido', 'pedidos')],
      ['Valor médio por venda', vendidos.length ? moeda(soma(vendidos) / vendidos.length) : '–', 'com frete'],
      ['Pedidos recebidos', lista.length, plural(cancelados, 'cancelado', 'cancelados')]
    ].map(([n, v, x]) => `<div><dt>${n}</dt><dd class="valor">${v}</dd><dd class="extra">${x}</dd></div>`).join('');
    desenharVendas(vendidos);
    desenharProdutosVendidos(vendidos);
    desenharLista();
  }

  function faixasDeTempo(vendidos) {
    const dias = Number($('#periodo').value);
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const curta = d => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    const faixas = [];
    if (dias) {
      const passo = dias > 31 ? 7 : 1;
      let fim = new Date(hoje); fim.setDate(fim.getDate() + 1);
      const limiteInicio = new Date(hoje); limiteInicio.setDate(limiteInicio.getDate() - dias + 1);
      while (fim > limiteInicio) {
        const inicio = new Date(fim); inicio.setDate(inicio.getDate() - passo);
        if (inicio < limiteInicio) inicio.setTime(limiteInicio.getTime());
        const ultimo = new Date(fim); ultimo.setDate(ultimo.getDate() - 1);
        faixas.unshift({ inicio, fim, rotulo: curta(inicio), nome: passo === 1 ? curta(inicio) : `${curta(inicio)} a ${curta(ultimo)}` });
        fim = inicio;
      }
      return { faixas, unidade: passo === 1 ? 'dia' : 'semana' };
    }
    const primeiro = vendidos.reduce((m, p) => Math.min(m, new Date(p.criado_em)), hoje.getTime());
    const mes = new Date(primeiro); mes.setDate(1); mes.setHours(0, 0, 0, 0);
    while (mes <= hoje) {
      const inicio = new Date(mes); mes.setMonth(mes.getMonth() + 1);
      const rotulo = inicio.toLocaleDateString('pt-BR', { month: '2-digit', year: '2-digit' });
      faixas.push({ inicio, fim: new Date(mes), rotulo, nome: rotulo });
    }
    return { faixas, unidade: 'mês' };
  }

  function desenharVendas(vendidos) {
    const { faixas, unidade } = faixasDeTempo(vendidos);
    $('#titulo-vendas').textContent = `Vendas pagas por ${unidade} (R$)`;
    if (!vendidos.length) {
      $('#grafico-vendas').innerHTML = '<p class="nota">Nenhuma venda paga neste período. Ao mudar um pedido para "Pago", ele entra aqui.</p>';
      return;
    }
    for (const f of faixas) {
      const dentro = vendidos.filter(p => { const d = new Date(p.criado_em); return d >= f.inicio && d < f.fim; });
      f.valor = soma(dentro); f.qtd = dentro.length;
    }
    const maior = Math.max(...faixas.map(f => f.valor));
    const base = 10 ** Math.floor(Math.log10(maior / 2));
    const passo = [1, 2, 2.5, 5, 10].map(m => m * base).find(m => m * 2 >= maior);
    const teto = passo * 2;
    const L = 640, A = 230, esq = 62, pe = 26, topo = 12;
    const largura = (L - esq) / faixas.length, barra = Math.min(24, Math.max(2, largura - 2));
    const y = v => topo + (A - topo - pe) * (1 - v / teto);
    const cada = Math.ceil(faixas.length / 8);
    $('#grafico-vendas').innerHTML = `<svg viewBox="0 0 ${L} ${A}" role="group" aria-label="Gráfico de vendas pagas por ${unidade}">
      ${[0, passo, teto].map(v => `<line x1="${esq}" x2="${L}" y1="${y(v)}" y2="${y(v)}" stroke="#eadfc2"/>
        <text x="${esq - 8}" y="${y(v) + 4}" text-anchor="end">${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}</text>`).join('')}
      ${faixas.map((f, i) => {
        const x = esq + i * largura + (largura - barra) / 2, h = y(0) - y(f.valor), r = Math.min(4, h, barra / 2);
        const texto = `${f.nome}\n${moeda(f.valor)}\n${plural(f.qtd, 'pedido', 'pedidos')}`;
        return `<g class="coluna" ${f.valor ? 'tabindex="0" role="img"' : ''} aria-label="${esc(texto)}" data-dica="${esc(texto)}">
          <rect x="${esq + i * largura}" y="${topo}" width="${largura}" height="${A - topo - pe}" fill="transparent"/>
          ${f.valor ? `<path class="barra" d="M${x} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${barra - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>` : ''}
          ${i % cada === 0 ? `<text x="${esq + (i + .5) * largura}" y="${A - 6}" text-anchor="middle">${f.rotulo}</text>` : ''}</g>`;
      }).join('')}</svg>`;
  }

  const dica = $('#dica');
  function mostrarDica(alvo) {
    const g = alvo.closest?.('[data-dica]');
    dica.hidden = !g;
    if (!g) return;
    dica.textContent = g.dataset.dica;
    const r = g.getBoundingClientRect();
    dica.style.left = Math.max(8, Math.min(innerWidth - dica.offsetWidth - 8, r.left + r.width / 2 - dica.offsetWidth / 2)) + 'px';
    dica.style.top = Math.max(8, r.top - dica.offsetHeight + 8) + 'px';
  }
  document.addEventListener('pointerover', e => mostrarDica(e.target));
  $('#grafico-vendas').addEventListener('focusin', e => mostrarDica(e.target));
  $('#grafico-vendas').addEventListener('focusout', () => { dica.hidden = true; });
  addEventListener('scroll', () => { dica.hidden = true; }, { passive: true });

  function desenharProdutosVendidos(vendidos) {
    const contagem = new Map();
    for (const p of vendidos) for (const i of p.itens) {
      const atual = contagem.get(i.produto_id) || { nome: i.nome, qtd: 0 };
      atual.qtd += i.quantidade; contagem.set(i.produto_id, atual);
    }
    const lista = [...contagem.values()].sort((a, b) => b.qtd - a.qtd).slice(0, 6);
    $('#grafico-produtos').innerHTML = lista.map(x => `<div class="linha-produto">
      <span>${esc(x.nome)}</span><b>${x.qtd}</b><i data-parte="${x.qtd / lista[0].qtd * 100}"></i></div>`).join('') ||
      '<p class="nota">Nenhuma venda paga neste período.</p>';
    document.querySelectorAll('#grafico-produtos i').forEach(i => { i.style.width = i.dataset.parte + '%'; });
  }

  function desenharLista() {
    const lista = filtrados();
    $('#resumo-lista').textContent = `${plural(lista.length, 'pedido', 'pedidos')} na lista, somando ${moeda(soma(lista))}`;
    $('#lista').innerHTML = lista.slice(0, limite).map(p => `<tr data-id="${esc(p.id)}">
      <td>#${p.numero}</td><td>${dataHora(p.criado_em)}</td>
      <td><strong>${esc(p.cliente)}</strong><small>${esc(p.cidade)}, ${esc(p.uf)}</small></td>
      <td class="itens">${p.itens.map(i => `${i.quantidade}x ${esc(nomeItem(i))}`).join(', ')}</td>
      <td class="num">${moeda(p.total)}</td><td>${selo(p.status)}${avisoPagamento(p) ? '<small class="erro">Conferir pagamento</small>' : parado(p) ? '<small>Há mais de 2 dias</small>' : ''}</td>
      <td><button class="link" type="button" aria-label="Abrir pedido ${p.numero}">Abrir</button></td></tr>`).join('') ||
      `<tr class="sem-linhas"><td colspan="7" class="vazio">${pedidos.length ? 'Nenhum pedido com esses filtros.' : 'Nenhum pedido ainda. Assim que alguém comprar na loja, aparece aqui.'}</td></tr>`;
    $('#mais').hidden = lista.length <= limite;
  }

  // ---------- detalhe do pedido ----------
  const modal = $('#detalhe');
  const cepBonito = c => c.replace(/^(\d{5})(\d{3})$/, '$1-$2');
  const endereco = p => `${p.rua}, ${p.numero_casa}${p.complemento ? ', ' + p.complemento : ''}\n${p.bairro}, ${p.cidade} - ${p.uf}\nCEP ${cepBonito(p.cep)}`;
  // Pedido sem pagamento segura o estoque até ser pago ou cancelado.
  const parado = p => p.status === 'novo' && Date.now() - new Date(p.criado_em) > 2 * 864e5;
  function avisoPagamento(p) {
    if (!p.pago_em) return '';
    if (p.mp_status !== 'approved') return 'Este Pix foi devolvido ou contestado. Confira no Mercado Pago antes de enviar.';
    if (p.status === 'cancelado') return 'O cliente pagou este pedido, mas ele está cancelado. Devolva o Pix no Mercado Pago ou mude o status.';
    return '';
  }
  function abrir(id) {
    const p = pedidos.find(x => x.id === id);
    if (!p) return;
    aberto = p;
    const telefone = p.telefone.length > 11 ? p.telefone : '55' + p.telefone;
    const texto = encodeURIComponent(`Olá, ${p.cliente}! Aqui é do Clube da Sobrevivência, sobre o seu pedido nº ${p.numero}.`);
    modal.innerHTML = `<div>
      <header><h2>Pedido #${p.numero}</h2><button class="link" type="button" data-fechar>Fechar</button></header>
      <dl class="ficha">
        ${[['Data', dataHora(p.criado_em)], ['Cliente', p.cliente], ['WhatsApp', p.telefone], ...(p.email ? [['E-mail', p.email]] : []), ['Endereço', endereco(p)],
          ['Envio', `${p.frete_servico}, até ${window.fmt.dias(p.frete_prazo)}`], ...(p.pago_em ? [['Pix', `confirmado pelo Mercado Pago em ${dataHora(p.pago_em)}`]] : []),
          ...(p.maior_idade_em ? [['Maior de 18', `declarado em ${dataHora(p.maior_idade_em)}`]] : []),
          ...(p.observacao ? [['Observação', p.observacao]] : [])]
          .map(([n, v]) => `<div><dt>${n}</dt><dd>${esc(v)}</dd></div>`).join('')}
      </dl>
      ${avisoPagamento(p) ? `<p class="erro">${avisoPagamento(p)}</p>` : ''}
      <ul>${p.itens.map(i => `<li><div><strong>${esc(nomeItem(i))}</strong>${i.quantidade} x ${moeda(i.preco_unitario)}</div>
        <strong>${moeda(i.preco_unitario * i.quantidade)}</strong></li>`).join('')}</ul>
      <p class="soma"><span>Frete (${esc(p.frete_servico)})</span><span>${moeda(p.frete_valor)}</span></p>
      <p class="total"><span>Total</span><span>${moeda(p.total)}</span></p>
      <button class="botao claro" type="button" data-copiar>Copiar endereço para a etiqueta</button>
      <a class="botao claro" target="_blank" rel="noopener" href="https://wa.me/${encodeURIComponent(telefone)}?text=${texto}">Chamar no WhatsApp</a>
      <form>
        <label>Status<select name="status">${Object.entries(STATUS).map(([v, n]) => `<option value="${v}" ${v === p.status ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <p class="nota">Cancelar devolve os itens ao estoque. Pedido sem pagamento segura as unidades até você cancelar.</p>
        <label>Código de rastreio (o cliente vê)<input name="rastreio" value="${esc(p.rastreio)}" maxlength="40" pattern="[A-Za-z0-9\\-]*" title="Somente letras e números"></label>
        <label>Nota interna (o cliente não vê)<textarea name="nota" rows="3" maxlength="1000">${esc(p.nota_interna)}</textarea></label>
        <p class="erro" role="alert" hidden></p>
        <button class="botao" type="submit">Salvar</button>
      </form></div>`;
    modal.showModal();
  }
  $('#lista').addEventListener('click', e => { const tr = e.target.closest('tr[data-id]'); if (tr) abrir(tr.dataset.id); });
  modal.addEventListener('click', e => { if (e.target === modal || e.target.closest('[data-fechar]')) modal.close(); });
  modal.addEventListener('click', async e => {
    const b = e.target.closest('[data-copiar]');
    if (!b) return;
    try { await navigator.clipboard.writeText(`${aberto.cliente}\n${endereco(aberto)}`); b.textContent = 'Endereço copiado'; }
    catch { b.textContent = 'Não foi possível copiar'; }
  });
  modal.addEventListener('close', () => { modal.innerHTML = ''; aberto = null; });
  modal.addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target, botao = form.querySelector('[type=submit]'), erro = form.querySelector('.erro');
    erro.hidden = true;
    const rastreio = form.rastreio.value.trim().toUpperCase();
    if (rastreio && ['novo', 'confirmado'].includes(form.status.value)) {
      erro.textContent = 'Você preencheu o rastreio. Mude o status para "Enviado" antes de salvar.';
      erro.hidden = false; return;
    }
    botao.disabled = true;
    try {
      await window.api.atualizarPedido(aberto.id, { status: form.status.value, nota_interna: form.nota.value, rastreio });
      modal.close();
      await carregar();
    } catch (falha) {
      if (falha.sessaoExpirada) return tratarErro(falha);
      erro.textContent = falha.message; erro.hidden = false; botao.disabled = false;
    }
  });

  // ---------- produtos ----------
  const campoEstoque = p => e => {
    const q = e.quantidade, alerta = q === 0 ? 'Esgotado' : q !== null && q <= 3 ? 'Acabando' : '';
    return `<label>${e.variacao ? `<span>${esc(e.variacao)}</span>` : ''}<input type="number" min="0" max="99999" step="1" value="${q ?? ''}" placeholder="Sem controle"
      data-variacao="${esc(e.variacao)}" data-antes="${q ?? ''}" aria-label="Estoque de ${esc(p.nome + (e.variacao ? ' ' + e.variacao : ''))}">${alerta ? `<small class="erro">${alerta}</small>` : ''}</label>`;
  };
  async function carregarProdutos() {
    try {
      const [lista, estoques] = await Promise.all([window.api.listarProdutos(), window.api.lerEstoque()]);
      $('#lista-produtos').innerHTML = window.PRODUTOS.map(p => {
        const r = lista.find(x => x.id === p.id);
        if (!r) return `<tr><td>${esc(p.nome)}</td><td colspan="4">Não está no banco</td></tr>`;
        return `<tr data-id="${p.id}"><td><strong>${esc(p.nome)}</strong></td>
          <td><input type="number" name="preco" min="0.01" max="99999" step="0.01" value="${r.preco === null ? '' : Number(r.preco).toFixed(2)}" placeholder="Em breve" aria-label="Preço de ${esc(p.nome)}"></td>
          <td class="estoque">${estoques.filter(e => e.produto_id === p.id)
            .sort((a, b) => (p.variacoes || []).indexOf(a.variacao) - (p.variacoes || []).indexOf(b.variacao)).map(campoEstoque(p)).join('')}</td>
          <td><input type="checkbox" ${r.disponivel ? 'checked' : ''} aria-label="${esc(p.nome)} disponível"></td>
          <td><button class="link" type="button">Salvar</button></td></tr>`;
      }).join('');
    } catch (e) { tratarErro(e); }
  }
  $('#lista-produtos').addEventListener('input', e => { e.target.closest('tr').querySelector('button').textContent = 'Salvar'; });
  $('#lista-produtos').addEventListener('click', async e => {
    const botao = e.target.closest('button');
    if (!botao) return;
    const tr = botao.closest('tr'), preco = tr.querySelector('[name=preco]');
    if (![...tr.querySelectorAll('input')].every(c => c.reportValidity())) return;
    const numero = v => v === '' ? null : Number(v);
    botao.disabled = true;
    try {
      await window.api.atualizarProduto(tr.dataset.id, {
        preco: numero(preco.value), disponivel: tr.querySelector('[type=checkbox]').checked
      });
      for (const c of tr.querySelectorAll('[data-variacao]')) {
        if (c.value === c.dataset.antes) continue;
        await window.api.salvarEstoque(tr.dataset.id, c.dataset.variacao, numero(c.value), numero(c.dataset.antes));
        c.dataset.antes = c.value;
        c.parentElement.querySelector('small')?.remove(); // o aviso antigo pode não valer mais
      }
      botao.textContent = 'Salvo';
      $('#erro-geral').hidden = true;
    } catch (falha) {
      tratarErro(falha);
      if (!falha.sessaoExpirada) { await carregarProdutos(); $('#erro-geral').scrollIntoView({ block: 'center' }); }
    } finally { botao.disabled = false; }
  });

  // ---------- ajustes: Pix e frete ----------
  const ESTADO_PIX = {
    ligado: 'Ligada. O Mercado Pago confirma cada Pix e o pedido muda para "Pago" sozinho. A chave abaixo só é usada se o Mercado Pago falhar.',
    teste: 'Em teste. O token é de teste: troque pelo de produção antes de vender.',
    desligado: 'Desligada. Os clientes pagam na chave abaixo e você confere cada Pix. Para ligar, siga o README.',
    erro: 'O Mercado Pago recusou o token ou está fora do ar. Os clientes estão pagando na chave abaixo. Confira o segredo MP_ACCESS_TOKEN.'
  };
  async function carregarEstadoPix() {
    const el = $('#estado-pix');
    el.textContent = 'Verificando...';
    try { el.textContent = ESTADO_PIX[await window.api.estadoPix()] || 'Não foi possível verificar.'; }
    catch (e) { if (e.sessaoExpirada) return tratarErro(e); el.textContent = 'Não foi possível verificar agora.'; }
  }
  async function carregarAjustes() {
    carregarEstadoPix();
    try {
      const [pix, fretes] = await Promise.all([window.api.lerPix(), window.api.listarFretes()]);
      for (const k of ['pix_chave', 'pix_nome', 'pix_cidade']) $('#form-pix')[k].value = pix[k];
      const ordem = ['DF', 'Centro-Oeste', 'Sudeste', 'Sul', 'Nordeste', 'Norte'];
      const campo = (f, nome, rotulo, extra) => `<td><input type="number" name="${nome}" value="${f[nome] === null ? '' : extra.inteiro ? f[nome] : Number(f[nome]).toFixed(2)}"
        min="${extra.inteiro ? 1 : 0}" max="${extra.inteiro ? 60 : 9999}" step="${extra.inteiro ? 1 : 0.01}" ${extra.inteiro ? 'required' : ''} aria-label="${rotulo}, ${f.regiao}, ${f.servico}"></td>`;
      $('#lista-fretes').innerHTML = fretes.sort((a, b) => ordem.indexOf(a.regiao) - ordem.indexOf(b.regiao) || a.servico.localeCompare(b.servico))
        .map(f => `<tr data-regiao="${esc(f.regiao)}" data-servico="${esc(f.servico)}"><td><strong>${esc(f.regiao)}</strong><small>${esc(f.servico)}</small></td>
          ${campo(f, 'preco_pequeno', 'Pacote pequeno', {})}${campo(f, 'preco_grande', 'Pacote grande', {})}${campo(f, 'prazo', 'Prazo', { inteiro: true })}
          <td><button class="link" type="button">Salvar</button></td></tr>`).join('');
    } catch (e) { tratarErro(e); }
  }
  $('#form-pix').addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target, botao = form.querySelector('button');
    botao.disabled = true;
    try {
      await window.api.salvarPix({ pix_chave: form.pix_chave.value.trim(), pix_nome: form.pix_nome.value.trim(), pix_cidade: form.pix_cidade.value.trim() });
      botao.textContent = 'Salvo'; $('#erro-geral').hidden = true;
    } catch (falha) { tratarErro(falha); } finally { botao.disabled = false; }
  });
  $('#form-pix').addEventListener('input', e => { e.currentTarget.querySelector('button').textContent = 'Salvar Pix'; });
  $('#lista-fretes').addEventListener('input', e => { e.target.closest('tr').querySelector('button').textContent = 'Salvar'; });
  $('#lista-fretes').addEventListener('click', async e => {
    const botao = e.target.closest('button');
    if (!botao) return;
    const tr = botao.closest('tr'), campos = [...tr.querySelectorAll('input')];
    if (!campos.every(c => c.reportValidity())) return;
    botao.disabled = true;
    try {
      await window.api.atualizarFrete(tr.dataset.regiao, tr.dataset.servico,
        Object.fromEntries(campos.map(c => [c.name, c.value === '' ? null : Number(c.value)])));
      botao.textContent = 'Salvo'; $('#erro-geral').hidden = true;
    } catch (falha) { tratarErro(falha); } finally { botao.disabled = false; }
  });

  // ---------- segurança: segundo fator ----------
  let fatorNovo = '';
  function fecharAtivacao() {
    const form = $('#ativar-2fa');
    fatorNovo = ''; form.hidden = true; form.reset();
    form.querySelector('.qr').innerHTML = ''; form.querySelector('code').textContent = '';
  }
  async function carregarSeguranca() {
    fecharAtivacao();
    $('#iniciar-2fa').hidden = true;
    if (!window.api.online) { $('#estado-2fa').textContent = 'Disponível somente com o Supabase conectado.'; return; }
    $('#estado-2fa').textContent = 'Verificando...';
    try {
      const ativo = await window.api.segundoFatorAtivo();
      $('#estado-2fa').textContent = ativo
        ? 'Ativada. Além da senha, a entrada pede o código do seu aplicativo.'
        : 'Desativada. Quem descobrir sua senha consegue ver os dados dos clientes.';
      $('#iniciar-2fa').hidden = ativo;
    } catch (e) { $('#estado-2fa').textContent = ''; tratarErro(e); }
  }
  $('#iniciar-2fa').addEventListener('click', async e => {
    const botao = e.target; botao.disabled = true;
    try {
      const f = await window.api.iniciarSegundoFator();
      fatorNovo = f.id;
      const qr = qrcode(0, 'M'); qr.addData(f.uri); qr.make();
      const form = $('#ativar-2fa');
      form.querySelector('.qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
      form.querySelector('code').textContent = f.segredo;
      form.hidden = false; botao.hidden = true; form.codigo.focus();
    } catch (falha) { tratarErro(falha); } finally { botao.disabled = false; }
  });
  $('#ativar-2fa').addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target, botao = form.querySelector('[type=submit]'), erro = form.querySelector('.erro');
    botao.disabled = true; erro.hidden = true;
    try {
      await window.api.ativarSegundoFator(fatorNovo, form.codigo.value);
      await carregarSeguranca();
    } catch (falha) {
      if (falha.sessaoExpirada) return tratarErro(falha);
      erro.textContent = erroCodigo(falha); erro.hidden = false; form.codigo.select();
    } finally { botao.disabled = false; }
  });

  // ---------- CSV ----------
  $('#exportar').addEventListener('click', () => {
    const celula = v => {
      let t = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; // impede que o Excel execute texto de cliente como fórmula
      return `"${t.replace(/"/g, '""')}"`;
    };
    const linhas = [['Pedido', 'Data', 'Cliente', 'Telefone', 'E-mail', 'Endereço', 'Itens', 'Envio', 'Frete', 'Total', 'Status', 'Rastreio', 'Observação', 'Nota interna'],
      ...filtrados().map(p => [p.numero, dataHora(p.criado_em), p.cliente, p.telefone, p.email, endereco(p).replace(/\n/g, ', '),
        p.itens.map(i => `${i.quantidade}x ${nomeItem(i)}`).join(' | '), p.frete_servico, Number(p.frete_valor).toFixed(2).replace('.', ','), Number(p.total).toFixed(2).replace('.', ','),
        STATUS[p.status], p.rastreio, p.observacao, p.nota_interna])];
    const url = URL.createObjectURL(new Blob(['\ufeff' + linhas.map(l => l.map(celula).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    const h = new Date();
    a.href = url;
    a.download = `pedidos-${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}-${String(h.getDate()).padStart(2, '0')}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  // ---------- controles ----------
  $('#filtro-status').innerHTML = '<option value="">Todos</option>' +
    Object.entries(STATUS).map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
  $('#periodo').addEventListener('change', () => { limite = POR_PAGINA; desenhar(); });
  for (const id of ['#busca', '#filtro-status']) $(id).addEventListener('input', () => { limite = POR_PAGINA; desenharLista(); });
  $('#mais').addEventListener('click', () => { limite += POR_PAGINA; desenharLista(); });
  $('#atualizar').addEventListener('click', () => { carregar(); if (!$('#aba-produtos').hidden) carregarProdutos(); if (!$('#aba-ajustes').hidden) carregarAjustes(); });
  document.querySelectorAll('[data-aba]').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('[data-aba]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    $('#aba-pedidos').hidden = b.dataset.aba !== 'pedidos';
    $('#aba-produtos').hidden = b.dataset.aba !== 'produtos';
    $('#aba-ajustes').hidden = b.dataset.aba !== 'ajustes';
    $('#aba-seguranca').hidden = b.dataset.aba !== 'seguranca';
    if (b.dataset.aba === 'seguranca') carregarSeguranca(); else fecharAtivacao();
    if (b.dataset.aba === 'produtos') carregarProdutos();
    if (b.dataset.aba === 'ajustes') carregarAjustes();
  }));

  function prepararDemo() {
    $('#faixa-demo').hidden = false;
    $('#sair').hidden = true;
    const botao = $('#exemplos');
    const rotular = () => { botao.textContent = pedidos.some(p => p.exemplo) ? 'Remover exemplos' : 'Carregar pedidos de exemplo'; };
    rotular();
    botao.onclick = async () => {
      if (pedidos.some(p => p.exemplo)) window.api.limparExemplos(); else window.api.carregarExemplos();
      await carregar(); rotular();
    };
  }

  async function iniciar() {
    try { await window.api.conferirAdmin(); } catch (e) { return mostrarLogin(e.message); }
    $('#login').hidden = true;
    $('#painel').hidden = false;
    await carregar();
    if (!window.api.online) prepararDemo();
  }

  // Busca pedidos novos a cada minuto, sem atrapalhar um pedido aberto.
  setInterval(() => { if (!$('#painel').hidden && !modal.open) carregar(); }, 60000);
  if (window.api.logado()) iniciar(); else mostrarLogin();
})();
