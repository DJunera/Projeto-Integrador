// Camada de dados: usa o Supabase quando configurado; senão, o localStorage (demonstração).
// Também guarda as funções de formatação usadas pela loja e pela dashboard.
(function () {
  const { supabaseUrl, supabaseKey } = window.CONFIG;
  const online = Boolean(supabaseUrl && supabaseKey);
  const base = supabaseUrl.replace(/\/+$/, '');

  // ---------- utilidades ----------
  const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  window.fmt = {
    moeda: v => moeda.format(Number(v) || 0),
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

  // ---------- Supabase ----------
  const CHAVE_SESSAO = 'cds-sessao';
  let sessao = null;
  try { sessao = JSON.parse(sessionStorage.getItem(CHAVE_SESSAO)); } catch { /* sem sessão */ }

  function salvarSessao(s) {
    sessao = s && {
      token: s.access_token, refresh: s.refresh_token,
      expira: Date.now() + (s.expires_in - 60) * 1000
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
    }).then(salvarSessao).catch(e => {
      if (!e.status) throw e;            // queda de internet não encerra a sessão
      salvarSessao(null); throw sessaoExpirada();
    }).finally(() => { renovando = null; });
    await renovando;
    return sessao.token;
  }

  const remoto = {
    async listarProdutos() {
      return chamar('/rest/v1/produtos?select=id,preco,disponivel');
    },
    async criarPedido(p) {
      return chamar('/rest/v1/rpc/criar_pedido', {
        metodo: 'POST',
        corpo: {
          p_id: p.id, p_cliente: p.cliente, p_telefone: p.telefone, p_local: p.local,
          p_pagamento: p.pagamento, p_observacao: p.observacao,
          p_maior_idade: p.maiorIdade, p_itens: p.itens
        }
      });
    },
    async entrar(email, senha) {
      salvarSessao(await chamar('/auth/v1/token?grant_type=password', {
        metodo: 'POST', corpo: { email, password: senha }
      }));
      const admin = await chamar('/rest/v1/rpc/is_admin', { metodo: 'POST', corpo: {}, autenticado: true });
      if (!admin) {
        salvarSessao(null);
        throw new Error('Esta conta não tem permissão de administrador.');
      }
    },
    async sair() {
      try { await chamar('/auth/v1/logout', { metodo: 'POST', corpo: {}, autenticado: true }); } catch { /* sai mesmo assim */ }
      salvarSessao(null);
    },
    logado: () => Boolean(sessao),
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
  const PEDIDOS = 'cds-demo-pedidos', AJUSTES = 'cds-demo-produtos';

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
        if (!precos[i.produto_id]?.disponivel) throw new Error('Um dos produtos está esgotado.');
        return {
          ...i, nome: window.PRODUTOS.find(x => x.id === i.produto_id).nome,
          preco_unitario: precos[i.produto_id].preco
        };
      });
      const agora = new Date().toISOString();
      const pedido = {
        id: p.id, numero: Math.max(0, ...pedidos.map(x => x.numero)) + 1, criado_em: agora,
        cliente: p.cliente, telefone: p.telefone, local: p.local, pagamento: p.pagamento,
        observacao: p.observacao, nota_interna: '', status: 'novo', itens,
        total: itens.reduce((s, i) => s + centavos(i.preco_unitario) * i.quantidade, 0) / 100
      };
      gravar(PEDIDOS, [pedido, ...pedidos]);
      return { numero: pedido.numero, total: pedido.total };
    },
    async entrar() {}, async sair() {}, logado: () => true,
    async listarPedidos() { return ler(PEDIDOS, []).sort((a, b) => b.numero - a.numero); },
    async atualizarPedido(id, mudancas) {
      gravar(PEDIDOS, ler(PEDIDOS, []).map(p => p.id === id ? { ...p, ...mudancas } : p));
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
      const formas = ['Pix', 'Cartão', 'Dinheiro'];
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
          cliente: nomes[i % 5], telefone: '61900000000', local: 'Endereço de exemplo',
          pagamento: formas[i % 3], observacao: '', nota_interna: '',
          status: i > 32 ? 'novo' : status[i % 6], itens,
          total: itens.reduce((s, x) => s + centavos(x.preco_unitario) * x.quantidade, 0) / 100
        };
      });
      gravar(PEDIDOS, [...atuais, ...exemplos]);
    },
    limparExemplos() { gravar(PEDIDOS, ler(PEDIDOS, []).filter(p => !p.exemplo)); }
  };

  window.api = { ...(online ? remoto : demo), online, novoId };
})();
