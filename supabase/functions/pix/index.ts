// Cobrança Pix pelo Mercado Pago, com confirmação automática.
// Publicada como Edge Function "pix" no Supabase, com verify_jwt desligado (o Mercado Pago não tem login).
//
// Segredo necessário (Edge Functions > Secrets): MP_ACCESS_TOKEN. Sem ele, a loja usa a chave Pix manual.
//
// Três usos:
//   { pedido: "<uuid>" }   página do pedido: devolve o código Pix ou avisa que já foi pago
//   { acao: "estado" }     dashboard (só administrador): diz se o Mercado Pago está ligado
//   ?origem=mp             aviso do Mercado Pago de que um pagamento mudou
//
// O conteúdo do aviso nunca é aceito como prova: o pagamento é sempre consultado na API do Mercado Pago.

const MP = 'https://api.mercadopago.com';
const BANCO = Deno.env.get('SUPABASE_URL')!;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const CORS = {
  'Access-Control-Allow-Origin': 'https://djunera.github.io', // troque se o site mudar de endereço
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const responder = (dados: unknown, status = 200) =>
  new Response(JSON.stringify(dados), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

function chaveSecreta(): string {
  const novas = Deno.env.get('SUPABASE_SECRET_KEYS');
  return (novas && JSON.parse(novas).default) || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
}

async function banco(caminho: string, metodo = 'GET', corpo?: unknown) {
  const chave = chaveSecreta();
  const headers: Record<string, string> = { apikey: chave, 'Content-Type': 'application/json', Prefer: 'return=representation' };
  if (chave.startsWith('eyJ')) headers.Authorization = `Bearer ${chave}`; // só a chave antiga é um JWT
  const r = await fetch(`${BANCO}/rest/v1/${caminho}`, {
    method: metodo, headers, body: corpo === undefined ? undefined : JSON.stringify(corpo)
  });
  if (!r.ok) throw new Error(`Banco respondeu ${r.status}: ${await r.text()}`);
  return r.json();
}

async function permitido(req: Request, uso: string, maximo: number) {
  const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? '';
  return await banco('rpc/permitir_acesso', 'POST', { p_chave: `${uso}:${ip}`, p_max: maximo, p_segundos: 600 });
}

async function mercadoPago(token: string, caminho: string, corpo?: unknown, idempotencia?: string) {
  const r = await fetch(MP + caminho, {
    method: corpo ? 'POST' : 'GET',
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: `Bearer ${token}`, 'Content-Type': 'application/json',
      ...(idempotencia ? { 'X-Idempotency-Key': idempotencia } : {})
    },
    body: corpo ? JSON.stringify(corpo) : undefined
  });
  const dados = await r.json().catch(() => null);
  if (!r.ok) {
    const erro = new Error(`Mercado Pago respondeu ${r.status}: ${dados?.message ?? ''}`) as Error & { status: number };
    erro.status = r.status;
    throw erro;
  }
  return dados;
}

const centavos = (v: unknown) => Math.round(Number(v) * 100);

// Grava o pagamento no pedido. Devolve true se ele estiver pago.
async function registrar(pagamento: any): Promise<boolean> {
  const id = String(pagamento.external_reference ?? '');
  if (!UUID.test(id)) return false; // pagamento da mesma conta que não é desta loja
  const [pedido] = await banco(`pedidos?id=eq.${id}&select=id,total,pago_em`);
  if (!pedido) return false;

  if (pagamento.status !== 'approved') {
    // Estorno ou contestação de um pedido já pago: só avisa na dashboard, quem decide é o dono.
    if (pedido.pago_em && ['refunded', 'charged_back', 'in_mediation'].includes(pagamento.status)) {
      await banco(`pedidos?id=eq.${id}&mp_id=eq.${Number(pagamento.id)}`, 'PATCH', { mp_status: pagamento.status });
    }
    return false;
  }
  if (pagamento.currency_id !== 'BRL' || centavos(pagamento.transaction_amount) !== centavos(pedido.total)) {
    console.error(`Pagamento ${pagamento.id} com valor diferente do pedido ${id}. Confira manualmente.`);
    return false;
  }
  await banco(`pedidos?id=eq.${id}&pago_em=is.null`, 'PATCH', {
    pago_em: new Date().toISOString(), mp_id: pagamento.id, mp_status: 'approved'
  });
  // Só avança quem ainda esperava o Pix: um pedido cancelado continua cancelado, marcado como pago.
  await banco(`pedidos?id=eq.${id}&status=eq.novo`, 'PATCH', { status: 'confirmado' });
  return true;
}

const codigoDe = (pagamento: any) => pagamento?.point_of_interaction?.transaction_data?.qr_code;

async function cobrar(id: string, token: string | undefined) {
  const [pedido] = await banco(`pedidos?id=eq.${id}&select=id,numero,total,status,email,pago_em,mp_id`);
  if (!pedido) return responder({ message: 'Pedido não encontrado.' }, 404);
  if (pedido.pago_em || pedido.status !== 'novo') return responder({ modo: 'encerrado' });
  if (!token || !pedido.email) return responder({ modo: 'manual' }); // o Mercado Pago exige o e-mail de quem paga

  if (pedido.mp_id) {
    const atual = await mercadoPago(token, `/v1/payments/${pedido.mp_id}`);
    if (await registrar(atual)) return responder({ modo: 'encerrado' });
    if (atual.status === 'approved') return responder({ modo: 'conferir' }); // valor divergente: não cobrar de novo
    if (atual.status === 'pending' && codigoDe(atual)) return responder({ modo: 'automatico', codigo: codigoDe(atual) });
  }

  // Primeira cobrança, ou a anterior venceu. A chave de idempotência evita duas cobranças em cliques simultâneos.
  const vence = new Date(Date.now() + 24 * 3600e3 - 3 * 3600e3).toISOString().replace('Z', '-03:00');
  const novo = await mercadoPago(token, '/v1/payments', {
    transaction_amount: Number(pedido.total),
    description: `Clube da Sobrevivência, pedido ${pedido.numero}`,
    payment_method_id: 'pix',
    external_reference: pedido.id,
    notification_url: `${BANCO}/functions/v1/pix?origem=mp`,
    date_of_expiration: vence,
    payer: { email: pedido.email }
  }, `${pedido.id}-${pedido.mp_id ?? 0}`);
  if (!codigoDe(novo)) throw new Error(`Pagamento ${novo?.id} criado sem código Pix (${novo?.status}).`);
  await banco(`pedidos?id=eq.${pedido.id}&pago_em=is.null`, 'PATCH', { mp_id: novo.id, mp_status: novo.status });
  return responder({ modo: 'automatico', codigo: codigoDe(novo) });
}

async function estado(req: Request, token: string | undefined) {
  const r = await fetch(`${BANCO}/rest/v1/rpc/is_admin`, {
    method: 'POST', body: '{}',
    headers: {
      apikey: req.headers.get('apikey') ?? '', Authorization: req.headers.get('authorization') ?? '',
      'Content-Type': 'application/json'
    }
  });
  if (!r.ok || (await r.json()) !== true) return responder({ message: 'Somente o administrador.' }, 403);
  if (!token) return responder({ estado: 'desligado' });
  try {
    await mercadoPago(token, '/users/me');
    return responder({ estado: token.startsWith('TEST-') ? 'teste' : 'ligado' });
  } catch (e) {
    console.error(e);
    return responder({ estado: 'erro' });
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder({ message: 'Use POST.' }, 405);
  const token = Deno.env.get('MP_ACCESS_TOKEN')?.trim();
  const url = new URL(req.url);
  const corpo = await req.json().catch(() => ({}));

  try {
    if (url.searchParams.get('origem') === 'mp') {
      const tipo = corpo?.type ?? url.searchParams.get('type') ?? url.searchParams.get('topic');
      const id = String(corpo?.data?.id ?? url.searchParams.get('data.id') ?? url.searchParams.get('id') ?? '');
      if (!token || tipo !== 'payment' || !/^\d{1,18}$/.test(id)) return responder({ ok: true });
      if (!await permitido(req, 'aviso', 300)) return responder({ message: 'Muitas requisições.' }, 429);
      try {
        await registrar(await mercadoPago(token, `/v1/payments/${id}`));
      } catch (e) {
        if ((e as { status?: number }).status !== 404) throw e; // 404: aviso de teste ou inventado
      }
      return responder({ ok: true });
    }
    if (corpo?.acao === 'estado') return await estado(req, token);
    if (!UUID.test(String(corpo?.pedido ?? ''))) return responder({ message: 'Pedido inválido.' }, 400);
    if (!await permitido(req, 'pix', 60)) return responder({ message: 'Muitas requisições. Aguarde alguns minutos.' }, 429);
    return await cobrar(corpo.pedido, token);
  } catch (e) {
    console.error(e); // detalhes só no log; erro 500 faz o Mercado Pago reenviar o aviso
    return responder({ message: 'Não foi possível falar com o serviço de pagamento agora.' }, 500);
  }
});
