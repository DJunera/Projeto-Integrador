// Camada de dados: usa o Supabase quando configurado; senão, o localStorage (demonstração).
// Também guarda as funções de formatação usadas pela loja e pela dashboard.
(function () {
  // Impede que outro site mostre esta página dentro de um quadro para enganar quem clica.
  if (window.top !== window.self) {
    document.body.textContent = 'Abra esta página diretamente no navegador.';
    throw new Error('Página aberta dentro de outro site.');
  }
  const { supabaseUrl, supabaseKey } = window.CONFIG;
  const online = Boolean(supabaseUrl && supabaseKey);
  const base = supabaseUrl.replace(/\/+$/, '');

  // ---------- utilidades ----------
  const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  window.fmt = {
    moeda: v => moeda.format(Number(v) || 0),
    dias: n => Number(n) === 1 ? '1 dia útil' : `${n} dias úteis`,
    dataHora: v => new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }),
    // Todo texto vindo de cliente passa por aqui antes de virar HTML.
    esc: v => String(v ?? '').replace(/[&<>"']/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    // Remove acentos para a busca funcionar com ou sem eles.
    busca: v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  };

  const centavos = v => Math.round(Number(v) * 100);

  function ler(chave, padrao) {
    try { return JSON.parse(localStorage.getItem(chave)) ?? padrao; } catch { return padrao; }
  }
  function gravar(chave, valor) { localStorage.setItem(chave, JSON.stringify(valor)); }
  window.armazenamento = { ler, gravar };

  function novoId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }

  // ---------- frete ----------
  // Mesmas regras de regiao_do_cep e criar_pedido em supabase/schema.sql; o banco dá a palavra final.
  window.frete = {
    regiao(cep) {
      if (!/^\d{8}$/.test(cep)) return null;
      const n = Number(cep.slice(0, 5)), em = (a, b) => n >= a && n <= b;
      if (em(1000, 39999)) return 'Sudeste';
      if (em(40000, 65999)) return 'Nordeste';
      if (em(66000, 69999) || em(76800, 77999)) return 'Norte';
      if (em(70000, 72799) || em(73000, 73699)) return 'DF';
      if (em(72800, 76799) || em(78000, 79999)) return 'Centro-Oeste';
      if (em(80000, 99999)) return 'Sul';
      return null;
    },
    // itens: [{ produto_id, quantidade }]
    opcoes(tabela, cep, itens) {
      const grande = itens.reduce((s, i) => s + i.quantidade, 0) > 4 ||
        itens.some(i => window.PRODUTOS.find(p => p.id === i.produto_id)?.volumoso);
      return tabela.filter(f => f.regiao === window.frete.regiao(cep))
        .map(f => ({ servico: f.servico, prazo: f.prazo, valor: grande ? f.preco_grande : f.preco_pequeno }))
        .filter(f => f.valor !== null && f.valor !== undefined)
        .map(f => ({ ...f, valor: Number(f.valor) })).sort((a, b) => a.valor - b.valor);
    }
  };

  // ---------- Supabase ----------
  const CHAVE_SESSAO = 'cds-sessao';
  let sessao = null;
  try { sessao = JSON.parse(sessionStorage.getItem(CHAVE_SESSAO)); } catch { /* sem sessão */ }

  function salvarSessao(s, pendente = '') {
    sessao = s && {
      token: s.access_token, refresh: s.refresh_token,
      expira: Date.now() + (s.expires_in - 60) * 1000,
      pendente // id do segundo fator que ainda falta confirmar
    };
    if (sessao) sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(sessao));
    else sessionStorage.removeItem(CHAVE_SESSAO);
  }

  async function chamar(caminho, { metodo = 'GET', corpo, autenticado = false, prefer } = {}) {
    const headers = { apikey: supabaseKey };
    if (corpo !== undefined) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;
    if (autenticado) headers.Authorization = `Bearer ${await tokenValido()}`;
    const controle = new AbortController();
    const limite = setTimeout(() => controle.abort(), 15000);
    let resposta;
    try {
      resposta = await fetch(base + caminho, {
        method: metodo, headers, signal: controle.signal,
        body: corpo === undefined ? undefined : JSON.stringify(corpo)
      });
    } catch {
      throw new Error('Sem conexão com o servidor. Verifique sua internet e tente de novo.');
    } finally { clearTimeout(limite); }
    const texto = await resposta.text();
    let dados = null;
    try { dados = texto ? JSON.parse(texto) : null; } catch { /* resposta não JSON */ }
    if (!resposta.ok) {
      const erro = new Error(dados?.message || dados?.msg || dados?.error_description || `Erro ${resposta.status}`);
      erro.status = resposta.status;
      erro.codigo = dados?.code;
      if (autenticado && resposta.status === 401) { salvarSessao(null); erro.sessaoExpirada = true; }
      throw erro;
    }
    return dados;
  }

  function sessaoExpirada() {
    const e = new Error('Sua sessão expirou. Entre novamente.');
    e.sessaoExpirada = true;
    return e;
  }

  let renovando = null;
  async function tokenValido() {
    if (!sessao) throw sessaoExpirada();
    if (Date.now() < sessao.expira) return sessao.token;
    renovando ??= chamar('/auth/v1/token?grant_type=refresh_token', {
      metodo: 'POST', corpo: { refresh_token: sessao.refresh }
    }).then(s => salvarSessao(s, sessao?.pendente)).catch(e => {
      if (!e.status) throw e;            // queda de internet não encerra a sessão
      salvarSessao(null); throw sessaoExpirada();
    }).finally(() => { renovando = null; });
    await renovando;
    return sessao.token;
  }

  async function exigirAdmin() {
    if (await chamar('/rest/v1/rpc/is_admin', { metodo: 'POST', corpo: {}, autenticado: true })) return;
    salvarSessao(null);
    throw new Error('Esta conta não tem permissão de administrador.');
  }
  // Confere o código do aplicativo autenticador e troca a sessão por uma com segundo fator.
  async function confirmarFator(id, codigo) {
    const caminho = `/auth/v1/factors/${encodeURIComponent(id)}`;
    const desafio = await chamar(caminho + '/challenge', { metodo: 'POST', corpo: {}, autenticado: true });
    salvarSessao(await chamar(caminho + '/verify', {
      metodo: 'POST', corpo: { challenge_id: desafio.id, code: codigo }, autenticado: true
    }));
  }
  const listarFatores = async () => (await chamar('/auth/v1/user', { autenticado: true })).factors || [];

  const ESTOQUE_MUDOU = 'O estoque mudou enquanto você editava (alguém comprou ou cancelou). Confira a quantidade atual e salve de novo.';

  const remoto = {
    async listarProdutos() {
      return chamar('/rest/v1/produtos?select=id,preco,disponivel');
    },
    // Loja: só produtos com controle de estoque, no máximo 20 de cada.
    async consultarEstoque() { return chamar('/rest/v1/rpc/consultar_estoque', { metodo: 'POST', corpo: {} }); },
    // Dashboard: quantidade real. null = sem controle.
    async lerEstoque() { return chamar('/rest/v1/estoques?select=produto_id,variacao,quantidade', { autenticado: true }); },
    // Só grava se ninguém comprou desde que a tela foi aberta; senão a venda seria apagada da conta.
    async salvarEstoque(id, variacao, quantidade, anterior) {
      const linhas = await chamar(`/rest/v1/estoques?produto_id=eq.${encodeURIComponent(id)}&variacao=eq.${encodeURIComponent(variacao)}&quantidade=${anterior === null ? 'is.null' : 'eq.' + anterior}`, {
        metodo: 'PATCH', corpo: { quantidade }, autenticado: true, prefer: 'return=representation'
      });
      if (!linhas.length) throw new Error(ESTOQUE_MUDOU);
    },
    async listarFretes() { return chamar('/rest/v1/fretes?select=*'); },
    async criarPedido({ itens, ...pedido }) {
      return chamar('/rest/v1/rpc/criar_pedido', { metodo: 'POST', corpo: { p_pedido: pedido, p_itens: itens } });
    },
    async consultarPedido(id) {
      return chamar('/rest/v1/rpc/consultar_pedido', { metodo: 'POST', corpo: { p_id: id } });
    },
    // Pede o código Pix do Mercado Pago (supabase/functions/pix). Também confere se já foi pago.
    async cobrarPix(id) { return chamar('/functions/v1/pix', { metodo: 'POST', corpo: { pedido: id } }); },
    async estadoPix() {
      return (await chamar('/functions/v1/pix', { metodo: 'POST', corpo: { acao: 'estado' }, autenticado: true })).estado;
    },
    async atualizarFrete(regiao, servico, mudancas) {
      const linhas = await chamar(`/rest/v1/fretes?regiao=eq.${encodeURIComponent(regiao)}&servico=eq.${encodeURIComponent(servico)}`, {
        metodo: 'PATCH', corpo: mudancas, autenticado: true, prefer: 'return=representation'
      });
      if (!linhas.length) throw new Error('Frete não encontrado ou sem permissão.');
    },
    async lerPix() {
      return (await chamar('/rest/v1/configuracoes?select=pix_chave,pix_nome,pix_cidade', { autenticado: true }))[0];
    },
    async salvarPix(pix) {
      const linhas = await chamar('/rest/v1/configuracoes?id=eq.true', {
        metodo: 'PATCH', corpo: pix, autenticado: true, prefer: 'return=representation'
      });
      if (!linhas.length) throw new Error('Sem permissão para alterar o Pix.');
    },
    async entrar(email, senha) {
      const s = await chamar('/auth/v1/token?grant_type=password', { metodo: 'POST', corpo: { email, password: senha } });
      const fator = (s.user?.factors || []).find(f => f.status === 'verified');
      salvarSessao(s, fator?.id);
      if (!fator) await exigirAdmin();
      return { faltaCodigo: Boolean(fator) };
    },
    async confirmarCodigo(codigo) {
      if (!sessao?.pendente) throw sessaoExpirada();
      await confirmarFator(sessao.pendente, codigo);
      await exigirAdmin();
    },
    conferirAdmin: exigirAdmin,
    async segundoFatorAtivo() { return (await listarFatores()).some(f => f.status === 'verified'); },
    async iniciarSegundoFator() {
      for (const f of await listarFatores()) { // sobras de uma ativação que não terminou
        if (f.status !== 'verified') await chamar(`/auth/v1/factors/${encodeURIComponent(f.id)}`, { metodo: 'DELETE', autenticado: true });
      }
      const f = await chamar('/auth/v1/factors', {
        metodo: 'POST', autenticado: true,
        corpo: { factor_type: 'totp', friendly_name: 'Dashboard', issuer: 'Clube da Sobrevivencia' }
      });
      return { id: f.id, uri: f.totp.uri, segredo: f.totp.secret };
    },
    ativarSegundoFator: confirmarFator,
    async sair() {
      try { await chamar('/auth/v1/logout', { metodo: 'POST', corpo: {}, autenticado: true }); } catch { /* sai mesmo assim */ }
      salvarSessao(null);
    },
    logado: () => Boolean(sessao && !sessao.pendente),
    async listarPedidos() {
      const pagina = 500, todos = [];
      for (let inicio = 0; ; inicio += pagina) {
        const lote = await chamar(
          `/rest/v1/pedidos?select=*,itens:pedido_itens(*)&order=numero.desc&limit=${pagina}&offset=${inicio}`,
          { autenticado: true });
        todos.push(...lote);
        if (lote.length < pagina) return todos;
      }
    },
    async atualizarPedido(id, mudancas) {
      const linhas = await chamar(`/rest/v1/pedidos?id=eq.${encodeURIComponent(id)}`, {
        metodo: 'PATCH', corpo: mudancas, autenticado: true, prefer: 'return=representation'
      });
      if (!linhas.length) throw new Error('Pedido não encontrado ou sem permissão.');
    },
    async atualizarProduto(id, mudancas) {
      const linhas = await chamar(`/rest/v1/produtos?id=eq.${encodeURIComponent(id)}`, {
        metodo: 'PATCH', corpo: mudancas, autenticado: true, prefer: 'return=representation'
      });
      if (!linhas.length) throw new Error('Produto não encontrado no banco. Rode o schema.sql.');
    }
  };

  // ---------- demonstração (localStorage) ----------
  const PEDIDOS = 'cds-demo-pedidos', AJUSTES = 'cds-demo-produtos', FRETES = 'cds-demo-fretes', PIX = 'cds-demo-pix', ESTOQUE = 'cds-demo-estoque';
  // Mesmas regras de baixar_estoque e devolver_estoque em supabase/schema.sql.
  const chaveEstoque = i => i.produto_id + '|' + (i.variacao || '');
  function baixarDemo(itens) {
    const estoque = ler(ESTOQUE, {});
    for (const i of itens) {
      const k = chaveEstoque(i), nome = i.nome + (i.variacao ? ` (${i.variacao})` : '');
      if (i.baixado || (estoque[k] ?? null) === null) continue;
      if (estoque[k] === 0) throw new Error(`Produto esgotado: ${nome}.`);
      if (estoque[k] < i.quantidade) throw new Error(`Estoque insuficiente de ${nome}. Unidades disponíveis: ${estoque[k]}.`);
      estoque[k] -= i.quantidade; i.baixado = true;
    }
    gravar(ESTOQUE, estoque);
  }
  function devolverDemo(itens) {
    const estoque = ler(ESTOQUE, {});
    for (const i of itens) {
      const k = chaveEstoque(i);
      if (i.baixado && (estoque[k] ?? null) !== null) estoque[k] += i.quantidade;
      i.baixado = false;
    }
    gravar(ESTOQUE, estoque);
  }

  const demo = {
    async listarProdutos() {
      const ajustes = ler(AJUSTES, {});
      return window.PRODUTOS.map(p => ({ id: p.id, preco: p.preco, disponivel: true, ...ajustes[p.id] }));
    },
    async criarPedido(p) {
      const pedidos = ler(PEDIDOS, []);
      const existente = pedidos.find(x => x.id === p.id);
      if (existente) return { numero: existente.numero, total: existente.total };
      const precos = Object.fromEntries((await demo.listarProdutos()).map(x => [x.id, x]));
      const itens = p.itens.map(i => {
        if (!precos[i.produto_id]?.disponivel || precos[i.produto_id].preco === null) throw new Error('Um dos produtos está esgotado.');
        return {
          ...i, nome: window.PRODUTOS.find(x => x.id === i.produto_id).nome,
          preco_unitario: precos[i.produto_id].preco
        };
      });
      const escolhido = window.frete.opcoes(await demo.listarFretes(), p.cep, itens).find(f => f.servico === p.frete_servico);
      if (!escolhido) throw new Error('Escolha uma opção de frete válida para o seu CEP.');
      const { maior_idade, total_esperado, ...dados } = p;
      const pedido = {
        ...dados, numero: Math.max(0, ...pedidos.map(x => x.numero)) + 1, criado_em: new Date().toISOString(),
        nota_interna: '', rastreio: '', status: 'novo', itens,
        frete_prazo: escolhido.prazo, frete_valor: escolhido.valor,
        total: (itens.reduce((s, i) => s + centavos(i.preco_unitario) * i.quantidade, 0) + centavos(escolhido.valor)) / 100
      };
      if (centavos(total_esperado) !== centavos(pedido.total)) {
        throw new Error('Os preços foram atualizados. Recarregue a página e confira o novo total.');
      }
      baixarDemo(itens);
      gravar(PEDIDOS, [pedido, ...pedidos]);
      return { numero: pedido.numero, total: pedido.total };
    },
    async consultarPedido(id) {
      const p = ler(PEDIDOS, []).find(x => x.id === id);
      if (!p) return null;
      const pix = ler(PIX, {});
      return { ...p, pix: p.status === 'novo' && pix.pix_chave ? { chave: pix.pix_chave, nome: pix.pix_nome, cidade: pix.pix_cidade } : null };
    },
    async consultarEstoque() { return (await demo.lerEstoque()).filter(e => e.quantidade !== null).map(e => ({ ...e, quantidade: Math.min(20, e.quantidade) })); },
    async lerEstoque() {
      const estoque = ler(ESTOQUE, {});
      return window.PRODUTOS.flatMap(p => (p.variacoes || ['']).map(variacao =>
        ({ produto_id: p.id, variacao, quantidade: estoque[chaveEstoque({ produto_id: p.id, variacao })] ?? null })));
    },
    async salvarEstoque(id, variacao, quantidade, anterior) {
      const estoque = ler(ESTOQUE, {}), k = chaveEstoque({ produto_id: id, variacao });
      if ((estoque[k] ?? null) !== anterior) throw new Error(ESTOQUE_MUDOU);
      gravar(ESTOQUE, { ...estoque, [k]: quantidade });
    },
    async cobrarPix() { return { modo: 'manual' }; },
    async estadoPix() { return 'desligado'; },
    async listarFretes() { return ler(FRETES, window.FRETES); },
    async atualizarFrete(regiao, servico, mudancas) {
      gravar(FRETES, ler(FRETES, window.FRETES).map(f => f.regiao === regiao && f.servico === servico ? { ...f, ...mudancas } : f));
    },
    async lerPix() { return ler(PIX, { pix_chave: '', pix_nome: '', pix_cidade: '' }); },
    async salvarPix(pix) { gravar(PIX, pix); },
    async entrar() { return { faltaCodigo: false }; }, async sair() {}, logado: () => true, async conferirAdmin() {},
    async segundoFatorAtivo() { return false; },
    async listarPedidos() { return ler(PEDIDOS, []).sort((a, b) => b.numero - a.numero); },
    async atualizarPedido(id, mudancas) {
      const pedidos = ler(PEDIDOS, []), p = pedidos.find(x => x.id === id);
      if (!p) throw new Error('Pedido não encontrado.');
      const antes = p.status, depois = mudancas.status ?? antes;
      if (antes !== 'cancelado' && depois === 'cancelado') devolverDemo(p.itens);
      if (antes === 'cancelado' && depois !== 'cancelado') baixarDemo(p.itens);
      Object.assign(p, mudancas);
      gravar(PEDIDOS, pedidos);
    },
    async atualizarProduto(id, mudancas) {
      const ajustes = ler(AJUSTES, {});
      ajustes[id] = { ...ajustes[id], ...mudancas };
      gravar(AJUSTES, ajustes);
    },
    // Pedidos fictícios, só para apresentar a dashboard.
    carregarExemplos() {
      const nomes = ['Cliente Exemplo A', 'Cliente Exemplo B', 'Cliente Exemplo C', 'Cliente Exemplo D', 'Cliente Exemplo E'];
      const status = ['entregue', 'entregue', 'enviado', 'confirmado', 'entregue', 'cancelado'];
      const atuais = ler(PEDIDOS, []).filter(p => !p.exemplo);
      let numero = Math.max(0, ...atuais.map(p => p.numero));
      const exemplos = Array.from({ length: 36 }, (_, i) => {
        const dias = Math.round((35 - i) * 1.7);
        const quando = new Date(); quando.setDate(quando.getDate() - dias);
        quando.setHours(9 + (i * 5) % 10, (i * 13) % 60, 0, 0);
        if (quando > new Date()) quando.setTime(Date.now() - 60000);
        const itens = [window.PRODUTOS[(i * 3) % 8], ...(i % 3 === 0 ? [window.PRODUTOS[(i * 3 + 1) % 8]] : [])]
          .map((p, k) => ({
            produto_id: p.id, nome: p.nome, preco_unitario: p.preco,
            variacao: p.variacoes ? p.variacoes[i % 3] : '', quantidade: k === 0 && i % 5 === 0 ? 2 : 1
          }));
        return {
          id: novoId(), numero: ++numero, exemplo: true, criado_em: quando.toISOString(),
          cliente: nomes[i % 5], telefone: '61900000000',
          cep: '70040010', rua: 'Rua de exemplo', numero_casa: '1', complemento: '', bairro: 'Centro', cidade: 'Brasília', uf: 'DF',
          frete_servico: 'PAC', frete_prazo: 5, frete_valor: 25.8, rastreio: '', observacao: '', nota_interna: '',
          status: i > 32 ? 'novo' : status[i % 6], itens,
          total: (itens.reduce((s, x) => s + centavos(x.preco_unitario) * x.quantidade, 0) + 2580) / 100
        };
      });
      gravar(PEDIDOS, [...atuais, ...exemplos]);
    },
    limparExemplos() { gravar(PEDIDOS, ler(PEDIDOS, []).filter(p => !p.exemplo)); }
  };

  window.api = { ...(online ? remoto : demo), online, novoId };
})();
