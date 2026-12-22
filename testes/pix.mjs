// Testa supabase/functions/pix/index.ts com banco e Mercado Pago simulados.
const env = { SUPABASE_URL: 'http://db', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}' };
let h; globalThis.Deno = { env: { get: k => env[k] }, serve: f => { h = f; } };
const ID = '6de4d4e8-ea22-451a-b690-75f1453b8cc2', novo = () => ({ id: ID, numero: 7, total: 91.7, status: 'novo', email: 'a@b.co', pago_em: null, mp_id: null, mp_status: '' });
let livre = true, chamadas = [], ped, pagos, criados, chaves, mpFora = false, seq;
const J = (d, s = 200) => new Response(JSON.stringify(d), { status: s });
globalThis.fetch = async (u, o = {}) => {
  u = new URL(u);
  if (u.host === 'db') {
    if (u.pathname.endsWith('is_admin')) return J(o.headers.Authorization === 'Bearer admin');
    if (o.headers.apikey !== 'sb_secret_x' || o.headers.Authorization) return J({}, 401);
    if (u.pathname.endsWith('permitir_acesso')) { chamadas.push(JSON.parse(o.body)); return J(livre); }
    const bate = [...u.searchParams].every(([k, v]) => k === 'select' || (v === 'is.null' ? ped[k] === null : String(ped[k]) === v.slice(3)));
    if (!bate) return J([]);
    if (o.method === 'PATCH') Object.assign(ped, JSON.parse(o.body));
    return J([{ ...ped }]);
  }
  if (mpFora) return J({ message: 'fora' }, 503);
  if (o.headers.Authorization !== 'Bearer tok') return J({ message: 'invalid' }, 401);
  if (u.pathname === '/users/me') return J({ id: 1 });
  if (o.method === 'POST') {
    const k = o.headers['X-Idempotency-Key']; if (chaves[k]) return J(chaves[k]);
    const b = JSON.parse(o.body); criados.push(b);
    const p = { id: ++seq, status: 'pending', currency_id: 'BRL', ...b, point_of_interaction: { transaction_data: { qr_code: 'PIX' + seq } } };
    pagos[p.id] = p; return J(chaves[k] = p, 201);
  }
  const p = pagos[u.pathname.split('/').pop()]; return p ? J(p) : J({ message: 'nf' }, 404);
};
console.error = () => {};
await import(new URL('../supabase/functions/pix/index.ts', import.meta.url).href);
let falhas = 0;
const ok = (n, c, x) => { if (!c) falhas++; console.log(c ? 'ok   ' : 'FALHA', n, c ? '' : JSON.stringify(x)); };
const req = async (corpo, q = '', hd = {}) => { const r = await h(new Request('http://f/pix' + q, { method: 'POST', body: JSON.stringify(corpo), headers: { apikey: 'pub', ...hd } })); return { s: r.status, ...(await r.json()) }; };
const aviso = id => req({ type: 'payment', data: { id: String(id) } }, '?origem=mp&type=payment');
const zera = () => { ped = novo(); pagos = {}; criados = []; chaves = {}; seq = 100; mpFora = false; };
let r;
zera(); r = await req({ pedido: ID }); ok('sem token = manual', r.modo === 'manual', r);
env.MP_ACCESS_TOKEN = 'tok';
r = await req({ pedido: ID }); ok('cria cobranca', r.modo === 'automatico' && r.codigo === 'PIX101' && ped.mp_id === 101, [r, ped]);
ok('valor/ref/vencimento', criados[0].transaction_amount === 91.7 && criados[0].external_reference === ID && /T.*\.\d{3}-03:00$/.test(criados[0].date_of_expiration) && Math.abs(new Date(criados[0].date_of_expiration) - Date.now() - 864e5) < 5000, criados[0]);
r = await req({ pedido: ID }); ok('reabrir reaproveita', r.codigo === 'PIX101' && criados.length === 1, r);
await aviso(101); ok('aviso forjado (pendente) nao paga', ped.status === 'novo' && !ped.pago_em, ped);
r = await aviso(999); ok('pagamento inexistente = 200', r.s === 200 && ped.status === 'novo', r);
pagos[101].status = 'approved'; r = await aviso(101); ok('aprovado vira Pago', ped.status === 'confirmado' && ped.pago_em && ped.mp_status === 'approved', ped);
const quando = ped.pago_em; ped.status = 'enviado'; await aviso(101); ok('aviso repetido nao regride', ped.status === 'enviado' && ped.pago_em === quando, ped);
r = await req({ pedido: ID }); ok('pago nao cobra de novo', r.modo === 'encerrado' && criados.length === 1, r);
pagos[101].status = 'refunded'; await aviso(101); ok('estorno marcado', ped.mp_status === 'refunded' && ped.status === 'enviado', ped);
zera(); await req({ pedido: ID }); Object.assign(pagos[101], { status: 'approved', transaction_amount: 1 }); await aviso(101); ok('valor menor nao paga', ped.status === 'novo' && !ped.pago_em, ped);
r = await req({ pedido: ID }); ok('valor divergente = conferir', r.modo === 'conferir' && criados.length === 1, r);
zera(); await req({ pedido: ID }); pagos[101].status = 'approved'; r = await req({ pedido: ID }); ok('sem aviso, a pagina confirma', r.modo === 'encerrado' && ped.status === 'confirmado', [r, ped]);
zera(); await req({ pedido: ID }); pagos[101].status = 'cancelled'; r = await req({ pedido: ID }); ok('vencido gera outro', r.codigo === 'PIX102' && ped.mp_id === 102, r);
zera(); await req({ pedido: ID }); ped.status = 'cancelado'; pagos[101].status = 'approved'; await aviso(101); ok('pago apos cancelar', ped.status === 'cancelado' && ped.pago_em, ped);
zera(); await Promise.all([req({ pedido: ID }), req({ pedido: ID })]); ok('simultaneo = 1 cobranca', criados.length === 1, criados.length);
zera(); await req({ pedido: ID }); pagos[101].external_reference = 'outra coisa'; pagos[101].status = 'approved'; r = await aviso(101); ok('pagamento de fora ignorado', r.s === 200 && ped.status === 'novo', r);
zera(); ped.email = ''; r = await req({ pedido: ID }); ok('sem email = manual', r.modo === 'manual', r);
zera(); mpFora = true; r = await req({ pedido: ID }); ok('MP fora = 500 sem detalhe', r.s === 500 && !/fora/.test(r.message), r);
r = await aviso(101); ok('aviso com MP fora = 500 (reenvia)', r.s === 500, r);
zera(); r = await req({ pedido: 'x' }); ok('id invalido', r.s === 400, r);
r = await req({ pedido: '11111111-1111-1111-1111-111111111111' }); ok('pedido inexistente', r.s === 404, r);
r = await req({ acao: 'estado' }); ok('estado exige admin', r.s === 403, r);
r = await req({ acao: 'estado' }, '', { authorization: 'Bearer admin' }); ok('estado ligado', r.estado === 'ligado', r);
env.MP_ACCESS_TOKEN = 'ruim'; r = await req({ acao: 'estado' }, '', { authorization: 'Bearer admin' }); ok('token ruim = erro', r.estado === 'erro', r);
env.MP_ACCESS_TOKEN = 'tok'; zera(); livre = false;
r = await req({ pedido: ID }); ok('excesso = 429 sem cobrar', r.s === 429 && !criados.length, r);
r = await aviso(1); ok('excesso de avisos = 429', r.s === 429, r);
livre = true; chamadas = []; await req({ pedido: ID }, '', { 'cf-connecting-ip': '203.0.113.7' });
ok('limite por conexao', chamadas[0]?.p_chave === 'pix:203.0.113.7' && chamadas[0].p_max === 60, chamadas);
const pre = await h(new Request('http://f/pix', { method: 'OPTIONS' }));
ok('CORS so para a loja', pre.headers.get('access-control-allow-origin') === 'https://djunera.github.io');
console.log('falhas:', falhas);
process.exit(falhas ? 1 : 0);
