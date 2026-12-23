// Testa JS/api.js com um servidor simulado: login, segundo fator, sessão e paginação.
const vm = require('vm'), fs = require('fs'), dir = __dirname + '/../JS/';
let falhas = 0;
const mem = () => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; }, removeItem: k => { delete m[k]; } }; };
let regra, log = [];
const w = { top: 0, self: 0, CONFIG: { supabaseUrl: 'https://x.supabase.co/', supabaseKey: 'pub' }, PRODUTOS: [] };
const ctx = vm.createContext({ window: w, localStorage: mem(), sessionStorage: mem(), crypto, Intl, AbortController, setTimeout, clearTimeout, console, Date, URL,
  fetch: async (u, o) => { log.push(`${o.method} ${u.replace('https://x.supabase.co', '')} auth=${o.headers.Authorization || '-'} key=${o.headers.apikey}`); const [s, b] = regra(u, o); return { ok: s < 400, status: s, text: async () => b === null ? '' : JSON.stringify(b) }; } });
vm.runInContext(fs.readFileSync(dir + 'api.js', 'utf8'), ctx);
const api = w.api, ver = (n, c) => { if (!c) falhas++; console.log(c ? 'ok  ' : 'FALHA', n); };
const tok = (n, exp = 3600) => [200, { access_token: 'T' + n, refresh_token: 'R' + n, expires_in: exp }];
(async () => {
  ver('online', api.online && !api.logado());
  regra = () => [200, { numero: 7, total: 10 }];
  ver('pedido', (await api.criarPedido({ id: 'a', itens: [] })).numero === 7 && log.at(-1).includes('auth=-'));
  regra = () => [400, { message: 'Invalid login credentials' }];
  ver('senha errada', await api.entrar('a', 'b').catch(e => e.message) === 'Invalid login credentials');
  regra = u => u.includes('token') ? tok(1) : [200, false];
  ver('nao admin barrado', /permissão/.test(await api.entrar('a', 'b').catch(e => e.message)) && !api.logado());
  regra = u => u.includes('token') ? tok(1, 30) : [200, true];     // já nasce vencido: força renovação
  await api.entrar('a', 'b'); ver('login', api.logado());
  let n = 0;
  regra = u => { if (u.includes('refresh_token')) { n++; return tok(2); } const off = +u.match(/offset=(\d+)/)[1]; return [200, Array(off < 1000 ? 500 : 3).fill({ numero: 1 })]; };
  const l = await api.listarPedidos(); ver('renova e pagina 1003', l.length === 1003 && n === 1 && log.at(-1).includes('Bearer T2'));
  regra = () => [200, []]; ver('sem permissao avisa', /permissão/.test(await api.atualizarPedido('i', {}).catch(e => e.message)));
  // estoque
  regra = () => [200, [{}]]; await api.salvarEstoque('bone-tatico', 'Preto', 4, null);
  ver('estoque sem controle vira 4', log.at(-1).includes('variacao=eq.Preto&quantidade=is.null'));
  regra = () => [200, []];
  ver('estoque que mudou nao e sobrescrito', /estoque mudou/.test(await api.salvarEstoque('faca-xingu', '', 4, 5).catch(e => e.message)) && log.at(-1).includes('variacao=eq.&quantidade=eq.5'));
  regra = () => [401, { message: 'JWT expired' }];
  ver('401 encerra', (await api.listarPedidos().catch(e => e)).sessaoExpirada && !api.logado());
  // segundo fator
  const comFator = [200, { access_token: 'A1', refresh_token: 'R', expires_in: 3600, user: { factors: [{ id: 'velho', status: 'unverified' }, { id: 'f1', status: 'verified' }] } }];
  let certo = false;
  regra = u => u.includes('grant_type=password') ? comFator : u.endsWith('/challenge') ? [200, { id: 'c1' }]
    : u.endsWith('/verify') ? (certo ? tok(9) : [422, { msg: 'Invalid TOTP code entered' }]) : [200, true];
  log = [];
  ver('senha certa pede codigo', (await api.entrar('a', 'b')).faltaCodigo === true && !api.logado() && !log.some(l => l.includes('is_admin')));
  ver('codigo errado nao entra', /Invalid TOTP/.test(await api.confirmarCodigo('000000').catch(e => e.message)) && !api.logado());
  certo = true; await api.confirmarCodigo('123456');
  ver('codigo certo entra', api.logado() && log.at(-1).includes('is_admin') && log.at(-1).includes('Bearer T9') && log.some(l => l.includes('/factors/f1/verify')));
  regra = (u, o) => u.endsWith('/user') ? [200, { factors: [{ id: 'velho', status: 'unverified' }] }] : o.method === 'DELETE' ? [200, {}] : [200, { id: 'n1', totp: { uri: 'otpauth://x', secret: 'S' } }];
  const novo = await api.iniciarSegundoFator();
  ver('ativacao limpa sobras', novo.id === 'n1' && novo.segredo === 'S' && log.some(l => l.startsWith('DELETE /auth/v1/factors/velho')));
  regra = () => [200, false];
  ver('sessao sem permissao cai', /permissão/.test(await api.conferirAdmin().catch(e => e.message)) && !api.logado());
  // página aberta dentro de outro site
  const corpo = {}, dentro = { top: 1, self: 2, CONFIG: w.CONFIG };
  try { vm.runInNewContext(fs.readFileSync(dir + 'api.js', 'utf8'), { window: dentro, document: { body: corpo } }); } catch { /* esperado */ }
  ver('nao funciona dentro de outro site', !dentro.api && /diretamente/.test(corpo.textContent));
  console.log('falhas:', falhas);
  process.exit(falhas ? 1 : 0);
})();
