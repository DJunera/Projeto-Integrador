// Catálogo da loja. Para um produto novo: adicione aqui, crie a página em
// Produtos/ (copie uma existente e troque o data-produto) e, com o Supabase
// ligado, insira também uma linha na tabela "produtos".
// preco: null = aparece como "Em breve" e não pode ser comprado até ganhar um preço.
// Com o Supabase ligado, preço e disponibilidade vêm do banco (editáveis na dashboard).
window.CATEGORIAS = {
  laminas: 'Facas e canivetes',
  equipamentos: 'Mochilas e acessórios',
  socorros: 'Primeiros socorros',
  pesca: 'Pesca',
  defesa: 'Defesa pessoal'
};

window.PRODUTOS = [
  {
    id: 'canivete-tatico', nome: 'Canivete Tático', preco: 69.99,
    categoria: 'laminas', restrito: true, pagina: 'canivete-tatico.html',
    imagens: ['canivete tatico.webp', 'canivete tatico 2.jpg', 'canivete tatico 3.jpg'],
    descricao: 'Compacto, leve e afiado, o Canivete Tático é a escolha certa para quem busca utilidade e resistência. Perfeito para acampamentos, defesa e uso cotidiano.'
  },
  {
    id: 'faca-xingu', nome: 'Faca Xingu', preco: 65.90,
    categoria: 'laminas', restrito: true, pagina: 'faca-xingu.html',
    imagens: ['faca xingu.jpg', 'faca xingu 2.png', 'faca xingu 3.png'],
    descricao: 'Robusta e confiável, a Faca Xingu é ideal para caça, trilhas e bushcraft. Sua lâmina durável e o cabo ergonômico garantem firmeza e segurança no manuseio.'
  },
  {
    id: 'mochila-tatica', nome: 'Mochila Tática', preco: 210.00,
    categoria: 'equipamentos', volumoso: true, pagina: 'Mochila-Tatica.html',
    imagens: ['mochila_tatica_militar_preto_ref_900d_b4101_2_bra_2425_1_7730809d052e7bd6d444bd2ae4abe139.webp'],
    descricao: 'Amplo espaço interno e alta resistência, ideal para operações, acampamentos e trilhas longas. O design modular permite adicionar acessórios e organizar os equipamentos com facilidade.'
  },
  {
    id: 'pulseira-paracord', nome: 'Pulseira Paracord', preco: 35.00,
    categoria: 'equipamentos', pagina: 'pulseira-paracord.html',
    imagens: ['pulseira_de_sobrevivencia_tatica_paracord_iniciador_de_fogo_ntk_action_cord_5071_1_8d4edd294f1f0f17e59f142ff84f714e.webp'],
    descricao: 'Item essencial de sobrevivência, combina estilo e utilidade. Feita com corda de alta resistência, pode ser usada em emergências, montagens de abrigo e reparos rápidos.'
  },
  {
    id: 'oculos-tatico', nome: 'Óculos Tático', preco: 55.90,
    categoria: 'equipamentos', pagina: 'oculos-tático.html',
    imagens: ['oculos.jpg'],
    descricao: 'Proteção ocular contra impactos e raios UV. Leve e confortável, é perfeito para tiro esportivo, airsoft e uso em ambientes exigentes.'
  },
  {
    id: 'bone-tatico', nome: 'Boné Tático', preco: 45.00,
    categoria: 'equipamentos', pagina: 'bone.html',
    imagens: ['bone camuflado.jpeg', 'bone caqui.jpeg', 'bone preto.jpeg'],
    variacoes: ['Camuflado', 'Caqui', 'Preto'], // mesma ordem das imagens
    descricao: 'Confortável e estiloso, protege contra o sol e completa o visual de campo. Ajuste traseiro e tecido durável, para o dia a dia ou atividades ao ar livre.'
  },
  {
    id: 'kit-aph', nome: 'Kit de APH Tático e Torniquete', preco: 199.90,
    categoria: 'socorros', pagina: 'kit-de-aph.html',
    imagens: ['kit-aph-profissional-completo-rhino-rescue-ifak-1--3--cbu9bm1hsq.webp', 'kit aph tático 2.jpeg', 'kit aph tático 3.jpg'],
    descricao: 'Completo e funcional, contém os principais itens para atendimento emergencial em campo. Acompanha torniquete e bolsa modular resistente.'
  },
  {
    id: 'push-dagger', nome: 'Push Dagger', preco: 35.00,
    categoria: 'laminas', restrito: true, pagina: 'push-dagger.html',
    imagens: ['push dagger 3.jpeg', 'push dagger 1.jpeg', 'push dagger 2.jpeg', 'push dagger 4.jpeg'],
    descricao: 'Pequeno, discreto e potente, o Push Dagger é ideal para defesa e uso tático. Sua empunhadura ergonômica garante precisão e firmeza em qualquer situação.'
  },
  {
    id: 'kit-torniquete', nome: 'Kit Torniquete', preco: null,
    categoria: 'socorros', pagina: 'kit-torniquete.html',
    imagens: ['kit torniquete.jpeg'],
    descricao: 'Kit compacto com torniquete, tesoura de resgate, marcador e bolsa para levar tudo junto.'
  },
  {
    id: 'torniquete-desmodus', nome: 'Torniquete T-APH Desmodus', preco: null,
    categoria: 'socorros', pagina: 'torniquete-desmodus.html',
    imagens: ['torniquete.jpeg'],
    descricao: 'Torniquete de aplicação pré-hospitalar T-APH Tático, da Desmodus.'
  },
  {
    id: 'spray-defesa', nome: 'Spray de Defesa CP25', preco: null,
    categoria: 'defesa', restrito: true, pagina: 'spray-defesa.html',
    imagens: ['spray gengibre.jpeg'],
    descricao: 'Spray de autodefesa CP25, da Desmodus. Compacto para levar na bolsa ou na mochila.'
  },
  {
    id: 'bastao-retratil', nome: 'Bastão Retrátil', preco: null,
    categoria: 'defesa', restrito: true, pagina: 'bastao-retratil.html',
    imagens: ['bastão retratil.jpeg'],
    descricao: 'Bastão retrátil flexível da Desmodus, com cordão para o pulso.'
  },
  {
    id: 'isca-lamazon', nome: 'Isca Lamazon', preco: null,
    categoria: 'pesca', pagina: 'isca-lamazon.html',
    imagens: ['iscas 2.jpeg', 'iscas 1.jpeg', 'iscas 3.jpeg'],
    descricao: 'Isca artificial em formato de peixe, com cores vivas e garateias.'
  },
  {
    id: 'isca-soft-bait', nome: 'Isca Soft Bait', preco: null,
    categoria: 'pesca', pagina: 'isca-soft-bait.html',
    imagens: ['isca soft bait.jpeg'],
    descricao: 'Pacote de iscas artificiais macias Soft Bait, da Maruri.'
  },
  {
    id: 'isca-frog', nome: 'Isca Frog', preco: null,
    categoria: 'pesca', pagina: 'isca-frog.html',
    imagens: ['isca sapo.jpeg'],
    descricao: 'Isca artificial em formato de sapo, com cauda de franjas.'
  },
  {
    id: 'estojo-tartaruga', nome: 'Estojo Tartaruga', preco: null,
    categoria: 'pesca', pagina: 'estojo-tartaruga.html',
    imagens: ['estojo tartaruga 2.jpeg', 'estojo tartaruga.jpeg'],
    descricao: 'Estojo em formato de casco de tartaruga, com divisórias para organizar iscas e acessórios de pesca.'
  },
  {
    id: 'snap-pesca', nome: 'Snap de Pesca nº 2', preco: null,
    categoria: 'pesca', pagina: 'snap-pesca.html',
    imagens: ['snap de pesca.jpeg'],
    descricao: 'Pacote com 10 snaps New Hooked nº 2, de 1,6 cm e resistência de 14 kg.'
  },
  {
    id: 'boinha-pesca', nome: 'Boinha de Pesca nº 3', preco: null,
    categoria: 'pesca', pagina: 'boinha-pesca.html',
    imagens: ['boinha de pesca.jpeg'],
    descricao: 'Boinhas de pesca Raju, tamanho nº 3.'
  },
  {
    id: 'facao-tatico', nome: 'Facão Tático', preco: null,
    categoria: 'laminas', restrito: true, pagina: 'facao-tatico.html',
    imagens: ['facão tático.jpeg'],
    descricao: 'Facão com serra no dorso, ponta afilada e cabo envolto em corda, para mato e acampamento.'
  },
  {
    id: 'cobertor-termico', nome: 'Cobertor Térmico', preco: null,
    categoria: 'socorros', pagina: 'cobertor-termico.html',
    imagens: ['cobertor térmico.jpeg'],
    descricao: 'Cobertor térmico de emergência. Dobrado, ocupa pouco espaço na mochila.'
  }
];

// Fretes usados na demonstração e se o banco não responder. Mesmos valores de supabase/schema.sql.
window.FRETES = [
  { regiao: 'DF', servico: 'PAC', preco_pequeno: 25.8, preco_grande: 29.7, prazo: 5 },
  { regiao: 'DF', servico: 'SEDEX', preco_pequeno: 27.6, preco_grande: null, prazo: 1 },
  { regiao: 'Centro-Oeste', servico: 'PAC', preco_pequeno: 29.8, preco_grande: 34.1, prazo: 5 },
  { regiao: 'Centro-Oeste', servico: 'SEDEX', preco_pequeno: 34, preco_grande: null, prazo: 1 },
  { regiao: 'Sudeste', servico: 'PAC', preco_pequeno: 34.1, preco_grande: 37.6, prazo: 5 },
  { regiao: 'Sudeste', servico: 'SEDEX', preco_pequeno: 65, preco_grande: null, prazo: 1 },
  { regiao: 'Sul', servico: 'PAC', preco_pequeno: 38, preco_grande: 41.8, prazo: 6 },
  { regiao: 'Sul', servico: 'SEDEX', preco_pequeno: 83.6, preco_grande: null, prazo: 2 },
  { regiao: 'Nordeste', servico: 'PAC', preco_pequeno: 45.5, preco_grande: 49.8, prazo: 6 },
  { regiao: 'Nordeste', servico: 'SEDEX', preco_pequeno: null, preco_grande: null, prazo: 3 },
  { regiao: 'Norte', servico: 'PAC', preco_pequeno: 45.5, preco_grande: 49.8, prazo: 17 },
  { regiao: 'Norte', servico: 'SEDEX', preco_pequeno: 97.3, preco_grande: null, prazo: 2 }
];
