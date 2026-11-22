import { createHash } from 'node:crypto';
// Gera o site estático a partir de dados.mjs. Uso: node build.mjs
// Saída em ./publico (é essa pasta que vai para o servidor/domínio).
// Além do HTML, cada página ganha uma versão em Markdown (index.md) e o site ganha
// llms.txt, llms-full.txt e dados.json — formatos que assistentes de IA e agentes leem melhor.
import { mkdirSync, writeFileSync, cpSync, rmSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { site, diferenciais, lojas, cardapio as cardapioDados, perfis, faq, midia, culinarias, vagas } from './dados.mjs';
import { receitaDe } from './proteina.mjs';

const RAIZ = dirname(fileURLToPath(import.meta.url));
const VERSAO_CSS = createHash('md5').update(readFileSync(new URL('./assets/estilo.css', import.meta.url))).digest('hex').slice(0, 8);
const SAIDA = join(RAIZ, 'publico');
const HOJE = new Date().toISOString().slice(0, 10);

// Cliques do site (ST-2): link do iFood/Keeta (sem ?…) → id da loja no Hub. Vai junto com assets/cliques.js.
const CLIQUES_JS = (() => {
  const c = site.cliques; if (!c || !c.url) return '';
  const links = {};
  const poe = (u, id) => { if (!u || !id) return; try { const x = new URL(u); links[x.origin + x.pathname] = id; } catch (e) {} };
  for (const l of lojas) { const id = c.burger[l.slug]; poe(l.ifood, id); poe(l.keeta, id); }
  for (const m of culinarias) for (const u of m.lojas || []) {
    const id = c.marcas[m.slug] && c.regioes[u.regiao] ? `${c.marcas[m.slug]}-${c.regioes[u.regiao]}` : '';
    poe(u.ifood, id); poe(u.keeta, id);
  }
  return `window.JUST_CLIQUES = ${JSON.stringify({ url: c.url, links })};\n` + readFileSync(join(RAIZ, 'assets/cliques.js'), 'utf8');
})();
const VERSAO_CLIQUES = createHash('md5').update(CLIQUES_JS).digest('hex').slice(0, 8);
const scriptCliques = (base) => (CLIQUES_JS ? `<script src="${base}assets/cliques.js?v=${VERSAO_CLIQUES}" defer></script>` : '') + scriptPixel(base);
// Pixel da Meta (marketing, 16/11): só carrega depois do "Aceitar" no aviso de cookies (assets/consentimento.js).
const scriptPixel = (base) => (site.metaPixel ? `<script src="${base}assets/consentimento.js?v=${createHash('md5').update(readFileSync(join(RAIZ, 'assets/consentimento.js'))).digest('hex').slice(0, 8)}" data-pixel="${site.metaPixel}" data-privacidade="${base}privacidade/" defer></script>` : '');

const DIAS = { Mo: 'Segunda', Tu: 'Terça', We: 'Quarta', Th: 'Quinta', Fr: 'Sexta', Sa: 'Sábado', Su: 'Domingo' };
const DIAS_SCHEMA = { Mo: 'Monday', Tu: 'Tuesday', We: 'Wednesday', Th: 'Thursday', Fr: 'Friday', Sa: 'Saturday', Su: 'Sunday' };

// Robôs de busca e de IA liberados explicitamente quando o site estiver publicado.
const ROBOS_IA = [
  'Googlebot', 'Bingbot', 'Google-Extended', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User',
  'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'PerplexityBot', 'Perplexity-User', 'Applebot', 'Applebot-Extended',
];

const esc = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const abs = (caminho) => site.url + '/' + caminho;
// Título longo: tira o " | Marca" do fim se ainda sobrar um título razoável.
const cabeTitulo = (t) => { if (t.length <= 60) return t; const i = t.lastIndexOf(' | '); return i >= 30 ? t.slice(0, i) : t; };
// Descrição longa: corta no fim de uma frase; sem frase que caiba, numa palavra, com reticências.
const cabeDescricao = (d) => {
  if (!d || d.length <= 158) return d;
  const frase = d.slice(0, 158).lastIndexOf('. ');
  if (frase >= 90) return d.slice(0, frase + 1);
  const esp = d.slice(0, 155).lastIndexOf(' ');
  return d.slice(0, esp).replace(/[,;:·-]+$/, '') + '…';
};
const pendente = (v) => !v || String(v).includes('PREENCHER');
const listaCidades = 'São Paulo, Guarulhos e São Bernardo do Campo';
const juntar = (lista) => (lista.length > 1 ? `${lista.slice(0, -1).join(', ')} e ${lista.at(-1)}` : lista.join(''));

// Horário curto para o cartão da loja: dias em sequência viram faixa ("Dom a qui · 11h às 23h").
const SEMANA = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const CURTO = { Su: 'Dom', Mo: 'Seg', Tu: 'Ter', We: 'Qua', Th: 'Qui', Fr: 'Sex', Sa: 'Sáb' };
const hora = (t) => (t === '00:00' ? 'meia-noite' : t.endsWith(':00') ? `${+t.slice(0, 2)}h` : `${+t.slice(0, 2)}h${t.slice(3)}`);
function textoHorarioCurto(h) {
  const faixa = `${hora(h.abre)} ${h.fecha === '00:00' ? 'à' : 'às'} ${hora(h.fecha)}`;
  if (h.dias.length === 7) return `Todos os dias · ${faixa}`;
  const LONGO = { Su: 'domingo', Mo: 'segunda', Tu: 'terça', We: 'quarta', Th: 'quinta', Fr: 'sexta', Sa: 'sábado' };
  if (h.dias.length === 6) return `Todos os dias, exceto ${LONGO[SEMANA.find((d) => !h.dias.includes(d))]} · ${faixa}`;
  const tem = SEMANA.map((d) => h.dias.includes(d));
  // começo de uma sequência (semana circular), procurando a partir de segunda
  const ini = [1, 2, 3, 4, 5, 6, 0].find((i) => tem[i] && !tem[(i + 6) % 7]);
  const faixas = [];
  for (let k = 0, i = ini; k < 7; k++, i = (i + 1) % 7) {
    if (!tem[i]) continue;
    if (faixas.length && faixas.at(-1).fim === (i + 6) % 7) faixas.at(-1).fim = i; else faixas.push({ ini: i, fim: i });
  }
  const nomes = faixas.map(({ ini: a, fim: b }) => (a === b ? CURTO[SEMANA[a]].toLowerCase() : (b - a + 7) % 7 === 1 ? `${CURTO[SEMANA[a]].toLowerCase()} e ${CURTO[SEMANA[b]].toLowerCase()}` : `${CURTO[SEMANA[a]].toLowerCase()} a ${CURTO[SEMANA[b]].toLowerCase()}`));
  const dias = nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}` : nomes[0];
  return `${dias.charAt(0).toUpperCase()}${dias.slice(1)} · ${faixa}`;
}
// Horário completo de uma loja em uma linha ("Dom a qui · 11h às 23h; Sex e sáb · 11h à meia-noite").
const horarioLoja = (l) => l.horarios.map(textoHorarioCurto).join('; ');
// Primeira opção que cabe no limite do Google (título ~60, descrição ~160 caracteres); senão, a mais curta.
const cabe = (max, ...opcoes) => opcoes.find((o) => o.length <= max) || opcoes.reduce((a, b) => (b.length < a.length ? b : a));
function textoHorario(h) {
  const dias = h.dias.length === 7 ? 'Todos os dias' : h.dias.map((d) => DIAS[d]).join(', ');
  return h.fecha === '00:00' ? `${dias}, das ${h.abre} até meia-noite` : `${dias}, das ${h.abre} às ${h.fecha}`;
}

// Cardápio real do iFood (importar-cardapio.py) tem prioridade sobre o de dados.mjs.
const ARQ_IFOOD = join(RAIZ, 'cardapio-ifood.json');
const doIfood = existsSync(ARQ_IFOOD) ? JSON.parse(readFileSync(ARQ_IFOOD, 'utf8')) : null;
const reais = (v) => (v ? v.toFixed(2).replace('.', ',') : '');
// O cardápio do iFood tem categorias de promoção que repetem itens ("Queridinhos ... 15% Off"), versões
// "Hits" do mesmo lanche e selos no nome ("Top 1 mais vendido"). Para o site: sem repetição, nome limpo,
// selo separado e sem preço/desconto no nome da categoria (oferta é no iFood).
const semAcentoMin = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const limpaCategoria = (n) => n.replace(/\s*-?\s*\d+\s*%\s*off.*$/i, '').split(/\s+-\s+/)[0].trim();
const limpaDescricao = (d) =>
  (d || '')
    .replace(/\s*n[ãa]o (fazemos|removemos)[^.\n]*[.!]?/gi, '')
    .replace(/\s*prote[ií]na\s*\((estimativa|aproximada)\)[\s\S]*$/i, '')
    .split(/\n+/).map((l) => l.trim().replace(/[,;]$/, '')).filter(Boolean)
    .join(', ').replace(/\s+,/g, ',').replace(/\s{2,}/g, ' ').replace(/^combo,\s*/i, '').replace(/[,.\s]+$/, '');
// Bloco "Proteína (aproximada) por lanche:" que a Just põe na descrição do iFood:
// linhas "28g  Carne 150g" e uma linha "Total". Vira a tabela do site. Sem o bloco no iFood,
// usa a conta de proteina.mjs (médias da Just) para os lanches.
const comEspaco = (t) => t.replace(/(\d)\s*g\b/gi, '$1 g').trim();
function proteinaDe(texto) {
  const m = (texto || '').match(/prote[ií]na[^\n:]*?por ([^\n:]+):\s*\n([\s\S]*?)(?:\n\s*\n|n[ãa]o (?:fazemos|removemos)|$)/i);
  if (!m) return null;
  const linhas = m[2].split('\n').map((l) => l.trim().match(/^~?\s*(\d+(?:[.,]\d+)?)\s*g\s+(.+)$/i)).filter(Boolean)
    .map(([, g, nome]) => ({ g: `${g} g`, nome: comEspaco(nome) }));
  const total = linhas.find((l) => /^total$/i.test(l.nome));
  return total ? { por: m[1].trim().toLowerCase(), total: total.g, linhas: linhas.filter((l) => l !== total) } : null;
}
function proteinaReceita(nome, descricao) {
  const r = receitaDe(nome, descricao);
  return r && { por: r.por, total: `${r.total} g`, linhas: r.linhas.map((l) => ({ g: `${l.g} g`, nome: comEspaco(l.nome) })) };
}
function limpaItem(i) {
  const bruto = i.nome.replace(/\s*-?\s*(hits|queridinhos)\s*$/i, '').replace(/\s+/g, ' ').trim();
  const [nome, ...resto] = bruto.split(/\s+-\s+/);
  let detalhe = resto.join(' - ').replace(/!/g, '').trim();
  const selo = (detalhe.match(/top\s*\d+\s*mais vendido/i) || [''])[0];
  if (selo) detalhe = detalhe.replace(selo, '').replace(/^[-\s]+|[-\s]+$/g, '');
  detalhe = detalhe.charAt(0).toUpperCase() + detalhe.slice(1);
  return { id: i.id, nome: nome.trim(), detalhe, selo: selo && selo.replace(/^top\s*(\d+)/i, 'Top $1'), descricao: limpaDescricao(i.descricao), proteina: proteinaDe(i.descricao) || proteinaReceita(nome, i.descricao), preco: reais(i.preco) };
}
function cardapioDoIfood(dados) {
  const vistos = new Map();
  const categorias = [];
  for (const c of dados.categorias) {
    if (/queridinhos/i.test(c.categoria)) continue;
    if ((site.cardapioOcultar || []).some((o) => semAcentoMin(limpaCategoria(c.categoria)) === semAcentoMin(o))) continue;
    const soEstes = Object.entries(site.cardapioSoEstes || {}).find(([cat]) => semAcentoMin(limpaCategoria(c.categoria)) === semAcentoMin(cat));
    const itensCat = [];
    for (const bruto of c.itens) {
      const i = limpaItem(bruto);
      if (soEstes && !soEstes[1].some((t) => semAcentoMin(i.nome).includes(semAcentoMin(t)))) continue;
      const chave = semAcentoMin(`${i.nome} ${i.detalhe}`);
      const ja = vistos.get(chave);
      if (ja) {
        if (/-hits$/.test(ja.item.id) && !/-hits$/.test(i.id)) Object.assign(ja.item, i); // fica o id sem "hits"
        continue;
      }
      vistos.set(chave, { item: i });
      itensCat.push(i);
    }
    if (itensCat.length) categorias.push({ categoria: limpaCategoria(c.categoria), itens: itensCat });
  }
  return categorias;
}
// Maikon 01/11: refrigerante não entra em nenhum cardápio do site (sucos, água e shakes continuam).
const REFRI = /\b(coca|coca-cola|guaran[aá]|fanta|sprite|pepsi|schweppes|refrigerante|refri\b|kuat|sukita|itubaína|itubaina|h2oh|soda limonada|t[oô]nica)/i;
const semRefri = (cats) => cats.map((c) => ({ ...c, itens: c.itens.filter((i) => !(REFRI.test(i.nome) && !/combo|\+/i.test(i.nome))) })).filter((c) => c.itens.length);
const cardapio = semRefri(doIfood ? cardapioDoIfood(doIfood) : cardapioDados);

// Bairros dentro do raio de entrega (bairros.json, gerado a partir do OpenStreetMap e do GeoSampa).
const ARQ_BAIRROS = join(RAIZ, 'bairros.json');
const geo = existsSync(ARQ_BAIRROS) ? JSON.parse(readFileSync(ARQ_BAIRROS, 'utf8')) : null;
// Avaliações do iFood das 11 lojas (JSON diário do JARVIS/robô do Hub): entram no HTML na hora de gerar o site,
// para o Google e as IAs lerem. Sem rede, usa a última cópia (avaliacoes-ifood.json).
const ARQ_AVAL = join(RAIZ, 'avaliacoes-ifood.json');
let AVAL = null;
try {
  const r = await fetch(site.avaliacoes.url, { signal: AbortSignal.timeout(15000) });
  if (r.ok) { const j = await r.json(); if (j && j.geral && Array.isArray(j.lojas) && j.lojas.length) { AVAL = j; writeFileSync(ARQ_AVAL, JSON.stringify(j, null, 1)); } }
} catch {}
if (!AVAL && existsSync(ARQ_AVAL)) AVAL = JSON.parse(readFileSync(ARQ_AVAL, 'utf8'));
const avalLoja = (nome) => (AVAL ? AVAL.lojas.find((x) => x.loja === nome) : null);
const milBR = (n) => Number(n).toLocaleString('pt-BR');
// Quantidade de avaliações do JSON do JARVIS (ex.: 281.550) só aparece quando a diretoria confirmar o que ela conta
// (histórico desde a abertura ou outro período). Até lá: só a nota, e o total informado dos últimos 90 dias.
const QTD = !!(site.avaliacoes && site.avaliacoes.quantidadeConfirmada);
// Últimos 90 dias (campo avaliacoes90d do JARVIS, 16/11): período claro, é o que aparece enquanto o total histórico não é confirmado.
const N90 = (a) => (a && a.avaliacoes90d ? milBR(a.avaliacoes90d) : null);
// Total histórico (confirmado pelo Maikon 18/11): "mais de 280 mil avaliações desde a abertura das lojas".
const MAIS_DE = (n) => `mais de ${Math.floor(n / 10000) * 10} mil`;
const bairros = geo ? geo.bairros : [];
const bairroPorSlug = new Map(bairros.map((b) => [b.slug, b]));
const bairrosDaLoja = (l) => bairros.filter((b) => b.loja === l.slug);
// Bairros pequenos (um ponto só no mapa, sem outros nomes): sem página própria, para não repetir texto (Maikon 16/11).
// Continuam listados em "Onde entregamos" e na busca por CEP.
const temPaginaBairro = (b) => !!site.indexarBairrosPequenos || !(b.pontos === 1 && !(b.variacoes || []).length);
// Link do Google Maps pelo endereço da loja (o mesmo do CNPJ e do site).
// O perfil verificado no Google (cid, dados.mjs) fica guardado para os dados estruturados (sameAs/hasMap).
for (const l of lojas) l.perfilGoogle = !pendente(l.googleMaps) && /cid=/.test(l.googleMaps || '') ? l.googleMaps : '';
for (const l of lojas) if (!pendente(l.endereco)) l.googleMaps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`Just Burger, ${l.endereco}, ${l.cidade} - SP`)}`;
if (geo) for (const l of lojas) l.bairrosAtendidos = bairrosDaLoja(l).slice(0, 8).map((b) => b.nome);
// Nomes que a vizinhança usa para o bairro da loja entram na página do distrito oficial dela.
for (const l of lojas) {
  const b = bairros.find((x) => x.tipo === 'distrito' && x.nome === l.distritoOficial);
  if (b) b.variacoes = [...new Set([l.bairro, ...(l.outrosNomes || []), ...b.variacoes])];
}

// "na Penha", "no Tatuapé", "em Itaquera": artigo pelo começo do nome; o resto usa "em".
const COM_NA = /^(Vila|Penha|Mooca|Lapa|Freguesia|Ponte|Casa|Barra|Brasilândia|Cidade|Água|Bela|Liberdade|Consolação|Sé|Saúde|Pedreira|Aclimação|República|Chácara|Fazenda|Estância)\b/;
const COM_NO = /^(Jardim|Parque|Tatuapé|Ipiranga|Cangaíba|Limão|Belém|Brás|Carrão|Jaçanã|Tucuruvi|Mandaqui|Jaraguá|Sacomã|Cursino|Pari|Bom|Alto|Sítio|Conjunto|Núcleo|Baeta|Rudge|Centro|Bairro|Taboão|Butantã|Jaguaré|Rio|Cambuci|Morumbi|Jabaquara|Socorro|Tremembé|Jaguara|Riacho|Itaim|Mandaqui|Recanto|Residencial|Condomínio)\b/;
const prep = (nome) => (COM_NA.test(nome) ? 'na' : COM_NO.test(nome) ? 'no' : 'em');
const prepDe = (nome) => ({ na: 'da', no: 'do', em: 'de' })[prep(nome)];
const lojaPorSlug = (slug) => lojas.find((l) => l.slug === slug);
const localBairro = (b) => (b.tipo === 'cidade' ? b.cidade : b.tipo === 'distrito' ? `${b.zona} de São Paulo` : b.cidade);
const kmTxt = (v) => String(v).replace('.', ',');
const rumo = (d) => (d === 'norte' || d === 'sul' ? `ao ${d}` : `a ${d}`);

const itens = new Map(cardapio.flatMap((c) => c.itens.map((i) => [i.id, { ...i, categoria: c.categoria }])));
// Produto de perfil que não está no cardápio atual (saiu do iFood ou mudou de nome) é pulado e avisado no fim do build.
const naoEncontrados = new Set();
// Com o cardápio do iFood, o id vira o nome inteiro ("double-smash-2-hamburguer-de-150-gr"):
// aceita o id exato ou o primeiro item cujo id começa com ele.
const acha = (id) => itens.get(id) || [...itens.values()].find((i) => i.id.startsWith(`${id}-`));
const produtosDe = (p) => p.produtos.map((id) => acha(id) || (naoEncontrados.add(`${p.slug}: ${id}`), null)).filter(Boolean);
const destaquesHome = () => (produtosDe(perfis[0]).length ? produtosDe(perfis[0]) : [...itens.values()].filter((i) => foto(i.id)).slice(0, 3));
// Fotos próprias da Just (assets/img/proprias/<começo do id>.webp, -600.webp e -recorte.webp) valem
// mais que as do iFood que o robô baixa todo dia. Original em fotos-proprias/, tratamento em ferramentas/foto-propria.py.
const PASTA_PROPRIAS = join(RAIZ, 'assets/img/proprias');
const proprias = existsSync(PASTA_PROPRIAS)
  ? readdirSync(PASTA_PROPRIAS).filter((f) => f.endsWith('.webp') && !/-(600|900|recorte)(-600|-900)?\.webp$/.test(f)).map((f) => f.slice(0, -5))
  : [];
const pastaFoto = (id) => {
  const p = proprias.find((x) => id === x || id.startsWith(`${x}-`));
  return p ? { pasta: 'assets/img/proprias', nome: p } : { pasta: 'assets/img/cardapio', nome: id };
};
const arqFoto = (id, sufixo = '') => { const f = pastaFoto(id); const c = `${f.pasta}/${f.nome}${sufixo}.webp`; return existsSync(join(RAIZ, c)) ? c : null; };
const foto = (id) => arqFoto(id);
const temFoto600 = (id) => !!arqFoto(id, '-600');
const textoPreco = (i) => (site.mostrarPrecos && i.preco ? `R$ ${i.preco}` : 'Preço no iFood');

// ---------- Schema.org (JSON-LD) ----------

const orgId = abs('#organizacao');

function schemaOrganizacao() {
  return {
    '@type': 'Organization',
    '@id': orgId,
    name: site.nome,
    alternateName: site.nomeIfood,
    url: abs(''),
    logo: abs('assets/img/icon-512.png'),
    ...((site.fundacaoData || site.fundacao) && { foundingDate: site.fundacaoData || site.fundacao }),
    ...([site.instagram, site.facebook, site.tiktok].some((u) => u && !pendente(u)) && { sameAs: [site.instagram, site.facebook, site.tiktok].filter((u) => u && !pendente(u)) }),
    ...(site.emailContato && { email: site.emailContato }),
    ...(site.telefoneCentral && { telephone: site.telefoneCentral }),
  };
}

function schemaLoja(l) {
  const url = abs(`unidades/${l.slug}/`);
  return {
    '@type': ['Restaurant', 'FastFoodRestaurant'],
    '@id': url + '#restaurante',
    name: l.nome,
    alternateName: site.nomeIfood,
    url,
    image: abs('assets/img/og-just-burger.jpg'),
    servesCuisine: ['Hambúrguer', 'Lanches', 'Saladas'],
    priceRange: site.faixaPreco,
    hasMenu: abs('cardapio/'),
    acceptsReservations: false,
    parentOrganization: { '@id': orgId },
    address: {
      '@type': 'PostalAddress',
      ...(!pendente(l.endereco) && { streetAddress: l.endereco }),
      addressLocality: l.cidade,
      addressRegion: 'SP',
      ...(!pendente(l.cep) && { postalCode: l.cep }),
      addressCountry: 'BR',
    },
    ...(l.geo && { geo: { '@type': 'GeoCoordinates', latitude: l.geo.lat, longitude: l.geo.lng } }),
    ...(l.telefone && { telephone: l.telefone }),
    ...((l.perfilGoogle || !pendente(l.googleMaps)) && { hasMap: l.perfilGoogle || l.googleMaps }),
    // perfis da loja em outros sites (Google, iFood, Keeta, Instagram): ajudam Google, Bing e IAs a ligar tudo à mesma loja (16/11)
    sameAs: [l.ifood, l.keeta, l.perfilGoogle || l.googleMaps, site.instagram].filter((x) => x && !pendente(x)),
    ...(!pendente(l.ifood) && {
      potentialAction: {
        '@type': 'OrderAction',
        target: { '@type': 'EntryPoint', urlTemplate: l.ifood, actionPlatform: ['http://schema.org/DesktopWebPlatform', 'http://schema.org/MobileWebPlatform'] },
      },
    }),
    openingHoursSpecification: l.horarios.map((h) => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: h.dias.map((d) => DIAS_SCHEMA[d]),
      opens: h.abre,
      closes: h.fecha === '00:00' ? '23:59' : h.fecha,
    })),
    areaServed: geo
      ? bairrosDaLoja(l).map((b) => ({ '@type': 'Place', name: b.tipo === 'cidade' ? b.cidade : `${b.nome}, ${b.cidade}`, ...(temPaginaBairro(b) ? { url: abs(`entrega/${b.slug}/`) } : {}) }))
      : l.bairrosAtendidos.filter((b) => !pendente(b)).map((b) => ({ '@type': 'Place', name: `${b}, ${l.cidade}` })),
  };
}

function schemaItem(i) {
  const img = foto(i.id);
  return {
    '@type': 'MenuItem',
    '@id': abs(`cardapio/#${i.id}`),
    name: i.nome,
    description: i.descricao,
    url: abs(`cardapio/#${i.id}`),
    ...(img && { image: abs(img) }),
    ...(site.mostrarPrecos && i.preco && { offers: { '@type': 'Offer', price: i.preco.replace(',', '.'), priceCurrency: 'BRL' } }),
  };
}

const schemaBreadcrumb = (lista) => ({
  '@type': 'BreadcrumbList',
  itemListElement: lista.map(([nome, caminho], i) => ({ '@type': 'ListItem', position: i + 1, name: nome, item: abs(caminho) })),
});

const schemaFaq = (lista) => ({
  '@type': 'FAQPage',
  mainEntity: lista.map((f) => ({ '@type': 'Question', name: f.p, acceptedAnswer: { '@type': 'Answer', text: f.r } })),
});

const schemaCardapio = () => ({
  '@type': 'Menu',
  '@id': abs('cardapio/#cardapio'),
  name: `Cardápio ${site.nome}`,
  inLanguage: 'pt-BR',
  hasMenuSection: cardapio.map((c) => ({ '@type': 'MenuSection', name: c.categoria, hasMenuItem: c.itens.map(schemaItem) })),
});

const schemaPerfil = (p) => ({
  '@type': 'WebPage',
  '@id': abs(`para-voce/${p.slug}/#pagina`),
  name: p.nome,
  description: p.resposta,
  inLanguage: 'pt-BR',
  audience: { '@type': 'PeopleAudience', audienceType: p.nome },
  ...(produtosDe(p).length && {
    mainEntity: { '@type': 'ItemList', name: `Recomendações Just Burger: ${p.nome}`, itemListElement: produtosDe(p).map((i, n) => ({ '@type': 'ListItem', position: n + 1, item: schemaItem(i) })) },
  }),
});

// ---------- Layout ----------

function pagina({ caminho, titulo, descricao, corpo, schema = [], profundidade, base = profundidade === 0 ? './' : '../'.repeat(profundidade), markdown = true, noindex = false }) {
  // Auditoria SEO (16/11): título até ~60 e descrição até ~158 caracteres, para não cortar no Google.
  titulo = cabeTitulo(titulo); descricao = cabeDescricao(descricao);
  const canonical = abs(caminho);
  const grafo = { '@context': 'https://schema.org', '@graph': [schemaOrganizacao(), ...schema] };
  // Ordem dos menus (Maikon 01/11): Home, Nossa história, Cardápio, Nossas culinárias, Unidades, O que pedir,
  // Nossa equipe, Na mídia, Trabalhe conosco (+ Onde entregamos no fim do menu do celular).
  const nav = [
    ['Nossa história', 'sobre/'],
    ['Cardápio', 'cardapio/'],
    ['Culinárias', 'culinarias/'],
    ['Unidades', 'unidades/'],
    ['O que pedir', 'para-voce/'],
    ...(site.equipe && site.equipe.publicada ? [['Nossa equipe', 'equipe/']] : []),
    ['Na mídia', 'na-midia/'],
    ...(site.acoes && (site.acoes.publicada || site.acoes.previa) ? [['Ações com parceiros', 'acoes/']] : []),
    ...(site.trabalhe && site.trabalhe.publicada ? [['Trabalhe conosco', 'trabalhe-conosco/']] : []),
  ];
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
<meta name="description" content="${esc(descricao)}">
<link rel="canonical" href="${canonical}">
${markdown ? `<link rel="alternate" type="text/markdown" href="index.md" title="Versão em Markdown para IA">` : ''}
${!site.publicado ? '<meta name="robots" content="noindex, nofollow">' : noindex ? '<meta name="robots" content="noindex, follow">' : '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">'}
${site.googleSiteVerification ? `<meta name="google-site-verification" content="${esc(site.googleSiteVerification)}">` : ''}
<meta name="theme-color" content="#000000">
<meta property="og:type" content="website">
<meta property="og:locale" content="pt_BR">
<meta property="og:site_name" content="${esc(site.nome)}">
<meta property="og:title" content="${esc(titulo)}">
<meta property="og:description" content="${esc(descricao)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${abs('assets/img/og-just-burger.jpg')}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${base}assets/img/favicon.ico" sizes="any">
<link rel="icon" href="${base}assets/img/favicon-32.png" sizes="32x32" type="image/png">
<link rel="icon" href="${base}assets/img/favicon-192.png" sizes="192x192" type="image/png">
<link rel="apple-touch-icon" href="${base}assets/img/apple-touch-icon.png">
<link rel="manifest" href="${base}site.webmanifest">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preload" as="style" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&family=Dancing+Script:wght@700&display=swap" onload="this.onload=null;this.rel='stylesheet'">
<noscript><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&family=Dancing+Script:wght@700&display=swap"></noscript>
<link rel="stylesheet" href="${base}assets/estilo.css?v=${VERSAO_CSS}">
<script>if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; if (!location.hash) addEventListener('load', function () { scrollTo(0, 0); });</script>
<script type="application/ld+json">${JSON.stringify(grafo)}</script>
</head>
<body>
<a class="pular" href="#conteudo">Pular para o conteúdo</a>
<header class="topo">
  <div class="largura topo-linha">
    <a class="marca" href="${base}" aria-label="${esc(site.nome)} — página inicial">
      <img src="${base}assets/img/logo-320.webp" width="96" height="80" alt="Just Burger Hamburgueria">
    </a>
    ${site.lemaNoTopo === 'logo' ? `${site.lema ? `<span class="lema">${esc(site.lema)}</span>` : ''}` : ''}
    <nav class="menu" aria-label="Principal">
      <ul>${nav.filter(([, c]) => c !== 'acoes/').map(([n, c]) => `<li><a href="${base}${c === 'culinarias/' ? '#culinarias' : c}"${caminho.startsWith(c) ? ' aria-current="page"' : ''}>${n}</a></li>`).join('')}</ul>
    </nav>
    ${site.lemaNoTopo === 'menu' ? `${site.lema ? `<span class="lema lema-menu">${esc(site.lema)}</span>` : ''}` : ''}
    ${botaoPedido(base, 'botao botao-topo')}
    <details class="menu-celular">
      <summary aria-label="Abrir menu"><span></span><span></span><span></span></summary>
      <nav aria-label="Menu">
        <ul><li><a href="${base}">Home</a></li>${nav.map(([n, c]) => (c === 'culinarias/' ? (culinarias.length ? `<li><details class="submenu"><summary><strong class="submenu-titulo">Nossas<br>culinárias</strong><i class="submenu-logos">${culinarias.map((c) => logoMarca(c)).filter(Boolean).map((l) => `<img src="${base}${l}" alt="" width="30" height="30">`).join('')}</i></summary><ul>${culinarias.map((c) => { const logo = logoMarca(c); return `<li><a href="${base}culinarias/${c.slug}/">${logo ? `<img src="${base}${logo}" width="36" height="36" alt="">` : `<span class="submenu-marca" aria-hidden="true">${esc(c.nome.split(' ').pop()[0])}</span>`}${esc(c.nome)}</a></li>`; }).join('')}</ul></details></li>` : '') : `<li><a href="${base}${c}">${n}${c === 'acoes/' && !site.acoes.publicada ? ' <small class="em-breve">em breve</small>' : ''}</a></li>`)).join('')}<li><a href="${base}entrega/">Onde entregamos</a></li></ul>
        ${botaoPedido(base)}
      </nav>
    </details>
  </div>
</header>
<main id="conteudo">
${corpo(base)}
</main>
<footer class="rodape">
  <div class="largura rodape-grade">
    <div class="rodape-marca">
      <p class="rodape-logo-lema"><img src="${base}assets/img/logo-320.webp" width="140" height="117" alt="Just Burger Hamburgueria" loading="lazy">${site.lema ? `<span class="lema">${esc(site.lema)}</span>` : ''}</p>
      <p>Desde ${esc(site.fundacao)} fazendo o seu burger, o melhor burger de São Paulo.</p>
      ${site.telefoneCentral ? `<p><a class="rodape-social rodape-whats rodape-whats-bola" href="${linkWhats}" rel="noopener"><i class="bola-whats" aria-hidden="true">${iconeWhats}</i><b>WhatsApp e telefone<br><strong>${esc(site.telefoneCentral)}</strong></b></a></p>` : ''}
      ${redes().length ? `<p class="rodape-siga">Siga a gente</p><p class="rodape-redes">${redes().map(([n, u, i]) => `<a href="${esc(u)}" rel="noopener" aria-label="${n}">${i}</a>`).join('')}</p>` : ''}
    </div>
    <div class="rodape-dupla"> <!-- Nossas culinárias à esquerda e Cardápio à direita, lado a lado (Maikon 01/11) -->
    <div>
      <h2>Nossas culinárias</h2>
      <ul class="rodape-marcas">${culinarias.map((c) => `<li><a href="${base}culinarias/${c.slug}/">${logoMarca(c) ? `<img src="${base}${logoMarca(c)}" width="32" height="32" alt="" loading="lazy">` : `<span class="submenu-marca" aria-hidden="true">${esc(c.nome.split(' ').pop()[0])}</span>`}<span><strong>${esc(c.nome)}</strong><small>${esc((c.lojas || []).map((x) => x.regiao).join(' · '))}</small></span></a></li>`).join('')}</ul>
    </div>
    <div>
      <h2>Cardápio</h2>
      <ul>
        <li><a href="${base}cardapio/">Cardápio completo</a></li>
        ${perfis.slice(0, 5).map((p) => `<li><a href="${base}para-voce/${p.slug}/">${esc(p.nome)}</a></li>`).join('')}
      </ul>
    </div>
    </div>
    <div>
      <h2>Nossas unidades</h2>
      <ul class="rodape-lojas">${lojas.map((l) => `<li><a class="rodape-loja-nome" href="${base}unidades/${l.slug}/">${esc(l.nome.replace('Just Burger ', ''))}</a><a class="rodape-endereco" href="${esc(l.googleMaps)}" rel="noopener">${esc(enderecoCurto(l))}</a></li>`).join('')}</ul>
    </div>
    <div>
      <h2>Just Burger</h2>
      <ul>
        <li><a href="${base}sobre/">Nossa história</a></li>
        <li><a href="${base}na-midia/">Na mídia</a></li>
        ${geo ? `<li><a href="${base}entrega/">Onde entregamos</a></li>` : ''}
        <li><a href="${base}links/">Faça seu pedido</a></li>
        <li><a href="${base}culinarias/">Nossas culinárias</a></li>
        ${site.acoes && (site.acoes.publicada || site.acoes.previa) ? `<li><a href="${base}acoes/">Ações com parceiros${site.acoes.publicada ? '' : ' <small class="em-breve">em breve</small>'}</a></li>` : ''}
        ${site.contato && site.contato.publicada ? `<li><a href="${base}contato/">Fale com a gente</a></li>` : ''}
      </ul>
    </div>
  </div>
  ${blocoInsta()}
  <div class="largura rodape-base">
    <p>© ${new Date().getFullYear()} Just Burger Hamburgueria Ltda · CNPJ 31.394.735/0001-70 · <a href="${base}privacidade/">Privacidade</a></p>
    <p>Imagens meramente ilustrativas. Preços e disponibilidade no iFood.</p>
  </div>
</footer>
${janelaPedido(base)}
<a class="pedir-flutuante" href="${base}links/" aria-label="Peça aqui: escolha a loja e peça pelo iFood ou Keeta">Peça<br>aqui</a>
<script src="${base}assets/pedido-dados.js" defer></script>
<script src="${base}assets/pedido.js" defer></script>
${scriptCliques(base)}
</body>
</html>
`;
}

// ---------- Blocos reutilizados ----------

// "Faça seu pedido": abre a janela da busca por CEP (assets/pedido.js). Sem JavaScript, vai para /links/ (/pedir/ redireciona para lá).
const RAIO_KM = 10;
const iconePin = '<svg viewBox="0 0 100 94" width="26" height="24" aria-hidden="true"><defs><clipPath id="mapa-dobra"><path d="M6 48L32 38L52 48L72 38L94 46L94 88L72 80L52 90L32 80L6 90Z"/></clipPath></defs><g clip-path="url(#mapa-dobra)"><path d="M6 48L32 38L32 80L6 90Z" fill="#4cd964"/><path d="M32 38L52 48L52 90L32 80Z" fill="#1da1f2"/><path d="M52 48L72 38L72 80L52 90Z" fill="#4cd964"/><path d="M72 38L94 46L94 88L72 80Z" fill="#1da1f2"/><path d="M6 90L6 70L32 60L32 80Z" fill="#8ee6ff"/><path d="M0 64L32 52L52 64L72 54L100 64" fill="none" stroke="#ffc83d" stroke-width="7"/><path d="M38 36L64 96" fill="none" stroke="#ffc83d" stroke-width="7"/></g><path d="M50 66C50 66 25 42 25 27A25 25 0 0 1 75 27C75 42 50 66 50 66Z" fill="#ff4b4b"/><path d="M50 2A25 25 0 0 1 75 27C75 42 50 66 50 66C58 50 66 38 66 27A25 25 0 0 0 50 2Z" fill="#e2363b"/><circle cx="50" cy="27" r="10" fill="#fff"/></svg>';
const iconeInstagram = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><defs><radialGradient id="ig-cor" cx="30%" cy="107%" r="150%"><stop offset="0" stop-color="#fdf497"/><stop offset=".05" stop-color="#fdf497"/><stop offset=".45" stop-color="#fd5949"/><stop offset=".6" stop-color="#d6249f"/><stop offset=".9" stop-color="#285aeb"/></radialGradient></defs><rect x="1" y="1" width="22" height="22" rx="6.5" fill="url(#ig-cor)"/><rect x="5.2" y="5.2" width="13.6" height="13.6" rx="4.2" fill="none" stroke="#fff" stroke-width="1.8"/><circle cx="12" cy="12" r="3.3" fill="none" stroke="#fff" stroke-width="1.8"/><circle cx="16.3" cy="7.7" r="1.05" fill="#fff"/></svg>';
const iconeFacebook = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M22 12a10 10 0 1 0-11.6 9.9v-7H7.9V12h2.5V9.8c0-2.5 1.5-3.9 3.8-3.9 1.1 0 2.2.2 2.2.2v2.5h-1.3c-1.2 0-1.6.8-1.6 1.6V12h2.8l-.4 2.9h-2.3v7A10 10 0 0 0 22 12z"/></svg>';
const iconeTiktok = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M16.6 5.8A4.3 4.3 0 0 1 15.5 3h-3.1v12.4a2.6 2.6 0 1 1-2.6-2.6c.3 0 .5 0 .8.1V9.8a5.7 5.7 0 1 0 4.9 5.6V9.1a7.3 7.3 0 0 0 4.3 1.4V7.4a4.3 4.3 0 0 1-3.2-1.6z"/></svg>';
// Redes oficiais (site.instagram / facebook / tiktok): só aparecem as preenchidas.
const redes = () => [['Instagram', site.instagram, iconeInstagram], ['Facebook', site.facebook, iconeFacebook], ['TikTok', site.tiktok, iconeTiktok]].filter(([, u]) => u && !pendente(u));
// Últimas postagens do Instagram: só pede o arquivo no navegador se o robô já publicou (evita erro 404 no console).
let INSTA_OK = false;
try { if (site.instagramPosts) { const r = await fetch(site.instagramPosts, { method: 'HEAD', signal: AbortSignal.timeout(10000) }); INSTA_OK = r.ok; } } catch {}
const blocoInsta = () => `
<div class="largura insta-grade" data-insta hidden></div>
${site.instagramPosts && INSTA_OK ? `<script>
(function () {
  var g = document.querySelector('[data-insta]'); if (!g || !window.fetch) return;
  var url = ${JSON.stringify(site.instagramPosts)}, base = url.replace(/[^/]*$/, '');
  var esc = function (t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  fetch(url).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
    var p = (d && d.posts || []).slice(0, 4); if (!p.length) return;
    g.innerHTML = p.map(function (x) {
      return '<a class="insta-post" href="' + esc(x.url) + '" rel="noopener"><img src="' + esc(base + x.imagem) + '" width="600" height="600" loading="lazy" alt="' + esc(x.legenda || 'Postagem da Just Burger no Instagram') + '">' + (x.video ? '<span class="insta-video" aria-hidden="true">▶</span>' : '') + '</a>';
    }).join('');
    g.hidden = false;
  }).catch(function () {});
})();
</script>` : ''}`;
const iconeWhats = '<svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><path fill="currentColor" d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3zm0 23.7c-2 0-3.9-.5-5.6-1.5l-.4-.2-3.9 1 1-3.8-.3-.4A10.7 10.7 0 1 1 16 26.7zm5.9-8c-.3-.2-1.9-.9-2.2-1-.3-.1-.5-.2-.7.2l-1 1.2c-.2.2-.4.2-.7.1-.3-.2-1.4-.5-2.6-1.6-1-.9-1.6-1.9-1.8-2.2-.2-.3 0-.5.1-.7l.5-.6.3-.5v-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.2 1.1-1.2 2.8 0 1.6 1.2 3.2 1.4 3.4.2.2 2.3 3.6 5.7 5 .8.4 1.4.6 1.9.7.8.3 1.5.2 2.1.1.6-.1 1.9-.8 2.2-1.5.3-.8.3-1.4.2-1.5l-.6-.4z"/></svg>';
const linkWhats = site.whatsapp ? `https://wa.me/${site.whatsapp}?text=${encodeURIComponent('Olá! Vim pelo site da Just Burger.')}` : '';
// Maikon 01/11: todo "Faça seu pedido" do site leva à página de links (CEP + iFood/Keeta de cada marca).
const botaoPedido = (base, classe = 'botao') => `<a class="${classe}" href="${base}links/">Faça seu pedido</a>`;
const buscaCep = (id) => `
<form class="busca-cep" data-busca-cep novalidate>
  <label for="${id}">Digite seu CEP para ver a loja que atende você</label>
  <div class="busca-cep-linha">
    <input id="${id}" name="cep" inputmode="numeric" autocomplete="postal-code" placeholder="00000-000" maxlength="9">
    <button class="botao" type="submit">Buscar</button>
  </div>
  <div class="busca-cep-resultado" aria-live="polite"></div>
</form>`;
const outrasOpcoes = () => site.linktree || linkWhats
  ? `<p class="pedido-outras">${site.linktree ? `<a class="botao botao-contorno" href="${esc(site.linktree)}" rel="noopener">Ver todas as opções</a>` : ''}${linkWhats ? `<a class="link" href="${linkWhats}" rel="noopener">WhatsApp ${esc(site.telefoneCentral)}</a>` : ''}</p>`
  : '';
const janelaPedido = (base) => `
<dialog class="janela janela-pedido" id="janela-pedido" aria-labelledby="pedido-titulo">
  <button type="button" class="janela-fechar" aria-label="Fechar">×</button>
  <div class="janela-texto">
    <p class="sobretitulo">Faça seu pedido</p>
    <h2 id="pedido-titulo">Qual loja atende você?</h2>
    ${buscaCep('cep-janela')}
    ${outrasOpcoes()}
  </div>
</dialog>`;

// Primeiro parágrafo de cada página responde a pergunta dela (é o trecho que buscadores e IA citam).
const respostaRapida = (texto) => `<p class="lead resumo">${esc(texto)}</p>`;

const migalhas = (base, lista) =>
  `<nav class="migalhas" aria-label="Você está em">${lista.map(([n, c], i) => (i === lista.length - 1 ? esc(n) : `<a href="${base}${c}">${esc(n)}</a>`)).join(' / ')}</nav>`;

// Destaque flutuante da home: o recorte (sem fundo) do produto indicado em site.heroi.produto
// (foto própria ou a do iFood tratada pelo robô); senão a imagem manual; senão o logo.
const semAcento = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const itemHeroi = site.heroi && site.heroi.produto
  ? [...itens.values()].find((i) => semAcento(i.nome).includes(semAcento(site.heroi.produto)) && arqFoto(i.id, '-recorte'))
  : null;
const imagemHeroi = itemHeroi
  ? arqFoto(itemHeroi.id, '-recorte')
  : site.heroi && site.heroi.imagem && existsSync(join(RAIZ, site.heroi.imagem)) ? site.heroi.imagem : null;
const temHeroi = !!imagemHeroi;
// Versões menores do destaque (-600 e -900), quando existem: o celular não baixa a de 1200 px.
const variante = (arq, l) => (arq && existsSync(join(RAIZ, arq.replace(/\.webp$/, `-${l}.webp`))) ? arq.replace(/\.webp$/, `-${l}.webp`) : null);
const srcsetHeroi = imagemHeroi ? [[variante(imagemHeroi, 600), 600], [variante(imagemHeroi, 900), 900], [imagemHeroi, 1200]].filter(([a]) => a) : [];

// Painel de números: base histórica no HTML (aparece mesmo sem JavaScript) e, ao vivo, a soma da
// função contadorSite (site_publico/contador) pelo streaming do Firebase (EventSource, sem SDK).
const fmtInt = (v) => Math.round(v).toLocaleString('pt-BR');
const nota1 = (v) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const slug = (t) => semAcentoMin(t).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// Placar de aeroporto: cada dígito é uma plaquinha que vira. No HTML já vai o número base (Google, IA
// e quem está sem JavaScript leem). Toda vez que aparece na tela, todas as plaquinhas giram e param da
// esquerda para a direita; entre uma e outra, a cada pedido ao vivo, só viram as que mudaram.
const placarHtml = (n, rotulo) => `<div class="placar" role="img" aria-label="${fmtInt(n)} ${esc(rotulo)}" data-valor="${Math.round(n)}">${
  fmtInt(n).split('').map((c) => (c === '.' ? '<span class="ponto">.</span>' : `<span class="flap" data-d="${c}"><span class="metade cima"><span>${c}</span></span><span class="metade baixo"><span>${c}</span></span><span class="aba aba-cima"><span>${c}</span></span><span class="aba aba-baixo"><span>${c}</span></span></span>`)).join('')
}</div>`;
const blocoContador = () => {
  const c = site.contador, n = site.avaliacoes && site.avaliacoes.notaInformada;
  return `
<section class="numeros" id="contador" aria-label="Just Burger em números">
  <p class="largura numeros-vivo" data-vivo hidden><span class="ao-vivo" aria-hidden="true"></span>Contagem ao vivo · atualizado às <span data-hora>--:--</span></p>
  <div class="largura">
    <div class="placar-linha">${placarHtml(c.basePedidos, c.rotuloPedidos)}<p class="numero-rotulo">${esc(c.rotuloPedidos)}</p></div>
    <div class="placar-linha">${placarHtml(c.basePedidos * c.lanchesPorPedido, c.rotuloLanches)}<p class="numero-rotulo">${esc(c.rotuloLanches)}</p></div>
    <div class="numeros-extra">
      ${n ? `<p><span class="numero"><span data-geral-nota>${nota1(AVAL ? AVAL.geral.nota : n)}</span><span class="estrela" aria-hidden="true">★</span></span><span class="numero-rotulo">no iFood</span></p>${AVAL && QTD ? `<p class="numeros-avaliacoes" data-geral-texto>${MAIS_DE(AVAL.geral.avaliacoes)} avaliações no iFood desde a abertura das lojas</p>` : AVAL && N90(AVAL.geral) ? `<p class="numeros-avaliacoes" data-geral-texto>${N90(AVAL.geral)} avaliações nos últimos 90 dias</p>` : site.avaliacoes.avaliacoesInformadas ? `<p class="numeros-avaliacoes" data-geral-texto>mais de ${Math.floor(site.avaliacoes.avaliacoesInformadas / 1000)} mil avaliações nos últimos 90 dias nas lojas Just Burger</p>` : ''}` : ''}
      <p><span class="numero">${lojas.length}</span><span class="numero-rotulo">unidades na Grande São Paulo</span></p>
    </div>
  </div>
</section>
<script>
(function () {
  var C = ${JSON.stringify({ url: c.url, base: c.basePedidos, media: c.lanchesPorPedido })};
  var el = document.getElementById('contador'), placares = el.querySelectorAll('.placar');
  var vivo = el.querySelector('[data-vivo]'), hora = el.querySelector('[data-hora]'), d = {};
  var calmo = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var pronto = false, girando = false;
  // Som de plaquinha virando: gerado no navegador (ruído curto filtrado), sem arquivo de áudio.
  // O navegador só libera som depois de um toque/clique na página; no celular respeita o modo silencioso.
  var som = { ctx: null, ruido: null, ultimo: 0, liga: true };
  function destrava() {
    var A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    if (!som.ctx) {
      som.ctx = new A();
      var b = som.ctx.createBuffer(1, Math.round(som.ctx.sampleRate * 0.035), som.ctx.sampleRate), x = b.getChannelData(0);
      for (var i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / x.length, 5);
      som.ruido = b;
    }
    if (som.ctx.state === 'suspended') som.ctx.resume();
  }
  ['pointerdown', 'touchstart', 'keydown'].forEach(function (t) { window.addEventListener(t, destrava, { passive: true }); });
  function clique(forte) {
    var c = som.ctx, agora = performance.now();
    if (!som.liga || !c || c.state !== 'running' || agora - som.ultimo < 26) return;
    som.ultimo = agora;
    var f = c.createBufferSource(), filtro = c.createBiquadFilter(), g = c.createGain();
    f.buffer = som.ruido; filtro.type = 'bandpass'; filtro.frequency.value = 1700 + Math.random() * 1100; filtro.Q.value = 1.4;
    g.gain.value = forte ? 0.55 : 0.2;
    f.connect(filtro); filtro.connect(g); g.connect(c.destination); f.start();
  }
  function texto(f, sel, v) { f.querySelector(sel + ' span').textContent = v; }
  function vira(f, novo, rapido) {
    var velho = f.dataset.d; if (velho === novo) return;
    texto(f, '.cima', novo); texto(f, '.baixo', velho); texto(f, '.aba-cima', velho); texto(f, '.aba-baixo', novo);
    f.classList.remove('virando', 'rapido'); void f.offsetWidth; f.classList.add('virando'); if (rapido) f.classList.add('rapido');
    f.dataset.d = novo;
    clique(!rapido);
    clearTimeout(f._t); f._t = setTimeout(function () { texto(f, '.baixo', novo); f.classList.remove('virando', 'rapido'); }, rapido ? 130 : 340);
  }
  function mostra(pl, v) {
    var t = Math.round(v).toLocaleString('pt-BR');
    pl.setAttribute('aria-label', t + ' ' + pl.nextElementSibling.textContent);
    var dig = t.replace(/\\D/g, ''), flaps = pl.querySelectorAll('.flap');
    if (flaps.length !== dig.length) { pl.dataset.valor = Math.round(v); return; } // muda de casa: fica para o próximo build
    dig.split('').forEach(function (c, i) { vira(flaps[i], c); });
  }
  // Entrada: todas giram rápido e vão desacelerando; param da esquerda para a direita, o último bem devagar.
  // Cada plaquinha começa num dígito calculado para, contando os passos, parar exatamente no valor certo.
  var DURACAO = 5200;
  function paradaDe(i, n) { return 1300 + (DURACAO - 1300) * Math.pow(n > 1 ? i / (n - 1) : 1, 1.6); }
  function entrada(pl, fim) {
    var flaps = [].slice.call(pl.querySelectorAll('.flap')), alvo = String(fim).split(''), n = flaps.length;
    flaps.forEach(function (f, i) {
      var para = paradaDe(i, n), passos = [], t = 0;
      while (t < para) { passos.push(t); t += 55 + 560 * Math.pow(t / para, 3); }
      var d = (+alvo[i] - passos.length % 10 + 10) % 10;
      vira(f, String(d), true);
      passos.forEach(function (quando, k) {
        setTimeout(function () {
          d = (d + 1) % 10;
          var lento = k > 0 && passos[k] - passos[k - 1] > 150;
          vira(f, String(d), !lento);
        }, quando + 60);
      });
    });
  }
  function valores() {
    // lanches: base × média da Burger + o que a função já somou com a média de cada marca (Maikon 01/11)
    return [C.base + (Number(d.pedidos) || 0), d.lanches != null ? C.base * C.media + (Number(d.lanches) || 0) : (C.base + (Number(d.prontos) || 0)) * C.media];
  }
  // Sem animação: põe o número direto nas plaquinhas (antes de o placar aparecer na tela).
  function poe(pl, v) {
    var t = Math.round(v).toLocaleString('pt-BR'), dig = t.replace(/\\D/g, ''), flaps = pl.querySelectorAll('.flap');
    if (flaps.length !== dig.length) return;
    dig.split('').forEach(function (c, i) { var f = flaps[i]; ['.cima', '.baixo', '.aba-cima', '.aba-baixo'].forEach(function (s) { texto(f, s, c); }); f.dataset.d = c; });
    pl.setAttribute('aria-label', t + ' ' + pl.nextElementSibling.textContent);
  }
  var esperando = false, semDados = false;
  function atualiza() {
    if (!d || !d.atualizadoEm) return;
    hora.textContent = new Date(d.atualizadoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
    vivo.hidden = false;
    var v = valores();
    if (esperando) { esperando = false; comeca(); return; } // o placar já estava na tela esperando o número ao vivo
    if (!pronto) { poe(placares[0], v[0]); poe(placares[1], v[1]); return; }
    if (girando) return;
    mostra(placares[0], v[0]); mostra(placares[1], v[1]);
  }
  // Sem resposta do servidor em 4 s, anima até o número que tiver (a base).
  setTimeout(function () { semDados = true; if (esperando) { esperando = false; comeca(); } }, 4000);
  // Toda vez que o placar entra na tela: todas as plaquinhas giram juntas e param da esquerda para a direita.
  // A animação só começa com o número ao vivo na mão, para já parar no valor atual.
  function comeca() {
    if (girando) return;
    if (!(d && d.atualizadoEm) && !semDados) { esperando = true; return; }
    pronto = true; girando = true;
    setTimeout(function () { girando = false; atualiza(); }, DURACAO + 900);
    var v = valores();
    [0, 1].forEach(function (k) {
      var fim = Math.round(v[k]).toLocaleString('pt-BR').replace(/\\D/g, '');
      placares[k].setAttribute('aria-label', Math.round(v[k]).toLocaleString('pt-BR') + ' ' + placares[k].nextElementSibling.textContent);
      if (calmo || fim.length !== placares[k].querySelectorAll('.flap').length) mostra(placares[k], v[k]); else entrada(placares[k], fim);
    });
  }
  if ('IntersectionObserver' in window && !calmo) {
    var io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) comeca(); }, { threshold: 0.4 });
    io.observe(el);
  } else pronto = true;
  function evento(e) {
    try {
      var m = JSON.parse(e.data); if (!m) return;
      if (m.path === '/') d = e.type === 'patch' ? Object.assign({}, d, m.data) : (m.data || {});
      else d[m.path.slice(1)] = m.data;
      atualiza();
    } catch (x) {}
  }
  if (window.EventSource) {
    var es = new EventSource(C.url);
    es.addEventListener('put', evento); es.addEventListener('patch', evento);
  } else {
    fetch(C.url).then(function (r) { return r.json(); }).then(function (x) { d = x || {}; atualiza(); }).catch(function () {});
  }
})();
</script>`;
};

// Painel de avaliações do iFood (JSON diário do robô). Sem dado, não aparece.
// Sem schema de nota de propósito: o Google não aceita nota da própria empresa em dados estruturados.
// Avaliações do iFood (JSON diário do robô): troca a nota informada pela do iFood e mostra a quantidade.
// Sem schema de nota de propósito: o Google não aceita nota da própria empresa em dados estruturados.
const blocoAvaliacoes = () => `
<script>
(function () {
  var n1 = function (v) { return Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); };
  var mil = function (v) { return Number(v).toLocaleString('pt-BR'); };
  fetch(${JSON.stringify(site.avaliacoes.url)}).then(function (r) { return r.ok ? r.json() : null; }).then(function (a) {
    if (!a || !a.geral || !a.lojas || !a.lojas.length) return;
    var g = document.querySelector('[data-geral-nota]'); if (g) g.textContent = n1(a.geral.nota);
    var t = document.querySelector('[data-geral-texto]'); if (t) t.textContent = mil(a.geral.avaliacoes) + ' avaliações no iFood';
    a.lojas.forEach(function (l) {
      document.querySelectorAll('[data-nota-loja="' + l.loja + '"]').forEach(function (e) { e.innerHTML = n1(l.nota) + ' <span class="estrela-dourada" aria-hidden="true">★</span> · ' + mil(l.avaliacoes) + ' avaliações'; });
    });
  }).catch(function () {});
})();
</script>`;

// Avaliações à vista (Maikon 11/11): nota e quantidade por loja e comentários de nota 5 (só o texto, sem nome).
const dataBR = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
const lojasAval = () => (AVAL ? AVAL.lojas.map((a) => {
  const l = lojas.find((x) => x.nome === a.loja);
  const c = culinarias.find((x) => x.nome === a.marca);
  return { ...a, pagina: l ? `unidades/${l.slug}/` : c ? `culinarias/${c.slug}/` : 'unidades/', logo: c ? logoMarca(c) : 'assets/img/logo-320.webp' };
}) : []);
const cartaoComentario = (c, loja) => `<blockquote class="aval"><p class="aval-estrelas" aria-label="Nota ${c.nota} de 5">${'★'.repeat(c.nota || 5)}</p><p class="aval-texto">${esc(c.texto)}</p><footer>Cliente da ${esc(loja)}${c.data ? ` · ${dataBR(c.data)}` : ''} · iFood</footer></blockquote>`;
// Comentários misturando as lojas (um de cada por vez), do mais novo para o mais antigo dentro de cada loja.
const comentariosMisturados = (ls) => { const filas = ls.map((a) => (a.comentarios || []).map((c) => [c, a.loja])); const out = []; for (let i = 0; filas.some((f) => f[i]); i++) filas.forEach((f) => f[i] && out.push(f[i])); return out; };
const blocoComentarios = (lista, visiveis) => (lista.length ? `<div class="grade-aval">${lista.slice(0, visiveis).map(([c, l]) => cartaoComentario(c, l)).join('')}</div>${lista.length > visiveis ? `<details class="aval-mais"><summary>Ver mais ${lista.length - visiveis} avaliações</summary><div class="grade-aval">${lista.slice(visiveis).map(([c, l]) => cartaoComentario(c, l)).join('')}</div></details>` : ''}` : '');
const resumoLojaAval = (a) => `<span class="aval-linha"><span class="aval-nota">${nota1(a.nota)} <span class="estrela-dourada" aria-hidden="true">★</span></span> ${QTD ? `<span class="aval-qtd">· ${milBR(a.avaliacoes)} avaliações desde a abertura</span>` : N90(a) ? `<span class="aval-qtd">· ${N90(a)} avaliações em 90 dias</span>` : '<span class="aval-qtd">no iFood</span>'}</span>`;
const secaoAvaliacoesHome = (base) => (AVAL ? `
<section class="secao" id="avaliacoes" aria-labelledby="aval-titulo">
  <div class="largura">
    <div class="titulo-secao"><h2 id="aval-titulo">Quem pede, avalia</h2><a class="link" href="${base}avaliacoes/">Todas as avaliações</a></div>
    <p class="aval-geral"><span class="aval-geral-nota">${nota1(AVAL.geral.nota)} <span class="estrela-dourada" aria-hidden="true">★</span></span> <span>${QTD ? `${MAIS_DE(AVAL.geral.avaliacoes)} avaliações no iFood desde a abertura das lojas${N90(AVAL.geral) ? ` · ${N90(AVAL.geral)} nos últimos 90 dias` : ''}` : (N90(AVAL.geral) ? `${N90(AVAL.geral)} avaliações no iFood nos últimos 90 dias nas ${AVAL.lojas.length} lojas do grupo` : `nota média no iFood nas ${AVAL.lojas.length} lojas do grupo`)}</span></p>
    <ul class="aval-lojas">${lojasAval().map((a) => `<li><a href="${base}${a.pagina}">${a.logo ? `<img src="${base}${a.logo}" width="40" height="40" alt="" loading="lazy">` : ''}<span><strong>${esc(a.loja)}</strong>${resumoLojaAval(a)}</span></a></li>`).join('')}</ul>
    ${blocoComentarios(comentariosMisturados(AVAL.lojas).slice(0, 30), 6)}
    <p class="suave aval-fonte">Notas e comentários do iFood, atualizados todo dia (${dataBR(AVAL.atualizadoEm)}).</p>
  </div>
</section>` : '');
const secaoAvaliacoesLoja = (nomes) => {
  const ls = nomes.map(avalLoja).filter(Boolean); if (!ls.length) return '';
  return `
<section class="secao" aria-label="Avaliações">
  <div class="largura">
    <h2>Avaliações no iFood</h2>
    <ul class="aval-lojas aval-lojas-poucas">${ls.map((a) => `<li><span><strong>${esc(a.loja)}</strong>${resumoLojaAval(a)}</span></li>`).join('')}</ul>
    ${blocoComentarios(comentariosMisturados(ls), 3)}
    <p class="suave aval-fonte">Comentários de clientes no iFood (${dataBR(AVAL.atualizadoEm)}).</p>
  </div>
</section>`;
};
// Frase da nota para as perguntas frequentes: com a quantidade de avaliações da loja quando houver.
const fraseNota = (nome, superIfood) => { const a = avalLoja(nome); return a ? `Sim: nota ${nota1(a.nota)} no iFood${QTD ? `, com ${milBR(a.avaliacoes)} avaliações desde a abertura da loja` : N90(a) ? `, com ${N90(a)} avaliações nos últimos 90 dias` : ''}${superIfood ? ' e o selo Super Restaurante (nível 5 de 5 do iFood)' : ''}.` : null; };

// Outras marcas do grupo (dados.mjs → culinarias). Logo em assets/img/marcas/<slug>.webp quando houver;
// sem logo, o nome escrito. Página de cada marca: em breve (material da diretoria).
// Tamanho real do logo (cabeçalho VP8X do WebP), para width/height com a proporção certa (auditoria Lighthouse 18/11).
const dimLogo = (arq) => { try { const b = readFileSync(join(RAIZ, arq)); if (b.toString('ascii', 12, 16) === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]; } catch {} return [320, 320]; };
const attrLogo = (arq) => { const [w, h] = dimLogo(arq); return `width="${w}" height="${h}"`; };
const logoMarca = (c) => (existsSync(join(RAIZ, 'assets/img/marcas', `${c.slug}.webp`)) ? `assets/img/marcas/${c.slug}.webp` : null);
const cartaoCulinaria = (c, base) => {
  const logo = logoMarca(c);
  return `<a class="culinaria" href="${base}culinarias/${c.slug}/">${logo ? `<img src="${base}${logo}" ${attrLogo(logo)} loading="lazy" alt="${esc(c.nome)}">` : `<p class="culinaria-nome">${esc(c.nome)}</p>`}<p class="culinaria-tipo">${esc(c.tipo)}</p></a>`;
};
// Cartão de uma culinária na página Unidades: mesmo padrão das lojas Burger, uma linha por operação.
const cartaoMarca = (c, base) => `
<article class="loja loja-marca">
  ${logoMarca(c) ? `<img class="marca-logo-peq" src="${base}${logoMarca(c)}" width="72" height="72" alt="Logo ${esc(c.nome)}" loading="lazy">` : `<span class="submenu-marca marca-inicial" aria-hidden="true">${esc(c.nome.split(' ').pop()[0])}</span>`}
  <h3><a href="${base}culinarias/${c.slug}/">${esc(c.nome)}</a></h3>
  <p class="loja-endereco">${esc(c.tipo)}</p>
  ${(c.lojas || []).map((x) => {
    const op = { ...x, nome: `${c.nome} ${x.regiao}`, googleMaps: x.endereco ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${x.endereco}, São Paulo - SP`)}` : '' };
    return `<div class="marca-operacao">
    <p class="marca-regiao">${esc(x.regiao)}</p>
    ${x.endereco ? `<p class="loja-endereco">${esc(x.endereco)}</p>` : ''}
    ${x.horarios ? `<p class="loja-hora">${x.horarios.map((h) => `<span>${esc(textoHorarioCurto(h))}</span>`).join('')}</p>` : ''}
    ${x.ifood ? `<div class="loja-reputacao"><p class="loja-nota">${nota1(x.nota)} <span class="estrela-dourada" aria-hidden="true">★</span> no iFood</p>${x.superIfood ? seloSuper : ''}</div>` : ''}
    <p class="loja-acoes">${acoesLoja(op)}</p>
  </div>`;
  }).join('')}
</article>`;
const blocoCulinarias = (base) => (culinarias.length ? `
<section class="secao culinarias" id="culinarias" aria-labelledby="culinarias-titulo">
  <div class="largura">
    <h2 id="culinarias-titulo">Conheça nossas culinárias</h2>
    <div class="grade-culinarias">${culinarias.map((c) => cartaoCulinaria(c, base).replace('<a class="culinaria"', `<a class="culinaria" data-cul="${c.slug}"`)).join('')}</div>
    ${culinarias.map((c) => detalheCulinaria(c, base)).join('')}
  </div>
</section>
<script>
// Computador: clicou numa culinária, ela abre grande no meio com as unidades lado a lado; as outras sobem pequenas.
(function () {
  if (!matchMedia('(min-width: 900px)').matches) return;
  var sec = document.querySelector('.culinarias'); if (!sec) return;
  function mostra(slug) {
    sec.classList.toggle('cul-aberta', !!slug);
    sec.querySelectorAll('.culinaria[data-cul]').forEach(function (a) { a.classList.toggle('cul-ativa', a.dataset.cul === slug); });
    sec.querySelectorAll('.cul-detalhe').forEach(function (d) { d.hidden = d.dataset.cul !== slug; });
  }
  sec.querySelectorAll('.culinaria[data-cul]').forEach(function (a) {
    a.addEventListener('click', function (e) { e.preventDefault(); mostra(a.dataset.cul); });
  });
  sec.querySelectorAll('.cul-voltar').forEach(function (b) { b.addEventListener('click', function () { mostra(''); sec.scrollIntoView({ block: 'start' }); }); });
})();
</script>` : '');
// Detalhe de uma culinária (home, computador): logo grande, unidades lado a lado com endereço, horário, nota e botões.
const detalheCulinaria = (c, base) => `
<div class="cul-detalhe" data-cul="${c.slug}" hidden>
  <div class="cul-detalhe-topo">
    ${logoMarca(c) ? `<img src="${base}${logoMarca(c)}" ${attrLogo(logoMarca(c))} loading="lazy" alt="${esc(c.nome)}">` : ''}
    <div><h3>${esc(c.nome)}</h3><p class="suave">${esc(c.tipo)}</p>
    <p><a class="link" href="${base}cardapio/${c.slug}/">Ver cardápio →</a> &nbsp; <a class="link" href="${base}culinarias/${c.slug}/">Conhecer a ${esc(c.nome)} →</a></p></div>
  </div>
  <div class="cul-unidades">${(c.lojas || []).map((x) => {
    const op = { ...x, nome: `${c.nome} ${x.regiao}`, googleMaps: x.endereco ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${x.endereco}, São Paulo - SP`)}` : '' };
    return `<article class="loja cul-unidade">
    <h4>${esc(x.regiao)}</h4>
    ${x.endereco ? `<p class="loja-endereco">${esc(x.endereco)}</p>` : ''}
    ${x.horarios ? `<p class="loja-hora">${x.horarios.map((h) => `<span>${esc(textoHorarioCurto(h))}</span>`).join('')}</p>` : ''}
    ${x.ifood ? `<div class="loja-reputacao"><p class="loja-nota">${nota1(x.nota)} <span class="estrela-dourada" aria-hidden="true">★</span> no iFood</p>${x.superIfood ? seloSuper : ''}</div>` : ''}
    <p class="loja-acoes">${acoesLoja(op)}</p>
  </article>`;
  }).join('')}</div>
  <button type="button" class="cul-voltar">← Ver as ${culinarias.length} culinárias</button>
</div>`;
// Selo Super Restaurante iFood (só nas lojas com superIfood: nível 5 de 5 no painel do iFood).
const seloSuper = `<div class="selo-super" role="img" aria-label="Super Restaurante no iFood"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48" fill="#ea1d2c"/><path d="M50.0,24.0 L56.8,42.7 L76.6,43.3 L60.9,55.6 L66.5,74.7 L50.0,63.5 L33.5,74.7 L39.1,55.6 L23.4,43.3 L43.2,42.7Z" fill="#fff"/></svg><p><em>super</em> <span>restaurante</span></p></div>`;
// Botões de cada loja: pedido no iFood da loja, WhatsApp e Google Maps.
const acoesLoja = (l) => `<a class="botao" href="/links/">Faça seu pedido</a>${linkWhats ? `<a class="botao botao-whats" href="${linkWhats}" rel="noopener">${iconeWhats}WhatsApp</a>` : ''}${l.googleMaps ? `<a class="botao botao-contorno botao-mapa" href="${esc(l.googleMaps)}" rel="noopener" aria-label="Abrir ${esc(l.nome)} no Google Maps" title="Abrir no Google Maps">${iconePin}</a>` : ''}`;
// Endereço numa linha só: com o bairro quando cabe; senão, só rua e número (a cidade já está no nome da loja).
const enderecoCurto = (l) => (pendente(l.endereco) ? l.bairro : `${l.endereco} · ${l.bairro}`.length <= 38 ? `${l.endereco} · ${l.bairro}` : l.endereco);
const cartaoLoja = (l, base) => `
<article class="loja">
  <h3><a href="${base}unidades/${l.slug}/">${esc(l.nome.replace('Just Burger ', ''))}</a></h3>
  <p class="loja-endereco">${esc(enderecoCurto(l))}</p>
  <p class="loja-hora">${l.horarios.map((h) => `<span>${esc(textoHorarioCurto(h))}</span>`).join('')}</p>
  <div class="loja-reputacao">
    ${site.avaliacoes && site.avaliacoes.notaInformada ? `<p class="loja-nota" data-nota-loja="${esc(l.nome)}">${nota1(site.avaliacoes.notaInformada)} <span class="estrela-dourada" aria-hidden="true">★</span> no iFood</p>` : ''}
    ${l.superIfood ? seloSuper : ''}
  </div>
  <p class="loja-acoes">${acoesLoja(l)}</p>
  <p class="loja-ver"><a class="link" href="${base}unidades/${l.slug}/">Ver unidade →</a></p>
</article>`;

// No cardápio o cartão é a âncora (#id); nos perfis ele aponta para essa âncora.
const imgProduto = (i, base, sizes) => {
  if (i.fotoPasta) {
    const c = `${i.fotoPasta}/${i.id}.webp`, c6 = `${i.fotoPasta}/${i.id}-600.webp`;
    return existsSync(join(RAIZ, c))
      ? `<img class="produto-foto" src="${base}${c}"${existsSync(join(RAIZ, c6)) ? ` srcset="${base}${c6} 600w, ${base}${c} 1200w" sizes="${sizes}"` : ''} width="1200" height="900" loading="lazy" decoding="async" alt="${esc(i.nome)}">`
      : `<div class="produto-foto produto-sem-foto" role="img" aria-label="${esc(i.nome)}"><span>${esc(i.nome)}</span></div>`;
  }
  const img = foto(i.id);
  return img
    ? `<img class="produto-foto" src="${base}${img}"${temFoto600(i.id) ? ` srcset="${base}${arqFoto(i.id, '-600')} 600w, ${base}${img} 1200w" sizes="${sizes}"` : ''} width="1200" height="900" loading="lazy" decoding="async" alt="${esc(i.nome)}">`
    : `<div class="produto-foto produto-sem-foto" role="img" aria-label="${esc(i.nome)}"><span>${esc(i.nome)}</span></div>`;
};
// No cardápio cada item é uma linha de menu com âncora (#id); fora dele, um cartão que aponta para essa âncora.
const tabelaProteina = (p) => `
<table class="proteina">
  <caption>Proteína (aproximada) por ${esc(p.por)}</caption>
  <tbody>${p.linhas.map((l) => `<tr><td>${esc(l.g)}</td><td>${esc(l.nome)}</td></tr>`).join('')}</tbody>
  <tfoot><tr><td>${esc(p.total)}</td><th scope="row">Total</th></tr></tfoot>
</table>`;
const cartaoProduto = (i, base, { ancora = false } = {}) => ancora
  ? `
<article class="item-menu" id="${i.id}">
  <button type="button" class="item-ampliar" aria-label="Ver ${esc(i.nome)} em tamanho grande">${imgProduto(i, base, '(min-width: 900px) 220px, 34vw')}</button>
  <div>
    ${i.selo ? `<p class="produto-selo">${esc(i.selo)}</p>` : ''}
    <h3>${esc(i.nome)}</h3>
    ${i.detalhe ? `<p class="produto-detalhe">${esc(i.detalhe)}</p>` : ''}
    ${i.descricao ? `<p class="produto-descricao">${esc(i.descricao)}</p>` : ''}
    ${i.proteina ? `<div class="item-proteina">${tabelaProteina(i.proteina)}</div>` : ''}
    ${site.mostrarPrecos && i.preco ? `<p class="preco">${esc(textoPreco(i))}</p>` : ''}
  </div>
</article>`
  : `
<a class="produto" href="${base}cardapio/#${i.id}">
  ${imgProduto(i, base, '(min-width: 900px) 380px, (min-width: 640px) 46vw, 92vw')}
  <span class="produto-texto">
    ${i.selo ? `<span class="produto-selo">${esc(i.selo)}</span>` : ''}
    <span class="produto-nome">${esc(i.nome)}</span>
    <span class="produto-descricao">${esc(i.descricao)}</span>
  </span>
</a>`;

// Home, "O que pedir" no computador (Maikon 02/11): 4 fotos, cada uma leva para o seu perfil.
const fotosPedir = (base) => ['primeira-vez', 'fome-grande', 'frango-e-outras-carnes', 'sobremesa'].map((slug) => {
  const p = perfis.find((x) => x.slug === slug); const i = p && produtosDe(p).find((x) => foto(x.id));
  return i ? `<a class="pedir-foto" href="${base}para-voce/${slug}/">${imgProduto(i, base, '(min-width: 900px) 240px, 45vw')}<span>${esc(p.nome)}</span></a>` : '';
}).join('');

const cartaoPerfil = (p, base) => `
<a class="perfil" href="${base}para-voce/${p.slug}/">
  <span class="perfil-nome">${esc(p.nome)}</span>
  <span class="suave">${esc(p.chamada)}</span>
</a>`;

const blocoFaq = (lista) => `
<div class="faq">
${lista.map((f) => `<details><summary>${esc(f.p)}</summary><p>${esc(f.r)}</p></details>`).join('\n')}
</div>`;

// Na mídia: o cartão inteiro é o link para o original (abre em outra aba).
const TIPO_MIDIA = { materia: 'Matéria', video: 'Vídeo', guia: 'Guia', case: 'Case' };
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const dataMidia = (d) => {
  if (!d) return '';
  const [a, m, dia] = d.split('-');
  return [dia && Number(dia), m && MESES[Number(m) - 1], a].filter(Boolean).join(' ');
};
// Os 6 primeiros na ordem do Maikon (02/11); o resto segue do mais novo para o mais antigo.
const MIDIA_PRIMEIROS = ['9rHGvTRfxHs', 'W-RG0fWdwG4', 'xjfp81p9lsE', 'CIN0kJGCVEE', '8M-2pY1_ZQE', 'a742uPTdHss'];
const posMidia = (m) => { const i = MIDIA_PRIMEIROS.indexOf(m.youtube); return i < 0 ? 99 : i; };
const midiaOrdenada = [...midia].sort((a, b) => posMidia(a) - posMidia(b) || (b.data || '0').localeCompare(a.data || '0'));
const capaMidia = (m, base) =>
  m.youtube ? `https://i.ytimg.com/vi/${m.youtube}/hqdefault.jpg` : m.imagem ? `${base}${m.imagem}` : null;

const cartaoMidia = (m, base) => {
  const capa = capaMidia(m, base);
  return `
<a class="midia" href="${esc(m.url)}" target="_blank" rel="noopener">
  ${capa
    ? `<img class="midia-capa" src="${esc(capa)}" width="480" height="270" loading="lazy" decoding="async" alt="">`
    : `<span class="midia-capa midia-sem-capa" aria-hidden="true"><span>${esc(m.veiculo)}</span></span>`}
  <span class="midia-texto">
    <span class="midia-meta">${esc(TIPO_MIDIA[m.tipo] || 'Matéria')} · ${esc(m.veiculo)}${m.data ? ` · ${dataMidia(m.data)}` : ''}</span>
    <span class="midia-titulo">${esc(m.titulo)}</span>
    <span class="midia-resumo">${esc(m.resumo)}</span>
    <span class="midia-abrir">${m.tipo === 'video' ? 'Assistir vídeo' : `Abrir no ${esc(m.veiculo.split(' · ')[0])}`} ↗</span>
  </span>
</a>`;
};

const schemaMidia = () => ({
  '@type': 'CollectionPage',
  '@id': abs('na-midia/#pagina'),
  name: `${site.nome} na mídia`,
  about: { '@id': orgId },
  mainEntity: {
    '@type': 'ItemList',
    itemListElement: midiaOrdenada.map((m, n) => ({
      '@type': 'ListItem',
      position: n + 1,
      item: {
        '@type': m.tipo === 'video' ? 'VideoObject' : m.tipo === 'materia' ? 'NewsArticle' : 'Article',
        [m.tipo === 'video' ? 'name' : 'headline']: m.titulo,
        url: m.url,
        ...(m.data && { [m.tipo === 'video' ? 'uploadDate' : 'datePublished']: m.data }),
        ...(m.youtube && { thumbnailUrl: capaMidia(m, '') }),
        description: m.resumo,
        publisher: { '@type': 'Organization', name: m.veiculo },
        about: { '@id': orgId },
      },
    })),
  },
});

// ---------- Markdown (versão para IA) ----------

const mdLink = (texto, caminho) => `[${texto}](${abs(caminho)})`;
const mdItem = (i) => `- **${i.nome}**${i.detalhe ? ` — ${i.detalhe}` : ''}${i.selo ? ` (${i.selo})` : ''} (${i.categoria}): ${i.descricao}${i.proteina ? ` Proteína (aproximada) por ${i.proteina.por}: ${i.proteina.linhas.map((l) => `${l.g} ${l.nome}`).join(', ')}; total ${i.proteina.total}.` : ''} ${mdLink('ver no cardápio', `cardapio/#${i.id}`)}`;
const mdFaq = (lista) => lista.map((f) => `### ${f.p}\n\n${f.r}`).join('\n\n');
const mdLoja = (l) =>
  [
    `### ${l.nome}`,
    `- Região: ${l.regiao}`,
    `- Endereço: ${l.endereco}, ${l.bairro}, ${l.cidade} — SP${pendente(l.cep) ? '' : `, CEP ${l.cep}`}`,
    `- Horário: ${l.horarios.map(textoHorario).join('; ')}`,
    `- Entrega em: ${l.bairrosAtendidos.join(', ')}`,
    `- Pedir no iFood: ${l.ifood}`,
    `- Página: ${abs(`unidades/${l.slug}/`)}`,
  ].join('\n');

// Mais pedidos: os itens com selo "Top N mais vendido", na ordem; sem selo, os destaques do 1º perfil.
// Produto do destaque do topo da home (site.destaque).
const itemDestaque = () => site.destaque && [...itens.values()].find((i) => semAcento(i.nome).includes(semAcento(site.destaque.produto)) && foto(i.id));
const maisPedidos = () => {
  const top = [...itens.values()].filter((i) => i.selo).sort((a, b) => parseInt(a.selo.replace(/\D/g, '')) - parseInt(b.selo.replace(/\D/g, '')));
  return (top.length >= 3 ? top : destaquesHome()).slice(0, 3);
};
// Atalhos do cardápio: uma foto por categoria (sem molhos e energéticos, que não vendem pela foto).
const categoriasHome = () =>
  cardapio
    .filter((c) => !/molho|energ|bebida/i.test(c.categoria))
    .map((c) => ({ categoria: c.categoria, item: c.itens.find((i) => foto(i.id)) }))
    .filter((c) => c.item)
    .slice(0, 8);
// Destaque da imprensa: o case do iFood, se existir.
const citacaoMidia = (base) => {
  const m = midia.find((x) => x.tipo === 'case') || midiaOrdenada[0];
  const trecho = m && m.tipo === 'case' ? m.titulo.replace(/^.*?(ajudou a just burger)/i, '…$1') : m && m.titulo;
  return m ? `<figure class="citacao"><blockquote>“${esc(trecho)}”</blockquote><figcaption>${esc(m.veiculo)}${m.data ? `, ${dataMidia(m.data)}` : ''} · <a href="${base}na-midia/">ver todas as matérias</a></figcaption></figure>` : '';
};

// Janela da foto grande do cardápio: toque na linha (ou na foto) abre o lanche no tamanho dos "mais pedidos".
const janelaFoto = (base) => `
<dialog class="janela" id="janela" aria-labelledby="janela-nome">
  <button type="button" class="janela-fechar" aria-label="Fechar">×</button>
  <img class="janela-foto" alt="" width="1200" height="900">
  <div class="janela-texto">
    <p class="produto-selo" data-j="selo"></p>
    <h2 id="janela-nome" data-j="nome"></h2>
    <p class="produto-detalhe" data-j="detalhe"></p>
    <p class="produto-descricao" data-j="descricao"></p>
    <div data-j="extra"></div>
    ${botaoPedido(base)}
  </div>
</dialog>
<script>
(function () {
  var j = document.getElementById('janela'); if (!j || !j.showModal) return;
  var campo = function (k) { return j.querySelector('[data-j="' + k + '"]'); };
  function abre(item) {
    var img = item.querySelector('img.produto-foto'), foto = j.querySelector('.janela-foto');
    if (img) {
      // Mostra na hora a foto que já está carregada na lista (sem piscar a anterior) e troca pela grande quando chegar.
      var grande = img.src; foto.removeAttribute('src'); foto.src = img.currentSrc || grande; foto.alt = img.alt; foto.hidden = false;
      if (foto.src !== grande) { var pre = new Image(); pre.onload = function () { if (foto.dataset.atual === grande) foto.src = grande; }; pre.src = grande; }
      foto.dataset.atual = grande;
    } else foto.hidden = true;
    ['selo', 'detalhe', 'descricao'].forEach(function (k) {
      var o = item.querySelector('.produto-' + k); campo(k).textContent = o ? o.textContent : ''; campo(k).hidden = !o;
    });
    campo('nome').textContent = item.querySelector('h3').textContent;
    var extra = item.querySelector('.item-proteina'); campo('extra').innerHTML = extra ? extra.innerHTML : '';
    j.showModal();
  }
  document.querySelectorAll('.item-menu').forEach(function (item) {
    item.addEventListener('click', function (e) { if (!e.target.closest('a')) abre(item); });
  });
  j.querySelector('.janela-fechar').addEventListener('click', function () { j.close(); });
  j.addEventListener('click', function (e) { if (e.target === j) j.close(); });
})();
</script>`;

// ---------- Páginas ----------

const paginas = [];

paginas.push({
  caminho: '',
  profundidade: 0,
  // SEO (16/11, Search Console): marca primeiro no título e as quatro regiões que as pessoas buscam na descrição.
  titulo: `${site.nome} – Hamburgueria Delivery em SP, Guarulhos e ABC`,
  descricao: `${site.nome}, hamburgueria delivery desde ${site.fundacao}: burger de 150 g no brioche, nota 4,9 no iFood. Unidades na Penha (Zona Leste), Pirituba, Guarulhos e ABC.`,
  schema: [
    { '@type': 'WebSite', '@id': abs('#site'), name: site.nome, alternateName: [`${site.nome} Hamburgueria`, site.nome.replace(' ', '')], url: abs(''), inLanguage: 'pt-BR', publisher: { '@id': orgId } },
    ...lojas.map(schemaLoja),
    schemaFaq(faq),
  ],
  corpo: (base) => `
<section class="heroi">
  <div class="largura heroi-grade">
    <div class="heroi-texto">
      <p class="sobretitulo">Desde ${esc(site.fundacao)} fazendo sucesso</p>
      ${site.destaque ? `<h1><a class="heroi-nome" href="${base}cardapio/${itemHeroi ? `#${itemHeroi.id}` : ''}"><span class="so-leitor">Just Burger, hamburgueria em São Paulo: </span>${esc(site.destaque.produto)}</a></h1>
      <p class="heroi-ingredientes">${site.destaque.ingredientes.map((t, k, a) => k === a.length - 1 ? `<span>${esc(t)}${a.length > 1 ? '.' : ''}</span>` : `${esc(t)}.`).join('<br>')}</p>
      <h2 class="heroi-sub">${esc(site.destaque.titulo)}</h2>
      <p class="lead">${esc(site.destaque.texto)}</p>
      ${site.destaque.frase ? `<p class="destaque-frase">${esc(site.destaque.frase)}</p>` : ''}` : `<h1>150 g de carne.<br>Pão brioche.<br><span>Molho Just.</span></h1>`}
    </div>
    ${temHeroi
      ? `<a class="heroi-burger-caixa" href="${base}cardapio/${itemHeroi ? `#${itemHeroi.id}` : ''}" aria-label="Ver ${esc(itemHeroi ? itemHeroi.nome : 'o destaque')} no cardápio"><img class="heroi-burger" src="${base}${imagemHeroi}"${srcsetHeroi.length > 1 ? ` srcset="${srcsetHeroi.map(([a, w]) => `${base}${a} ${w}w`).join(', ')}" sizes="(min-width: 718px) 560px, 78vw"` : ''} width="1200" height="1101" alt="${esc(itemHeroi ? `${itemHeroi.nome}, burger da Just Burger` : site.heroi.alt)}" fetchpriority="high"></a>`
      : `<img class="heroi-logo" src="${base}assets/img/logo-640.webp" srcset="${base}assets/img/logo-320.webp 320w, ${base}assets/img/logo-640.webp 640w" sizes="(min-width: 900px) 420px, 70vw" width="640" height="536" alt="Just Burger Hamburgueria" fetchpriority="high">`}
  </div>
</section>

${site.contador ? blocoContador() : ''}

<section class="secao">
  <div class="largura">
    <div class="titulo-secao">
      <h2>Os mais pedidos</h2>
      <a class="link" href="${base}cardapio/">Cardápio completo</a>
    </div>
    <div class="grade-produtos">${maisPedidos().map((i) => cartaoProduto(i, base)).join('')}</div>
  </div>
</section>
${secaoAvaliacoesHome(base)}

<section class="secao secao-clara">
  <div class="largura">
    <div class="titulo-secao">
      <h2>Cardápio</h2>
      <p>Hambúrgueres, combos, porções, saladas, shakes e sobremesas.</p>
    </div>
    <div class="grade-categorias">${categoriasHome().map(({ categoria, item }) => `
      <a class="categoria" href="${base}cardapio/#${slug(categoria)}">
        ${imgProduto(item, base, '(min-width: 900px) 280px, 46vw')}
        <span>${esc(categoria)}</span>
      </a>`).join('')}
    </div>
  </div>
</section>

<section class="secao secao-unidades" id="unidades">
  <div class="largura">
    <div class="titulo-secao">
      <h2>Nossas unidades</h2>
    </div>
    <div class="grade-lojas lojas-centro">${lojas.map((l) => cartaoLoja(l, base)).join('')}</div>
  </div>
</section>

${blocoCulinarias(base)}

<section class="secao">
  <div class="largura dividido">
    <div class="pedir-lado">
      <h2>O que pedir</h2>
      <p class="suave">Primeira vez, muita fome, pedido para dividir ou algo mais leve: um atalho para cada situação.</p>
      <div class="pedir-fotos">${fotosPedir(base)}</div>
      <p class="pedir-texto">Todo burger da Just leva carne de 150 g no pão brioche. Na dúvida, comece pelo Top Smash, o 1º mais vendido no iFood. Com mais fome, os doubles têm duas carnes; para dividir, o Combo 2 traz dois lanches e batata grande.</p>
      <a class="botao botao-contorno" href="${base}cardapio/">Ver cardápio completo</a>
    </div>
    <div class="lista-perfis">${perfis.map((p) => cartaoPerfil(p, base)).join('')}</div>
  </div>
</section>

<section class="secao secao-clara">
  <div class="largura">
    <h2 class="midia-titulo">Na mídia</h2>
    ${citacaoMidia(base)}
    ${midia.find((m) => m.youtube === site.videoMidia) ? `<div class="video-midia"><iframe src="https://www.youtube-nocookie.com/embed/${site.videoMidia}" title="${esc(midia.find((m) => m.youtube === site.videoMidia).titulo)}" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>` : ''}
    <p class="visto-em-rotulo">Visto em</p>
    <ul class="visto-em">${[...new Map(midiaOrdenada.map((m) => [m.veiculo.split(' · ')[0], m])).values()].map((m) => `<li><a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.veiculo.split(' · ')[0])}</a></li>`).join('')}</ul>
  </div>
</section>

<section class="secao">
  <div class="largura dividido">
    <div>
      <h2>Perguntas frequentes</h2>
      <p class="suave">Não achou o que procurava? Fale com a loja pelo chat do iFood.</p>
    </div>
    ${blocoFaq(faq)}
  </div>
</section>
`,
  md: () => `# ${site.nome}

> ${site.descricaoCurta}. Pedidos pelo iFood (${site.nomeIfood}).
${site.contador ? `\nMais de ${fmtInt(site.contador.basePedidos)} pedidos e ${fmtInt(site.contador.basePedidos * site.contador.lanchesPorPedido)} itens vendidos desde a abertura.\n` : ''}
${diferenciais.map((d) => `- **${d.titulo}:** ${d.texto}`).join('\n')}
${itemDestaque() ? `\n## Destaque: ${itemDestaque().nome}\n\n${site.destaque.texto} ${site.destaque.frase}\n` : ''}
## Qual é o seu pedido?

${perfis.map((p) => `- ${mdLink(p.nome, `para-voce/${p.slug}/`)}: ${p.resposta}`).join('\n')}

## Unidades

${lojas.map(mdLoja).join('\n\n')}

## Perguntas frequentes

${mdFaq(faq)}
`,
});

paginas.push({
  caminho: 'cardapio/',
  profundidade: 1,
  titulo: `Cardápio ${site.nome} | Hambúrgueres, combos e shakes`,
  descricao: `Cardápio da Just Burger: hambúrgueres de 150 g no pão brioche, combos, frango, milk-shakes e sobremesas. Peça pelo iFood na unidade mais perto.`,
  schema: [schemaCardapio(), schemaBreadcrumb([['Início', ''], ['Cardápio', 'cardapio/']])],
  corpo: (base) => `
<section class="secao">
  <div class="largura">
    ${migalhas(base, [['Início', ''], ['Cardápio', 'cardapio/']])}
    <h1>Cardápio Just Burger</h1>
    ${respostaRapida('Hambúrguer de 150 g no pão brioche com o Molho Just. Os mais vendidos são o Top Smash, o Just House e o Dolce Gabana.')}
    ${navCardapios(base, 'burger')}
  </div>
</section>
<nav class="categorias" aria-label="Categorias do cardápio"><div class="largura">${cardapio.map((c) => `<a href="#${slug(c.categoria)}">${esc(c.categoria)}</a>`).join('')}</div></nav>
<section class="secao secao-menu">
  <div class="largura">
    ${cardapio.map((c) => `<h2 class="categoria-titulo" id="${slug(c.categoria)}">${esc(c.categoria)}</h2><div class="lista-menu">${c.itens.map((i) => cartaoProduto({ ...i, categoria: c.categoria }, base, { ancora: true })).join('')}</div>`).join('\n')}
    <div class="acoes">${botaoPedido(base)}</div>
${janelaFoto(base)}
  </div>
</section>`,
  md: () => `# Cardápio ${site.nome}

> Hambúrguer de 150 g no pão brioche com Molho Just. Mais vendidos: Top Smash, Just House, Dolce Gabana. Preço e disponibilidade do dia no iFood de cada unidade. Não fazemos trocas de itens.

${cardapio.map((c) => `## ${c.categoria}\n\n${c.itens.map((i) => mdItem({ ...i, categoria: c.categoria })).join('\n')}`).join('\n\n')}
`,
});


// ---------- Cardápios das outras culinárias (JARVIS exporta da Penha; Maikon 01/11: sem proteína por enquanto) ----------
const cardapioMarca = (c) => {
  const arq = join(RAIZ, `cardapio-${c.slug}.json`);
  if (!existsSync(arq)) return null;
  const dados = JSON.parse(readFileSync(arq, 'utf8'));
  const vistos = new Set(), cats = [];
  for (const cat of dados.categorias || []) {
    if (/queridinhos/i.test(cat.categoria)) continue;
    const lista = [];
    for (const bruto of cat.itens || []) {
      const i = { ...limpaItem(bruto), proteina: null, fotoPasta: `assets/img/cardapio-${c.slug}` };
      i.descricao = (i.descricao || '').replace(/\.,\s*/g, '. ').replace(/[,.]?\s*Obs\.?\s*:?\s*$/i, '').replace(/\s*,\s*$/, '').trim();
      const chave = semAcentoMin(`${i.nome} ${i.detalhe}`);
      if (vistos.has(chave)) continue;
      vistos.add(chave); lista.push(i);
    }
    if (lista.length) cats.push({ categoria: limpaCategoria(cat.categoria), itens: lista });
  }
  const limpos = semRefri(cats);
  return limpos.length ? limpos : null;
};
const cardapiosMarcas = Object.fromEntries(culinarias.map((c) => [c.slug, cardapioMarca(c)]).filter(([, v]) => v));
const navCardapios = (base, ativo) => `<nav class="cardapio-marcas" aria-label="Cardápios do grupo"><a${ativo === 'burger' ? ' class="ativo" aria-current="page"' : ''} href="${base}cardapio/"><img src="${base}assets/img/logo-320.webp" alt="" width="56" height="56"><span>Just Burger</span></a>${culinarias.map((c) => `<a${ativo === c.slug ? ' class="ativo" aria-current="page"' : ''} href="${base}${cardapiosMarcas[c.slug] ? `cardapio/${c.slug}/` : `culinarias/${c.slug}/`}">${logoMarca(c) ? `<img src="${base}${logoMarca(c)}" alt="" width="56" height="56" loading="lazy">` : ''}<span>${esc(c.nome)}</span></a>`).join('')}</nav>`;
for (const c of culinarias) {
  const cats = cardapiosMarcas[c.slug];
  if (!cats) continue;
  const caminho = `cardapio/${c.slug}/`;
  paginas.push({
    caminho,
    profundidade: 2,
    titulo: `Cardápio ${c.nome} | ${({ 'Comida brasileira': 'Comida brasileira delivery', Pizza: 'Pizzaria delivery', Sushi: 'Sushi delivery', Esfiha: 'Esfiharia delivery' })[c.tipo] || c.tipo} ${(c.lojas || []).length > 1 ? 'em SP' : `na ${(c.lojas || [])[0] ? c.lojas[0].regiao : 'Zona Leste'}`}`,
    descricao: `Cardápio da ${c.nome} (${c.tipo.toLowerCase()}), do grupo Just Burger: ${cats.slice(0, 4).map((x) => x.categoria.toLowerCase()).join(', ')}. Peça pelo iFood ou pela Keeta.`,
    schema: [schemaBreadcrumb([['Início', ''], ['Cardápio', 'cardapio/'], [c.nome, caminho]])],
    corpo: (base) => `
<section class="secao">
  <div class="largura">
    ${migalhas(base, [['Início', ''], ['Cardápio', 'cardapio/'], [c.nome, caminho]])}
    <h1>Cardápio ${esc(c.nome)}</h1>
    ${respostaRapida(`${c.nome}: ${c.tipo.toLowerCase()} do grupo Just Burger, em ${(c.lojas || []).map((x) => x.regiao).join(' e ')}.`)}
    ${navCardapios(base, c.slug)}
  </div>
</section>
<nav class="categorias" aria-label="Categorias do cardápio"><div class="largura">${cats.map((x) => `<a href="#${slug(x.categoria)}">${esc(x.categoria)}</a>`).join('')}</div></nav>
<section class="secao secao-menu">
  <div class="largura">
    ${cats.map((x) => `<h2 class="categoria-titulo" id="${slug(x.categoria)}">${esc(x.categoria)}</h2><div class="lista-menu">${x.itens.map((i) => cartaoProduto({ ...i, categoria: x.categoria }, base, { ancora: true })).join('')}</div>`).join('')}
    <div class="acoes">${botaoPedido(base)}</div>
${janelaFoto(base)}
  </div>
</section>`,
    md: () => `# Cardápio ${c.nome}\n\n${cats.map((x) => `## ${x.categoria}\n\n${x.itens.map((i) => `- **${i.nome}**${i.detalhe ? ` (${i.detalhe})` : ''}${i.descricao ? `: ${i.descricao}` : ''}`).join('\n')}`).join('\n\n')}\n`,
  });
}

paginas.push({
  caminho: 'para-voce/',
  profundidade: 1,
  titulo: `O que pedir na ${site.nome} | Recomendações para cada perfil`,
  descricao: `Primeira vez, fome grande, pedido em grupo, gastar pouco, smash, frango, algo leve, ou sobremesa: veja o que pedir na Just Burger para cada perfil.`,
  schema: [
    { '@type': 'CollectionPage', name: 'O que pedir na Just Burger', hasPart: perfis.map((p) => ({ '@id': abs(`para-voce/${p.slug}/#pagina`) })) },
    schemaBreadcrumb([['Início', ''], ['Para você', 'para-voce/']]),
  ],
  corpo: (base) => `
<section class="secao">
  <div class="largura">
    ${migalhas(base, [['Início', ''], ['Para você', 'para-voce/']])}
    <h1>O que pedir na Just Burger</h1>
    <p class="lead">Cada pessoa chega com uma fome diferente. Escolha o perfil mais parecido com o seu.</p>
    <p>Todo burger da Just leva carne de 150 g no pão brioche com o Molho Just. Na dúvida, comece pelo Top Smash, o 1º mais vendido no iFood. Abaixo, um atalho para cada situação: primeira vez, muita fome, pedido para dividir, gastar pouco, fã de smash, quem prefere frango, quem quer algo mais leve e a sobremesa.</p>
    <div class="grade-perfis-fotos">${perfis.map((p) => { const i = produtosDe(p).find((x) => foto(x.id)); return `<a class="perfil-foto" href="${base}para-voce/${p.slug}/">${i ? imgProduto(i, base, '(min-width: 900px) 280px, 46vw') : ''}<span class="perfil-foto-texto"><strong>${esc(p.nome)}</strong><span>${esc(p.chamada)}</span></span></a>`; }).join('')}</div>
  </div>
</section>
<section class="secao">
  <div class="largura estreita">
    <h2>Resumo de cada perfil</h2>
    ${perfis.map((p) => `<h3><a href="${base}para-voce/${p.slug}/">${esc(p.nome)}</a></h3><p>${esc(p.resposta)}</p>`).join('')}
  </div>
</section>`,
  md: () => `# O que pedir na ${site.nome}

${perfis.map((p) => `## ${p.nome}\n\n${p.resposta}\n\n${mdLink('Página completa', `para-voce/${p.slug}/`)}`).join('\n\n')}
`,
});

for (const p of perfis) {
  const caminho = `para-voce/${p.slug}/`;
  const trilha = [['Início', ''], ['Para você', 'para-voce/'], [p.nome, caminho]];
  paginas.push({
    caminho,
    profundidade: 2,
    titulo: `${p.nome}: o que pedir na ${site.nome}`,
    descricao: p.resposta.slice(0, 155),
    schema: [schemaPerfil(p), schemaFaq(p.perguntas), schemaBreadcrumb(trilha)],
    corpo: (base) => `
<section class="secao">
  <div class="largura">
    ${migalhas(base, trilha)}
    <p class="sobretitulo">Para você</p>
    <h1>${esc(p.nome)}</h1>
    <p class="lead">${esc(p.chamada)}</p>
    ${respostaRapida(p.resposta)}
    ${produtosDe(p).length ? `<h2>Recomendados</h2><div class="grade-produtos">${produtosDe(p).map((i) => cartaoProduto(i, base)).join('')}</div>` : ''}
  </div>
</section>
<section class="secao">
  <div class="largura estreita">
    <h2>Por que esse pedido</h2>
    ${p.texto.map((t) => `<p>${esc(t)}</p>`).join('')}
    <h2>Perguntas</h2>
    ${blocoFaq(p.perguntas)}
    <div class="acoes">${botaoPedido(base)}</div>
  </div>
</section>
<section class="secao">
  <div class="largura">
    <h2>Outros perfis</h2>
    <div class="grade-perfis">${perfis.filter((o) => o !== p).map((o) => cartaoPerfil(o, base)).join('')}</div>
  </div>
</section>`,
    md: () => `# ${p.nome}: o que pedir na ${site.nome}

> ${p.resposta}

${produtosDe(p).length ? `## Recomendados\n\n${produtosDe(p).map(mdItem).join('\n')}\n\n` : ''}## Por que esse pedido

${p.texto.join('\n\n')}

## Perguntas

${mdFaq(p.perguntas)}

Pedidos pelo iFood: ${mdLink('escolha a unidade', 'unidades/')}.
`,
  });
}

paginas.push({
  caminho: 'unidades/',
  profundidade: 1,
  titulo: `Unidades ${site.nome} | Zona Leste, Pirituba, Guarulhos e ABC`,
  descricao: `Endereços, horários e bairros de entrega das quatro hamburguerias Just Burger em ${listaCidades}.`,
  schema: [schemaBreadcrumb([['Início', ''], ['Unidades', 'unidades/']])],
  corpo: (base) => `
<section class="secao">
  <div class="largura">
    ${migalhas(base, [['Início', ''], ['Unidades', 'unidades/']])}
    <h1>Unidades Just Burger</h1>
    ${respostaRapida(`São quatro unidades: ${juntar(lojas.map((l) => `${l.bairro} (${l.cidade})`))}. Todas entregam pelo iFood; escolha a mais perto para ver endereço, horário e bairros atendidos.`)}
    <h2 class="so-leitor">As quatro unidades</h2>
    <div class="grade-2 lojas-centro">${lojas.map((l) => cartaoLoja(l, base)).join('')}</div>
  </div>
</section>
${culinarias.some((c) => c.lojas) ? `<section class="secao">
  <div class="largura">
    <h2>Nossas culinárias</h2>
    <div class="grade-2 lojas-centro">${culinarias.map((c) => cartaoMarca(c, base)).join('')}</div>
  </div>
</section>` : ''}`,
  md: () => `# Unidades ${site.nome}\n\n${lojas.map(mdLoja).join('\n\n')}\n`,
});

for (const l of lojas) {
  const local = `${l.bairro}, ${l.cidade}`;
  const termo = l.termoBusca;
  const caminho = `unidades/${l.slug}/`;
  const trilha = [['Início', ''], ['Unidades', 'unidades/'], [l.nome, caminho]];
  const faqLoja = [
    { p: `Onde fica a Just Burger ${termo}?`, r: pendente(l.endereco) ? `No bairro ${l.bairro}, em ${l.cidade}. PREENCHER endereço completo.` : `${l.endereco}, ${local} — SP${pendente(l.cep) ? '' : `, CEP ${l.cep}`}.` },
    { p: `Qual o horário da Just Burger ${termo}?`, r: l.horarios.map(textoHorario).join('; ') + '.' },
    { p: `A Just Burger ${termo} entrega em quais bairros?`, r: `Entregamos pelo iFood em ${juntar(l.bairrosAtendidos)} e região. Confirme digitando seu endereço no iFood.` },
    { p: `A Just Burger ${termo} faz delivery?`, r: `Sim. A Just nasceu no delivery: você pede pelo iFood${l.keeta ? ' ou pela Keeta' : ''} e recebe o hambúrguer artesanal (carne de 150 g no pão brioche) em casa (${l.horarios.map(textoHorarioCurto).join('; ').toLowerCase()}).` },
    ...(l.retiradaBalcao ? [{ p: `Dá para retirar o pedido no balcão da Just Burger ${termo}?`, r: `Sim. A unidade da ${l.endereco} tem retirada no balcão, no horário de funcionamento (${l.horarios.map(textoHorarioCurto).join('; ').toLowerCase()}).` }] : []),
    ...(site.avaliacoes && site.avaliacoes.notaInformada ? [{ p: `A Just Burger ${termo} é bem avaliada?`, r: fraseNota(l.nome, l.superIfood) || `Sim: nota ${nota1(site.avaliacoes.notaInformada)} no iFood${l.superIfood ? ', com o selo Super Restaurante (nível 5 de 5 do iFood)' : ''}.` }] : []),
  ];
  // SEO (16/11, Search Console): título com o nome que as pessoas buscam ("just burger penha", "rua peixoto 156",
  // "just burger abc") e o endereço; descrição com endereço, horário e onde pedir.
  const marcaBusca = l.nomeBusca || l.nome;
  const endBusca = `${l.endereco}, ${l.bairroEndereco || l.bairro} – ${l.cidade}`;
  const canais = `iFood${l.keeta ? ' e Keeta' : ''}`;
  const notaL = (avalLoja(l.nome) || {}).nota || (site.avaliacoes && site.avaliacoes.notaInformada);
  // Bairros da loja com página própria (/entrega/<bairro>/), do mais perto ao mais longe: links internos unidade → bairro.
  const bairrosPagina = bairrosDaLoja(l).filter(temPaginaBairro).sort((a, b) => a.distanciaKm - b.distanciaKm);
  const linkBairro = (nome, base) => { const b = bairrosPagina.find((x) => x.nome === nome); return b ? `<a href="${base}entrega/${b.slug}/">${esc(nome)}</a>` : esc(nome); };
  // Outras culinárias do grupo com operação na mesma região da unidade (dados.mjs → culinarias[].lojas[].regiao).
  const culinariasAqui = culinarias.filter((c) => (c.lojas || []).some((x) => x.regiao === l.regiao || x.regiao === l.bairro));
  paginas.push({
    caminho,
    profundidade: 2,
    titulo: cabe(60, l.tituloSeo || '', `${marcaBusca} – ${l.endereco} · Delivery`, `Hamburgueria delivery ${termo} | ${site.nome}`, `Hamburgueria ${termo} | ${site.nome}`),
    descricao: cabe(158,
      `${marcaBusca}: ${endBusca}. ${horarioLoja(l)}. Hambúrguer de 150 g, delivery pelo ${canais}.`,
      `${marcaBusca}: ${endBusca}. Hambúrguer de 150 g no brioche${notaL ? `, nota ${nota1(notaL)} no iFood` : ''}. Peça pelo ${canais.replace(" e ", " ou ")}.`,
      `${marcaBusca}: ${endBusca}. Hambúrguer de 150 g, delivery pelo ${canais}.`),
    schema: [schemaLoja(l), schemaFaq(faqLoja), schemaBreadcrumb(trilha)],
    corpo: (base) => `
<section class="secao">
  <div class="largura">
    ${migalhas(base, trilha)}
    <p class="sobretitulo">Hamburgueria ${esc(termo)}${l.regiaoConhecida ? ` · ${esc(l.regiaoConhecida)}` : ''}</p>
    <h1>${esc(l.nome)}</h1>
    <p class="lead resumo">${esc(l.intro)}</p>
    <div class="acoes acoes-loja">${acoesLoja(l)}</div>
  </div>
</section>
<section class="secao">
  <div class="largura grade-3">
    <article class="cartao">
      <h2>Endereço</h2>
      <address>${esc(l.endereco)}${l.bairroEndereco ? ` – ${esc(l.bairroEndereco)}` : ''}<br>${esc(local)} — SP<br>${pendente(l.cep) ? '' : 'CEP ' + esc(l.cep)}</address>
      ${l.telefone ? `<p><a href="tel:${l.telefone.replace(/\D/g, '')}">${esc(l.telefone)}</a></p>` : ''}
    </article>
    <article class="cartao">
      <h2>Horário</h2>
      <p class="suave">${l.horarios.map((h) => esc(textoHorario(h))).join('<br>')}</p>
    </article>
    <article class="cartao">
      <h2>Bairros atendidos</h2>
      <p>${l.bairrosAtendidos.map((n) => linkBairro(n, base)).join(' · ')}${geo ? ' e região' : ''}.</p>
      ${geo ? `<p><a class="link" href="#bairros">Ver os ${bairrosDaLoja(l).length} bairros no raio de ${geo.raioKm} km →</a></p>` : ''}
    </article>
  </div>
</section>
${secaoAvaliacoesLoja([l.nome])}
${bairrosPagina.length ? `<section class="secao" id="bairros">
  <div class="largura">
    <h2>Bairros onde a ${esc(l.nome)} entrega</h2>
    <p class="suave">Do mais perto ao mais longe da cozinha, no raio de ${geo.raioKm} km. Toque no seu bairro para ver a distância e as vilas atendidas; a entrega final é confirmada no ${esc(canais)} pelo seu endereço.</p>
    <p class="chips">${bairrosPagina.map((b) => `<a href="${base}entrega/${b.slug}/">${esc(b.nome)}${b.tipo === 'bairro' && b.cidade !== l.cidade ? ` (${esc(b.cidade)})` : ''}</a>`).join('')}</p>
    <p><a class="link" href="${base}entrega/#${l.slug}">Ver a lista completa da unidade →</a></p>
  </div>
</section>` : ''}
${culinariasAqui.length ? `<section class="secao">
  <div class="largura">
    <h2>Também do grupo Just ${esc(termo)}</h2>
    <div class="grade-culinarias cul-${culinariasAqui.length}">${culinariasAqui.map((c) => cartaoCulinaria(c, base)).join('')}</div>
  </div>
</section>` : ''}
<section class="secao">
  <div class="largura">
    <h2>O que pedir</h2>
    <div class="grade-perfis">${perfis.map((p) => cartaoPerfil(p, base)).join('')}</div>
  </div>
</section>
<section class="secao">
  <div class="largura estreita">
    <h2>Perguntas sobre a unidade</h2>
    ${blocoFaq(faqLoja)}
    <p><a class="link" href="${base}cardapio/">Ver o cardápio →</a></p>
  </div>
</section>`,
    md: () => `# Hamburgueria ${termo}: ${l.nome}\n\n> ${l.intro}\n\n${mdLoja(l)}\n\n## Perguntas\n\n${mdFaq(faqLoja)}\n`,
  });
}

if (geo) {
  const faixas = [[0, 3, 'Até 3 km'], [3, 6, 'De 3 a 6 km'], [6, Infinity, `De 6 a ${geo.raioKm} km`]];
  const rotuloBairro = (b) => (b.tipo === 'bairro' ? b.nome : b.tipo === 'cidade' ? `${b.cidade} (cidade)` : b.nome);
  paginas.push({
    caminho: 'entrega/',
    profundidade: 1,
    titulo: `Onde a ${site.nome} entrega | ${bairros.length} bairros e cidades`,
    descricao: `Lista completa dos bairros, distritos e cidades no raio de ${geo.raioKm} km das quatro unidades da Just Burger: Zona Leste, Pirituba, Guarulhos e São Bernardo do Campo.`,
    schema: [schemaBreadcrumb([['Início', ''], ['Onde entregamos', 'entrega/']])],
    corpo: (base) => `
<section class="secao">
  <div class="largura">
    ${migalhas(base, [['Início', ''], ['Onde entregamos', 'entrega/']])}
    <h1>Onde a Just Burger entrega</h1>
    ${respostaRapida(`Cada unidade da Just Burger atende um raio de ${geo.raioKm} km. São ${bairros.length} distritos, bairros e cidades no total. Encontre o seu abaixo; a entrega final é confirmada pelo iFood quando você digita o endereço.`)}
    ${lojas.map((l) => `
    <details class="bloco-loja" id="${l.slug}">
      <summary><span class="bloco-loja-nome">${esc(l.nome)}</span> <span class="suave pequeno">${bairrosDaLoja(l).length} bairros</span></summary>
      ${faixas.map(([de, ate, rot]) => {
        const lista = bairrosDaLoja(l).filter((b) => b.distanciaKm >= de && b.distanciaKm < ate);
        return lista.length ? `<h2 class="faixa">${rot}</h2><p class="chips">${lista.map((b) => (temPaginaBairro(b) ? `<a href="${base}entrega/${b.slug}/">${esc(rotuloBairro(b))}</a>` : `<span>${esc(rotuloBairro(b))}</span>`)).join('')}</p>` : '';
      }).join('')}
    </details>`).join('')}
    <script>(function () { var d = location.hash && document.getElementById(location.hash.slice(1)); if (d && d.tagName === 'DETAILS') d.open = true; })();</script>
    <p class="suave pequeno">Bairros e distâncias calculados a partir do OpenStreetMap e dos distritos oficiais da Prefeitura de São Paulo (GeoSampa), em ${dataMidia(geo.geradoEm)}.</p>
  </div>
</section>`,
    md: () => `# Onde a ${site.nome} entrega\n\nRaio de ${geo.raioKm} km de cada unidade. Confirme o endereço no iFood.\n\n${lojas.map((l) => `## ${l.nome}\n\n${bairrosDaLoja(l).map((b) => `- ${temPaginaBairro(b) ? `[${rotuloBairro(b)}](${abs(`entrega/${b.slug}/`)})` : rotuloBairro(b)} — ${kmTxt(b.distanciaKm)} km${b.variacoes.length ? ` (inclui ${b.variacoes.slice(0, 6).join(', ')})` : ''}`).join('\n')}`).join('\n\n')}\n`,
  });

  for (const b of bairros) {
    if (!temPaginaBairro(b)) continue;
    const l = lojaPorSlug(b.loja);
    const caminho = `entrega/${b.slug}/`;
    const onde = `${prep(b.nome)} ${b.nome}`;
    const deOnde = `${prepDe(b.nome)} ${b.nome}`;
    const regiao = localBairro(b);
    const nomeCompleto = b.tipo === 'cidade' ? b.nome : `${b.nome}, ${regiao}`;
    const vizinhos = b.vizinhos.map((v) => bairroPorSlug.get(v)).filter((v) => v && temPaginaBairro(v));
    const outras = b.outrasLojas.map((o) => ({ ...o, l: lojaPorSlug(o.loja) }));
    const trilha = [['Início', ''], ['Onde entregamos', 'entrega/'], [b.nome, caminho]];
    const casa = l.distritoOficial === b.nome; // distrito onde a própria loja fica
    const resumo = casa
      ? `A ${l.nome} fica ${onde} (${regiao}): é aqui que está a loja${l.outrosNomes ? `, na ${l.bairro} (também chamada de ${juntar(l.outrosNomes)})` : ''}. O pedido é feito pelo iFood (${horarioLoja(l)}).`
      : `A Just Burger entrega ${onde} (${regiao}) pela unidade ${l.nome}, a cerca de ${kmTxt(b.distanciaKm)} km. O pedido é feito pelo iFood (${horarioLoja(l)}).`;
    const borda = b.inteiroNoRaio ? '' : ` Parte ${esc(deOnde)} passa do raio: nas ruas mais afastadas, a entrega depende da área do iFood.`;
    const paragrafoDistancia = casa
      ? `A <a href="../../unidades/${l.slug}/">${esc(l.nome)}</a> (${esc(l.endereco)}) fica ${esc(onde)}, então o bairro inteiro está perto da cozinha.`
      : `${b.tipo === 'cidade' ? `A parte de ${esc(b.nome)} dentro do raio fica` : `${esc(b.nome)} fica`} a cerca de ${kmTxt(b.distanciaKm)} km ${rumo(b.direcao)} da <a href="../../unidades/${l.slug}/">${esc(l.nome)}</a> (${esc(l.endereco)}, ${esc(l.bairro)}, ${esc(l.cidade)}), dentro do raio de entrega de ${geo.raioKm} km.${borda}`;
    const perguntas = [
      { p: `A Just Burger entrega ${onde}?`, r: b.tipo === 'cidade'
        ? `Em parte. A região de ${b.nome} mais perto da ${l.nome} está dentro do raio de ${geo.raioKm} km. Digite seu endereço no iFood para saber se a sua rua é atendida.`
        : `Sim. ${b.nome} está dentro do raio de ${geo.raioKm} km da ${l.nome}${b.inteiroNoRaio ? '' : ' (nas ruas mais afastadas, confirme no iFood)'}. Digite seu endereço no iFood para ver a taxa e o tempo de entrega.` },
      { p: `Qual a Just Burger mais perto ${deOnde}?`, r: `A ${l.nome}, a cerca de ${kmTxt(b.distanciaKm)} km${outras.length ? `. Também fica no raio da ${juntar(outras.map((o) => `${o.l.nome} (${kmTxt(o.distanciaKm)} km)`))}` : ''}.` },
      { p: `Como pedir hambúrguer ${onde}?`, r: `Abra a loja ${l.nome} no iFood (${site.nomeIfood}), escolha o lanche e informe seu endereço ${onde}.` },
    ];
    if (b.variacoes.length) perguntas.push({ p: `Quais bairros ${deOnde} a Just Burger atende?`, r: `Entre outros: ${juntar(b.variacoes.slice(0, 12))}.` });
    paginas.push({
      caminho,
      profundidade: 2,
      // Bairro pequeno sem sub-bairros (1 ponto da varredura): fica fora do Google para não parecer página-isca.
      noindex: !site.indexarBairrosPequenos && b.pontos === 1 && !b.variacoes.length,
      titulo: cabe(60, `Hamburgueria ${onde}${b.tipo === 'bairro' ? `, ${b.cidade.replace(' do Campo', '')}` : ''} | ${site.nome}`, `Hamburgueria ${onde} | ${site.nome}`, `${b.nome}: hamburgueria | ${site.nome}`, `${b.nome} | ${site.nome}`),
      descricao: cabe(160, `Delivery de hambúrguer ${onde} (${regiao}): Just Burger ${l.bairro}, a ${kmTxt(b.distanciaKm)} km. Hambúrguer de 150 g no brioche, pedido pelo iFood.`, `Delivery de hambúrguer ${onde}: Just Burger ${l.bairro}, a ${kmTxt(b.distanciaKm)} km. Hambúrguer de 150 g, pedido pelo iFood.`, `Delivery de hambúrguer ${onde}: Just Burger ${l.bairro}, a ${kmTxt(b.distanciaKm)} km, pelo iFood.`),
      schema: [
        {
          '@type': 'WebPage',
          '@id': abs(caminho + '#pagina'),
          name: `Hamburgueria ${onde}`,
          inLanguage: 'pt-BR',
          about: { '@id': abs(`unidades/${l.slug}/#restaurante`) },
          spatialCoverage: {
            '@type': 'Place',
            name: nomeCompleto,
            geo: { '@type': 'GeoCoordinates', latitude: b.lat, longitude: b.lon },
            ...(b.variacoes.length && { containsPlace: b.variacoes.map((v) => ({ '@type': 'Place', name: v })) }),
          },
        },
        schemaFaq(perguntas),
        schemaBreadcrumb(trilha),
      ],
      corpo: (base) => `
<section class="secao">
  <div class="largura">
    ${migalhas(base, trilha)}
    <p class="sobretitulo">${esc(regiao)} · ${kmTxt(b.distanciaKm)} km da unidade ${esc(l.bairro)}</p>
    <h1>Hamburgueria ${esc(onde)}</h1>
    ${respostaRapida(resumo)}
    <div class="acoes acoes-bairro">
      <a class="botao" href="/links/">Fazer pedido</a>
      <a class="botao botao-contorno" href="${base}unidades/${l.slug}/">Ver a unidade ${esc(l.bairro)}</a>
    </div>
  </div>
</section>
<section class="secao">
  <div class="largura estreita">
    <h2>Entrega ${esc(onde)}</h2>
    <p>${paragrafoDistancia}</p>
    ${outras.length ? `<p>${esc(b.nome)} também está no raio da ${outras.map((o) => `<a href="${base}unidades/${o.l.slug}/">${esc(o.l.nome)}</a> (${kmTxt(o.distanciaKm)} km)`).join(' e da ')}. O iFood mostra a loja que atende o seu endereço.</p>` : ''}
    ${b.variacoes.length ? `
    <h2>Bairros, vilas e jardins ${esc(deOnde)}</h2>
    <p>${b.variacoes.length === 1 ? 'Parte da região que também recebe' : `Os ${b.variacoes.length} bairros, vilas e jardins abaixo fazem parte ${esc(deOnde)} e também recebem`} a Just pelo iFood:</p>
    <p class="chips chips-texto">${b.variacoes.map((v) => `<span>${esc(v)}</span>`).join('')}</p>` : ''}
    <h2>O que pedir</h2>
    <div class="grade-perfis">${perfis.slice(0, 3).map((p) => cartaoPerfil(p, base)).join('')}</div>
    <p><a class="link" href="${base}cardapio/">Ver o cardápio completo →</a></p>
    <h2>Perguntas</h2>
    ${blocoFaq(perguntas)}
    <h2>Bairros vizinhos</h2>
    <p class="chips">${vizinhos.map((v) => `<a href="${base}entrega/${v.slug}/">${esc(v.nome)}</a>`).join('')}</p>
  </div>
</section>`,
      md: () => `# Hamburgueria ${onde}\n\n> ${resumo}\n\n- Unidade: ${l.nome} (${abs(`unidades/${l.slug}/`)})\n- Distância: ${kmTxt(b.distanciaKm)} km ${rumo(b.direcao)}\n- Pedir no iFood: ${l.ifood}\n${b.variacoes.length ? `- Inclui: ${b.variacoes.join(', ')}\n` : ''}\n## Perguntas\n\n${mdFaq(perguntas)}\n`,
    });
  }
}

paginas.push({
  caminho: 'na-midia/',
  profundidade: 1,
  titulo: `${site.nome} na mídia | Matérias, vídeos e cases`,
  descricao: `Matérias, vídeos e cases que falam da Just Burger: a ação com a Coca-Cola no Dia do Hambúrguer, o case do iFood e guias de hambúrguer.`,
  schema: [schemaMidia(), schemaBreadcrumb([['Início', ''], ['Na mídia', 'na-midia/']])],
  corpo: (base) => `
<section class="secao">
  <div class="largura">
    ${migalhas(base, [['Início', ''], ['Na mídia', 'na-midia/']])}
    <h1>Just Burger na mídia</h1>
    ${respostaRapida(`A Just Burger já foi assunto no Meio & Mensagem e em outros veículos de publicidade pela ação com a Coca-Cola no Dia do Hambúrguer de 2021 (QR code no pão contra a fome) e virou case no blog de parceiros do iFood em 2024. Toque em qualquer cartão para abrir o original.`)}
    <div class="grade-midia">${midiaOrdenada.map((m) => cartaoMidia(m, base)).join('')}</div>
    <p class="suave pequeno">Os textos, fotos e vídeos pertencem a cada veículo. Saiu alguma matéria que não está aqui? Fale com a gente pelo Instagram.</p>
  </div>
</section>`,
  md: () => `# ${site.nome} na mídia

${midiaOrdenada.map((m) => `- **${m.titulo}** — ${m.veiculo}${m.data ? `, ${dataMidia(m.data)}` : ''} (${TIPO_MIDIA[m.tipo] || 'Matéria'}). ${m.resumo} ${m.url}`).join('\n')}
`,
});

// Nossa história: texto da diretoria (30/10/2026) com fatos da entrevista ao iFood (2023).
// Os episódios do Falando de Delivery (midia) aparecem logo abaixo.
const historia = [
  `A Just Burger nasceu em ${new Date(site.fundacaoData + 'T12:00:00').toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })}, na Zona Leste de São Paulo, com uma aposta clara: fazer o melhor hambúrguer de delivery de uma região carente de qualidade na entrega. Começamos pequenos, com 12 pessoas e foco 100% no delivery: um hambúrguer de 150 g no pão brioche, feito para chegar quentinho e no tempo certo. À frente da Just estão Maikon e Juliana.`,
  `Deu certo: só no primeiro ano as vendas dobraram. Crescemos para São Bernardo do Campo (2021), Guarulhos (2022) e Pirituba, passamos de ${fmtInt(site.contador.basePedidos)} pedidos, e as quatro unidades têm o selo Super Restaurante no iFood, com uma das entregas mais rápidas da cidade.`,
  'Da Just Burger nasceu um grupo. Em 2020 veio a Just Gourmet, de comida brasileira, que hoje está entre as maiores do grupo em pedidos e em faturamento. Em 2024 chegaram a Just Forneria, de pizza, e a Just Esfiha, e em 2025 a Just Sushi.',
  'Em 2026, as lojas do grupo chegaram também à Keeta, plataforma da Meituan, líder do delivery na China e a maior plataforma de delivery do mundo. É uma nova fase, com novos desafios e espaço para crescer no mercado brasileiro nos próximos anos.',
  'Seguimos com a mesma ideia do primeiro dia: comida boa de verdade, na casa de cada cliente.',
];
// Vídeos da página, nesta ordem e com estes títulos (Maikon 01/11).
const VIDEOS_HISTORIA = [
  ['9rHGvTRfxHs', 'Casados e sócios: como empreender em casal (Juliana e Maikon, Just Burger)'],
  ['W-RG0fWdwG4', 'Por dentro de uma das maiores operações do Brasil (Rafa Silva)'],
  ['xjfp81p9lsE', 'Just Burger e Kitchen Central: como bombar de vender no delivery da forma certa'],
  ['8RwsjN17w6I', 'Gigantes do Delivery: evento presencial com Maikon Rangel (Just Burger)'],
];
const videosHistoria = () => VIDEOS_HISTORIA.map(([id, titulo]) => { const m = midia.find((x) => x.youtube === id); return m && { ...m, titulo }; }).filter(Boolean);

// Ações com parceiros (Maikon 01/11): dados em site.acoes. publicada = menu e Google; previa = só pelo endereço.
if (site.acoes && (site.acoes.publicada || site.acoes.previa)) {
  const ac = site.acoes;
  const linkAcao = (base, u) => (/^https?:/.test(u) ? u : base + u);
  paginas.push({
    caminho: 'acoes/',
    profundidade: 1,
    noindex: !ac.publicada,
    titulo: `Ações com parceiros | ${site.nome}`,
    descricao: `Ações da Just Burger com parceiros: ${ac.itens.map((i) => i.parceiro).join(', ')}. Campanhas, lançamentos e cases no delivery.`,
    schema: [schemaBreadcrumb([['Início', ''], ['Ações com parceiros', 'acoes/']])],
    corpo: (base) => `
<section class="secao">
  <div class="largura">
    ${migalhas(base, [['Início', ''], ['Ações com parceiros', 'acoes/']])}
    <h1>Ações com parceiros</h1>
    ${!ac.publicada ? `<p class="lead">Em breve, novidades.</p>
    <p>Estamos preparando esta página com as ações da Just com grandes marcas. Enquanto isso, veja o que já falaram da gente em <a class="link" href="${base}na-midia/">Na mídia</a>.</p>
  </div>
</section>` : `<p class="lead">${esc(ac.chamada)}</p>
    <div class="grade-acoes">${ac.itens.map((i) => `<article class="acao">
      ${i.foto ? `<img src="${base}${i.foto}" alt="${esc(i.titulo)}" decoding="async">` : `<div class="acao-parceiro"><p>Just Burger <span>×</span> ${esc(i.parceiro)}</p></div>`}
      <div class="acao-texto">
        <p class="sobretitulo">${esc(i.parceiro)} · ${esc(i.quando)}</p>
        <h2>${esc(i.titulo)}</h2>
        <p>${esc(i.texto)}</p>
        ${(i.links || []).length ? `<p class="acao-links">${i.links.map(([r, u]) => `<a class="link" href="${esc(linkAcao(base, u))}"${/^https?:/.test(u) ? ' rel="noopener"' : ''}>${esc(r)} →</a>`).join('')}</p>` : ''}
      </div>
    </article>`).join('')}</div>
  </div>
</section>`}`,
    md: () => !ac.publicada ? `# Ações com parceiros\n\nEm breve, novidades.\n` : `# Ações com parceiros\n\n${ac.chamada}\n\n${ac.itens.map((i) => `## ${i.parceiro}: ${i.titulo}\n\n${i.quando}. ${i.texto}\n\n${(i.links || []).map(([r, u]) => `- ${r}: ${/^https?:/.test(u) ? u : abs(u)}`).join('\n')}`).join('\n\n')}\n`,
  });
}

// Trabalhe conosco (Maikon 01/11): texto em dados.mjs (site.trabalhe), fotos em assets/img/trabalhe/*.webp e
// formulário de currículo (envia para site.trabalhe.envio: função do banco). Só entra no site com publicada = true.
const PASTA_TRABALHE = join(RAIZ, 'assets/img/trabalhe');
const fotosTrabalhe = existsSync(PASTA_TRABALHE) ? readdirSync(PASTA_TRABALHE).filter((f) => f.endsWith('.webp')).sort() : [];
if (site.trabalhe && (site.trabalhe.publicada || site.trabalhe.previa)) {
  const tb = site.trabalhe;
  const opcoesMarca = [[site.nome, lojas.map((l) => l.nome.replace(/^Just Burger\s*/, ''))], ...culinarias.map((c) => [c.nome, (c.lojas || []).map((u) => u.regiao)])];
  paginas.push({
    caminho: 'trabalhe-conosco/',
    profundidade: 1,
    noindex: !tb.publicada,
    titulo: `Trabalhe conosco | ${site.nome}`,
    descricao: 'Venha trabalhar no grupo Just Burger: vagas de cozinha, atendimento e operação nas unidades de São Paulo, Guarulhos e São Bernardo. Envie seu currículo.',
    schema: [schemaBreadcrumb([['Início', ''], ['Trabalhe conosco', 'trabalhe-conosco/']])],
    corpo: (base) => `
<section class="secao">
  <div class="largura estreita">
    ${migalhas(base, [['Início', ''], ['Trabalhe conosco', 'trabalhe-conosco/']])}
    <h1>Trabalhe conosco</h1>
    <p class="lead">${esc(tb.chamada)}</p>
    ${tb.texto.map((t) => `<p>${esc(t)}</p>`).join('')}
  </div>
</section>
${fotosTrabalhe.length ? `<section class="secao"><div class="largura"><h2 class="so-leitor">Nosso dia a dia</h2><div class="grade-equipe">${fotosTrabalhe.map((f) => `<img src="${base}assets/img/trabalhe/${f}" width="800" height="1000" alt="Equipe do grupo Just Burger trabalhando" loading="lazy" decoding="async">`).join('')}</div></div></section>` : ''}
<section class="secao" id="curriculo">
  <div class="largura estreita">
    <h2>Envie seu currículo</h2>
    ${tb.whatsappRH ? `<p class="suave">Dúvidas? Fale com o RH (Recrutamento e Seleção) pelo <a class="link" href="https://wa.me/${esc(tb.whatsappRH)}?text=${encodeURIComponent('Olá! Vim pelo site, quero saber das vagas.')}" rel="noopener">WhatsApp</a>, de segunda a sexta, das 8h15 às 18h.</p>` : ''}
    <form class="form-curriculo" id="form-curriculo" data-envio="${esc(tb.envio || '')}" data-whats="${esc(tb.whatsappRH || site.whatsapp)}" novalidate>
      <label>Nome completo<input name="nome" required maxlength="120" autocomplete="name"></label>
      <label>WhatsApp<input name="telefone" required inputmode="tel" maxlength="20" autocomplete="tel" placeholder="(11) 90000-0000"></label>
      <label>E-mail <small>(opcional)</small><input name="email" type="email" maxlength="120" autocomplete="email"></label>
      <label>Empresa<select name="marca" required><option value="">Escolha</option>${opcoesMarca.map(([m]) => `<option>${esc(m)}</option>`).join('')}<option>Todas as empresas do grupo</option></select></label>
      <label>Unidade<select name="unidade" required><option value="">Escolha a empresa primeiro</option></select></label>
      <label>Vaga pretendida<input name="funcao" required maxlength="60" placeholder="Escreva a vaga que você procura"></label>
      <label>Conte um pouco sobre você <small>(opcional)</small><textarea name="mensagem" rows="4" maxlength="1500"></textarea></label>
      <label>Currículo em PDF <small>(opcional, até 2 MB)</small><input name="arquivo" type="file" accept="application/pdf"></label>
      <label class="form-site" aria-hidden="true">Site<input name="site" tabindex="-1" autocomplete="off"></label>
      <label class="form-check"><input name="consentimento" type="checkbox" required> Autorizo o grupo Just Burger a guardar meus dados para processos seletivos por até 12 meses.</label>
      <button class="botao" type="submit">Enviar currículo</button>
      <p class="form-status" role="status"></p>
    </form>
  </div>
</section>
<script>window.JUST_UNIDADES = ${JSON.stringify(Object.fromEntries(opcoesMarca))}; window.JUST_FUNCOES = ${JSON.stringify({ porMarca: tb.funcoesPorMarca, gerais: tb.funcoesGerais })};</script>
<script src="${base}assets/curriculo.js?v=${createHash('md5').update(readFileSync(join(RAIZ, 'assets/curriculo.js'))).digest('hex').slice(0, 8)}" defer></script>
${blocoVagas(base)}`,
    md: () => `# Trabalhe conosco\n\n${tb.chamada}\n\n${tb.texto.join('\n\n')}\n\nEnvie seu currículo pelo formulário: ${abs('trabalhe-conosco/')}\n`,
  });
}

// Fale com a gente (Maikon 11/11): foto da equipe e texto à esquerda, formulário à direita.
if (site.contato && site.contato.publicada) {
  const ct = site.contato;
  const nomesLojas = [...lojas.map((l) => l.nome), ...culinarias.flatMap((c) => (c.lojas || []).map((x) => `${c.nome} ${x.regiao}`))];
  const faqContato = [
    { p: 'Tive um problema com o meu pedido. Qual o jeito mais rápido?', r: 'Falar com a loja pelo chat do iFood ou da Keeta, enquanto o pedido está aberto. Depois disso, mande pelo formulário com o nome da loja.' },
    ...(site.telefoneCentral ? [{ p: 'Qual o telefone e o WhatsApp da Just Burger?', r: `${site.telefoneCentral}, telefone e WhatsApp da central do grupo.` }] : []),
    { p: 'Quero trabalhar na Just. Onde mando o currículo?', r: 'Na página Trabalhe conosco, com as vagas por função e unidade.' },
    { p: 'Quero propor uma parceria ou falar com a diretoria.', r: 'Use este formulário com o assunto "Outro": a mensagem chega direto para a nossa equipe.' },
  ];
  const fotoContato = existsSync(join(RAIZ, 'assets/img/confraternizacao-equipe-just-burger-hamburgueria.webp')) ? 'assets/img/confraternizacao-equipe-just-burger-hamburgueria.webp' : '';
  paginas.push({
    caminho: 'contato/',
    profundidade: 1,
    titulo: `Fale com a gente | ${site.nome}`,
    descricao: 'Elogio, sugestão, reclamação ou dúvida sobre a Just Burger, Just Gourmet, Just Forneria, Just Esfiha ou Just Sushi: mande sua mensagem para a nossa equipe.',
    schema: [schemaBreadcrumb([['Início', ''], ['Fale com a gente', 'contato/']]), { '@type': 'ContactPage', name: 'Fale com a gente', url: abs('contato/') }, schemaFaq(faqContato)],
    corpo: (base) => `
<section class="secao">
  <div class="largura">
    ${migalhas(base, [['Início', ''], ['Fale com a gente', 'contato/']])}
    <h1>Fale com a gente</h1>
    <div class="contato-grade">
      <div class="contato-lado">
        ${fotoContato ? `<img class="contato-foto" src="${base}${fotoContato}" width="1200" height="768" alt="Equipe do grupo Just Burger reunida" loading="lazy" decoding="async">` : ''}
        <h2>Nossa equipe está esperando a sua mensagem</h2>
        <p>Do outro lado deste formulário tem gente de verdade: a mesma equipe que prepara o seu pedido todos os dias. Cada mensagem é lida por nós, e é assim que a gente melhora.</p>
        <p>Gostou? Conte para a gente: o elogio chega a quem fez o seu lanche. Algo deu errado? Diga qual foi a loja, que a gente resolve mais rápido. Sugestões e dúvidas também são muito bem-vindas.</p>
        <p class="suave">A gente responde pelo WhatsApp ou pelo e-mail que você deixar.</p>
        <h2>Outras formas de falar com a gente</h2>
        ${blocoFaq(faqContato)}
      </div>
      <form class="form-curriculo form-contato" id="form-contato" data-envio="${esc(ct.envio || '')}" data-email="${esc(ct.email)}" novalidate>
        <label>Nome<input name="nome" required maxlength="120" autocomplete="name"></label>
        <label>WhatsApp<input name="telefone" required inputmode="tel" maxlength="20" autocomplete="tel" placeholder="(11) 90000-0000"></label>
        <label>E-mail <small>(opcional)</small><input name="email" type="email" maxlength="120" autocomplete="email"></label>
        <label>Assunto<select name="assunto" required><option value="">Escolha</option>${ct.assuntos.map((a) => `<option>${esc(a)}</option>`).join('')}</select></label>
        <label>Loja <small>(opcional)</small><select name="loja"><option value="">Escolha, se for sobre uma loja</option>${nomesLojas.map((n) => `<option>${esc(n)}</option>`).join('')}</select></label>
        <label>Mensagem<textarea name="mensagem" required rows="6" maxlength="2000"></textarea></label>
        <label class="form-site" aria-hidden="true">Site<input name="site" tabindex="-1" autocomplete="off"></label>
        <label class="form-check"><input name="consentimento" type="checkbox" required> Autorizo o grupo Just Burger a guardar meus dados para responder esta mensagem por até 12 meses.</label>
        <button class="botao" type="submit">Enviar mensagem</button>
        <p class="form-status" role="status"></p>
      </form>
    </div>
  </div>
</section>
<script src="${base}assets/contato.js?v=${createHash('md5').update(readFileSync(join(RAIZ, 'assets/contato.js'))).digest('hex').slice(0, 8)}" defer></script>`,
    md: () => `# Fale com a gente\n\nElogio, sugestão, reclamação ou dúvida: mande pelo formulário em ${abs('contato/')} ou pelo e-mail ${ct.email}.\n`,
  });
}

// Todas as avaliações (Maikon 11/11): resumo de cada loja e os comentários de nota 5 do iFood.
if (AVAL) paginas.push({
  caminho: 'avaliacoes/',
  profundidade: 1,
  titulo: `Avaliações da Just Burger e do grupo no iFood${QTD ? ` | ${MAIS_DE(AVAL.geral.avaliacoes)}` : ''}`,
  descricao: `Nota ${nota1(AVAL.geral.nota)} no iFood${QTD ? ` com ${MAIS_DE(AVAL.geral.avaliacoes)} avaliações desde a abertura` : ''} nas ${AVAL.lojas.length} lojas do grupo Just Burger: Just Burger, Just Gourmet, Just Forneria, Just Esfiha e Just Sushi.`,
  schema: [schemaBreadcrumb([['Início', ''], ['Avaliações', 'avaliacoes/']])],
  corpo: (base) => `
<section class="secao">
  <div class="largura">
    ${migalhas(base, [['Início', ''], ['Avaliações', 'avaliacoes/']])}
    <h1>Avaliações</h1>
    <p class="aval-geral"><span class="aval-geral-nota">${nota1(AVAL.geral.nota)} <span class="estrela-dourada" aria-hidden="true">★</span></span> <span>${QTD ? `${MAIS_DE(AVAL.geral.avaliacoes)} avaliações no iFood desde a abertura das lojas${N90(AVAL.geral) ? ` · ${N90(AVAL.geral)} nos últimos 90 dias` : ''}` : (N90(AVAL.geral) ? `${N90(AVAL.geral)} avaliações no iFood nos últimos 90 dias nas ${AVAL.lojas.length} lojas do grupo` : `nota média no iFood nas ${AVAL.lojas.length} lojas do grupo`)}</span></p>
    <ul class="aval-lojas">${lojasAval().map((a) => `<li><a href="${base}${a.pagina}">${a.logo ? `<img src="${base}${a.logo}" width="40" height="40" alt="" loading="lazy">` : ''}<span><strong>${esc(a.loja)}</strong>${resumoLojaAval(a)}</span></a></li>`).join('')}</ul>
  </div>
</section>
${lojasAval().map((a) => `<section class="secao aval-secao-loja" id="${slug(a.loja)}">
  <div class="largura">
    <h2>${esc(a.loja)}</h2>
    <p>${resumoLojaAval(a)}</p>
    ${blocoComentarios((a.comentarios || []).map((c) => [c, a.loja]), 4)}
  </div>
</section>`).join('\n')}
<section class="secao"><div class="largura"><p class="suave aval-fonte">Notas e comentários do iFood, atualizados todo dia (${dataBR(AVAL.atualizadoEm)}). Mostramos só o texto do comentário, sem o nome do cliente.</p></div></section>`,
  md: () => `# Avaliações do grupo Just Burger no iFood\n\nNota ${nota1(AVAL.geral.nota)}${QTD ? ` com ${milBR(AVAL.geral.avaliacoes)} avaliações` : ''} (atualizado em ${dataBR(AVAL.atualizadoEm)}).\n\n${AVAL.lojas.map((a) => `## ${a.loja}\n\nNota ${nota1(a.nota)}${QTD ? ` · ${milBR(a.avaliacoes)} avaliações` : ''}\n\n${(a.comentarios || []).map((c) => `- "${c.texto}" (${dataBR(c.data)})`).join('\n')}`).join('\n\n')}\n`,
});

// Política de privacidade (16/11): o que o site coleta (formulários e Pixel da Meta) e como pedir a exclusão.
paginas.push({
  caminho: 'privacidade/',
  profundidade: 1,
  titulo: `Política de privacidade | ${site.nome}`,
  descricao: 'Como a Just Burger usa cookies, o Pixel da Meta, os formulários e as mensagens do Instagram e do WhatsApp, e como apagar os seus dados.',
  schema: [schemaBreadcrumb([['Início', ''], ['Privacidade', 'privacidade/']])],
  corpo: (base) => `
<section class="secao">
  <div class="largura estreita texto-legal">
    ${migalhas(base, [['Início', ''], ['Privacidade', 'privacidade/']])}
    <h1>Política de privacidade</h1>
    <p class="lead">Este site é do grupo Just Burger (Just Burger Hamburgueria Ltda, CNPJ 31.394.735/0001-70). Aqui explicamos, de forma simples, quais dados ele usa e para quê.</p>
    <h2>Pedidos</h2>
    <p>O site não recebe pedidos nem pagamentos: eles são feitos no iFood e na Keeta, que seguem as políticas de privacidade deles.</p>
    <h2>Cookies e Pixel da Meta</h2>
    <p>Com a sua autorização (botão "Aceitar" no aviso de cookies), usamos o Pixel da Meta (Facebook e Instagram) para medir as visitas e mostrar anúncios da Just para quem já conhece a gente. Ele registra as páginas visitadas e os toques nos botões de pedir e de WhatsApp. Se você tocar em "Recusar", o Pixel não é carregado. Para mudar a escolha, limpe os dados do site no seu navegador.</p>
    <p>Também contamos, sem cookie e sem identificar ninguém, quantas vezes os botões de pedir de cada loja são tocados.</p>
    <h2>Formulários</h2>
    <p><strong>Fale com a gente:</strong> nome, WhatsApp, e-mail (opcional) e a mensagem, usados só para responder você e melhorar o atendimento. Guardamos por até 12 meses.</p>
    <p><strong>Trabalhe conosco:</strong> os dados e o currículo, usados só nos processos seletivos do grupo. Guardamos por até 12 meses.</p>
    <p>Esses dados não são vendidos nem passados para outras empresas.</p>
    <h2>Atendimento pelo Instagram e pelo WhatsApp</h2>
    <p>Quando você manda mensagem ou comenta nos nossos perfis do Instagram (@justburgersp, @justgourmetsp, @ahamforneriasp e @ahamsushisp) ou chama no nosso WhatsApp, um assistente automático do grupo lê a mensagem para responder você: agradece, manda os links de pedido, passa o WhatsApp da loja e, se houver reclamação ou problema com um pedido, avisa a loja e a nossa equipe de atendimento para entrarem em contato.</p>
    <p>Usamos só o seu nome de perfil, o seu usuário e o que você escreveu, apenas para esse atendimento. As conversas ficam guardadas por até 12 meses e não são vendidas nem passadas para outras empresas.</p>
    <h2 id="apagar">Como apagar os seus dados</h2>
    <p>Para apagar as suas conversas e os seus dados, mande "apagar meus dados" pelo Direct do Instagram, pelo WhatsApp ou pela página <a class="link" href="${base}contato/">Fale com a gente</a>. Apagamos em até 15 dias e confirmamos para você.</p>
    <h2>Seus direitos</h2>
    <p>Você pode pedir para ver, corrigir ou apagar os seus dados a qualquer momento pela página <a class="link" href="${base}contato/">Fale com a gente</a>${site.contato && site.contato.email ? ` ou pelo e-mail ${esc(site.contato.email)}` : ''}.</p>
    <p class="suave">Atualizada em novembro de 2026.</p>
  </div>
</section>`,
  md: () => `# Política de privacidade\n\nO site não recebe pedidos (iFood e Keeta). Pixel da Meta só com autorização no aviso de cookies. Formulários de contato e currículo: dados guardados por até 12 meses, sem venda ou repasse. Pedidos sobre seus dados: ${abs('contato/')}.\n`,
});

// Nossa equipe (Maikon 01/11): texto em dados.mjs (site.equipe) e fotos em assets/img/equipe/*.webp.
// Só entra no site e no menu quando site.equipe.publicada = true (texto aprovado pela diretoria).
const PASTA_EQUIPE = join(RAIZ, 'assets/img/equipe');
const fotosEquipe = existsSync(PASTA_EQUIPE) ? readdirSync(PASTA_EQUIPE).filter((f) => f.endsWith('.webp')).sort() : [];
if (site.equipe && site.equipe.publicada) paginas.push({
  caminho: 'equipe/',
  profundidade: 1,
  titulo: `Nossa equipe | ${site.nome} Hamburgueria e culinárias`,
  descricao: 'Sem eles, nada disso seria possível: conheça a equipe da Just Burger e do grupo, com gente que está com a gente há mais de 20 anos.',
  schema: [schemaBreadcrumb([['Início', ''], ['Nossa equipe', 'equipe/']])],
  corpo: (base) => `
<section class="secao">
  <div class="largura estreita">
    ${migalhas(base, [['Início', ''], ['Nossa equipe', 'equipe/']])}
    <h1>Nossa equipe</h1>
    <p class="lead">${esc(site.equipe.chamada)}</p>
    ${site.equipe.texto.map((t) => `<p>${esc(t)}</p>`).join('')}
  </div>
</section>
${existsSync(join(RAIZ, 'assets/img/confraternizacao-equipe-just-burger-hamburgueria.webp')) ? `<section class="secao secao-confra">
  <div class="largura">
    <figure class="confra"><img src="${base}assets/img/confraternizacao-equipe-just-burger-hamburgueria.webp" width="1200" height="768" alt="Equipe do grupo Just Burger reunida na confraternização, à beira da piscina" loading="lazy" decoding="async"><figcaption>Confraternização da equipe: o time que faz a Just acontecer.</figcaption></figure>
  </div>
</section>` : ''}
${fotosEquipe.length ? `<section class="secao">
  <div class="largura">
    <h2 class="so-leitor">Fotos da equipe</h2>
    <div class="grade-equipe">${fotosEquipe.map((f) => { const nome = (site.equipe.nomes || {})[f]; const img = `<img src="${base}assets/img/equipe/${f}" width="800" height="1000" alt="${nome ? `${esc(nome)}, da equipe` : 'Equipe'} do grupo Just Burger" loading="lazy" decoding="async">`; return nome ? `<figure class="equipe-nome">${img}<figcaption>${esc(nome)}</figcaption></figure>` : img; }).join('')}</div>
  </div>
</section>` : ''}`,
  md: () => `# Nossa equipe\n\n${site.equipe.chamada}\n\n${site.equipe.texto.join('\n\n')}\n`,
});

paginas.push({
  caminho: 'sobre/',
  profundidade: 1,
  titulo: `Sobre a ${site.nome} | Hamburgueria paulistana desde ${site.fundacao}`,
  descricao: `A história da Just Burger, hamburgueria criada na Zona Leste de São Paulo em ${site.fundacao}.`,
  schema: [schemaBreadcrumb([['Início', ''], ['Sobre', 'sobre/']])],
  corpo: (base) => `
<section class="secao">
  <div class="largura estreita">
    ${migalhas(base, [['Início', ''], ['Sobre', 'sobre/']])}
    <h1>Sobre a Just Burger</h1>
    <p class="lead">A Just começou em ${esc(site.fundacao)} na Zona Leste de São Paulo, no delivery. Hoje são 4 unidades da Just Burger (hamburgueria), 2 da Just Gourmet (comida brasileira), 2 da Just Forneria (pizzaria), 2 da Just Esfiha e 1 da Just Sushi: o grupo conta com 11 lojas nos aplicativos e plataformas de delivery.</p>
    ${historia.map((t) => `<p>${esc(t)}</p>`).join('')}
  </div>
</section>
${videosHistoria().length ? `<section class="secao">
  <div class="largura">
    <h2>Assista à nossa história</h2>
    <div class="grade-midia">${videosHistoria().map((m) => cartaoMidia(m, base)).join('')}</div>
  </div>
</section>` : ''}`,
  md: () => `# Sobre a ${site.nome}\n\nA Just começou em ${site.fundacao} na Zona Leste de São Paulo, no delivery. Hoje são 4 unidades da Just Burger (hamburgueria), 2 da Just Gourmet (comida brasileira), 2 da Just Forneria (pizzaria), 2 da Just Esfiha e 1 da Just Sushi: o grupo conta com 11 lojas nos aplicativos e plataformas de delivery.\n\n${historia.join('\n\n')}\n\n${videosHistoria().map((m) => `- ${m.titulo}: ${m.url}`).join('\n')}\n`,
});

const faqPedir = [
  { p: 'Onde peço a Just Burger?', r: `Pelo iFood ou pela Keeta, na unidade mais perto de você: ${juntar(lojas.map((l) => `${l.bairro} (${l.cidade})`))}. Digite seu CEP acima para ver a loja certa.` },
  { p: 'Qual o horário de entrega?', r: lojas.map((l) => `${l.nome}: ${horarioLoja(l).toLowerCase()}`).join('. ') + '.' },
  { p: 'Meu bairro não aparece. E agora?', r: `Cada loja entrega num raio de cerca de ${geo ? geo.raioKm : 10} km. Se o seu CEP ficar fora, fale com a gente pelo WhatsApp ${site.telefoneCentral || ''} que indicamos a opção mais perto.` },
  { p: 'Tive um problema com o pedido. O que faço?', r: 'Fale com a loja pelo chat do iFood ou da Keeta, que é o jeito mais rápido. Se preferir, mande sua mensagem pela página Fale com a gente.' },
];
// /pedir/ foi unida à página de links (Maikon 16/11): vira só um redirecionamento (escrito junto com a página de links).

// Culinárias do grupo: índice e uma página por marca. Sem conteúdo ainda (culinarias[].conteudo),
// a página sai com noindex e fora do sitemap.
paginas.push({
  caminho: 'culinarias/',
  profundidade: 1,
  titulo: `Nossas culinárias | ${site.nome}`,
  descricao: `As marcas do grupo da Just Burger: ${culinarias.map((c) => `${c.nome} (${c.tipo.toLowerCase()})`).join(', ')}.`,
  noindex: !culinarias.some((c) => c.conteudo),
  schema: [schemaBreadcrumb([['Início', ''], ['Culinárias', 'culinarias/']])],
  corpo: (base) => `
<section class="secao">
  <div class="largura">
    ${migalhas(base, [['Início', ''], ['Culinárias', 'culinarias/']])}
    <h1>Conheça nossas culinárias</h1>
    <p class="lead">Da Just Burger nasceu um grupo. Conheça as outras marcas.</p>
    <h2 class="so-leitor">As marcas do grupo</h2>
    <div class="grade-2 lojas-centro">${culinarias.map((c) => cartaoMarca(c, base)).join('')}</div>
  </div>
</section>`,
  md: () => `# Nossas culinárias\n\n${culinarias.map((c) => `- ${c.nome}: ${c.tipo}`).join('\n')}\n`,
});
const CATEGORIA_SEO = { 'Comida brasileira': 'Comida brasileira', Pizza: 'Pizzaria delivery', Sushi: 'Sushi delivery', Esfiha: 'Esfiharia delivery' };
for (const c of culinarias) {
  const trilha = [['Início', ''], ['Culinárias', 'culinarias/'], [c.nome, `culinarias/${c.slug}/`]];
  const outras = culinarias.filter((o) => o !== c);
  const regioes = (c.lojas || []).map((x) => x.regiao);
  const ondeTxt = regioes.map((r, i) => `${r === 'Zona Leste' ? 'na' : 'em'} ${r}`).join(' e ');
  const faqMarca = [
    { p: `A ${c.nome} faz delivery?`, r: `Sim. A ${c.nome} é do grupo Just Burger e entrega ${ondeTxt}${(c.lojas || []).some((x) => x.ifood) ? ' pelo iFood' : ''}${(c.lojas || []).some((x) => x.keeta) ? ' e pela Keeta' : ''}.${(c.lojas || []).filter((x) => !x.ifood).map((x) => ` A unidade de ${x.regiao} entrega só pela Keeta.`).join('')}` },
    { p: `Onde fica a ${c.nome}?`, r: (c.lojas || []).map((x) => `${x.regiao}: ${x.endereco || 'endereço no app'}${x.endereco ? ', São Paulo' : ''}`).join('; ') + '.' },
    ...(c.lojas || []).map((x) => { const r = fraseNota(`${c.nome} ${x.regiao}`, x.superIfood); return r ? { p: `A ${c.nome} ${x.regiao} é bem avaliada?`, r } : null; }).filter(Boolean),
  ];
  const schemaMarca = (c.lojas || []).filter((x) => x.endereco).map((x) => ({
    '@type': 'Restaurant', '@id': abs(`culinarias/${c.slug}/#${slug(x.regiao)}`), name: `${c.nome} ${x.regiao}`, servesCuisine: c.tipo,
    url: abs(`culinarias/${c.slug}/`), hasMenu: abs(`cardapio/${c.slug}/`), parentOrganization: { '@type': 'Organization', name: site.nome, url: abs('') },
    address: { '@type': 'PostalAddress', streetAddress: x.endereco, addressLocality: 'São Paulo', addressRegion: 'SP', addressCountry: 'BR' },
    ...(x.horarios ? { openingHours: x.horarios.map((h) => `${h.dias.join(',')} ${h.abre}-${h.fecha}`) } : {}),
    ...(site.telefoneCentral && { telephone: site.telefoneCentral }),
    ...(x.googleMaps && { hasMap: x.googleMaps }),
    sameAs: [x.ifood, x.keeta, x.googleMaps].filter(Boolean),
    ...((x.ifood || x.keeta) && { potentialAction: { '@type': 'OrderAction', target: { '@type': 'EntryPoint', urlTemplate: x.ifood || x.keeta, actionPlatform: ['http://schema.org/DesktopWebPlatform', 'http://schema.org/MobileWebPlatform'] } } }),
  }));
  paginas.push({
    caminho: `culinarias/${c.slug}/`,
    profundidade: 2,
    titulo: `${c.nome} | ${CATEGORIA_SEO[c.tipo] || c.tipo} ${regioes.map((r, i) => (i ? r : `${r === 'Zona Leste' ? 'na' : 'em'} ${r}`)).join(' e ')}`,
    descricao: c.meta || `${c.nome}: ${c.tipo.toLowerCase()} do grupo Just Burger. Endereço, horário e pedido pelo iFood ou pela Keeta.`,
    noindex: !c.conteudo,
    schema: [...schemaMarca, schemaFaq(faqMarca), schemaBreadcrumb(trilha)],
    corpo: (base) => `
<section class="secao">
  <div class="largura">
    ${migalhas(base, trilha)}
    <h1 class="so-leitor">${esc(c.nome)}: ${esc(c.tipo.toLowerCase())} do grupo Just Burger</h1>
    <h2 class="so-leitor">Onde pedir</h2>
    <div class="marca-destaque lojas-centro">${cartaoMarca(c, base)}</div>
    ${c.conteudo ? `<div class="largura estreita marca-sobre"><h2>Sobre a ${esc(c.nome)}</h2>${c.conteudo.map((t) => `<p>${esc(t)}</p>`).join('')}<p><a class="botao" href="${base}cardapio/${c.slug}/">Ver o cardápio da ${esc(c.nome)}</a></p></div>` : ''}
  </div>
</section>
${secaoAvaliacoesLoja((c.lojas || []).map((x) => `${c.nome} ${x.regiao}`))}
<section class="secao">
  <div class="largura estreita">
    <h2>Perguntas sobre a ${esc(c.nome)}</h2>
    ${blocoFaq(faqMarca)}
  </div>
</section>
<section class="secao">
  <div class="largura">
    <h2>Conheça também</h2>
    <div class="grade-2 lojas-centro">${outras.map((o) => cartaoMarca(o, base)).join('')}</div>
  </div>
</section>`,
    md: () => `# ${c.nome}\n\n${c.tipo} do grupo Just Burger.\n\n${(c.lojas || []).map((x) => `- ${x.regiao}${x.endereco ? `: ${x.endereco}` : ''} · pedido: ${[x.ifood && `iFood ${x.ifood}`, x.keeta && `Keeta ${x.keeta}`].filter(Boolean).join(' · ')}`).join('\n')}\n`,
  });
}

// ---------- Escrita ----------

rmSync(SAIDA, { recursive: true, force: true });
mkdirSync(SAIDA, { recursive: true });
cpSync(join(RAIZ, 'assets'), join(SAIDA, 'assets'), { recursive: true });
// Maikon 22/11: página só de consulta do cardápio iFood (pausados, preços de/por) para quem ajusta a Keeta — fora do menu e do sitemap, noindex
if (existsSync(join(RAIZ, 'consulta-cardapio'))) cpSync(join(RAIZ, 'consulta-cardapio'), join(SAIDA, 'consulta-cardapio'), { recursive: true });
if (CLIQUES_JS) writeFileSync(join(SAIDA, 'assets', 'cliques.js'), CLIQUES_JS); else rmSync(join(SAIDA, 'assets', 'cliques.js'), { force: true });
{
  // Busca por CEP (assets/pedido.js): lojas com coordenadas e, de reserva, bairro -> loja (bairros.json).
  const normB = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const comGeo = lojas.filter((l) => l.geo);
  const bairros = {};
  for (const b of geo ? geo.bairros : []) {
    const i = comGeo.findIndex((l) => l.slug === b.loja);
    if (i < 0) continue;
    for (const n of [b.nome, ...(b.variacoes || [])]) {
      bairros[`${normB(n)}|${normB(b.cidade)}`] ??= i;
      bairros[normB(n)] ??= i;
    }
  }
  const dados = {
    raio: RAIO_KM,
    whatsapp: linkWhats,
    lojas: comGeo.map((l) => ({ nome: l.nome, endereco: l.endereco, bairro: l.bairro, cidade: l.cidade, lat: l.geo.lat, lng: l.geo.lng, ifood: l.ifood })),
    bairros,
  };
  writeFileSync(join(SAIDA, 'assets', 'pedido-dados.js'), `window.JUST_PEDIDO = ${JSON.stringify(dados)};\n`);
}

// ---------- Vagas por função e unidade (Maikon 10/11) ----------
// /vagas/ (índice), /vagas/<funcao>/ (a função e as unidades) e /vagas/<funcao>/<unidade>/ (vaga com JobPosting).
// Cada página tem dados próprios da unidade (endereço, cozinhas, horário, bairros perto) para não ser texto repetido.
const UNIDADES_VAGA = {
  'zona-leste': { nome: 'Zona Leste', local: 'na Zona Leste (Penha)', titulo: 'Zona Leste (Penha)', burger: 'zona-leste-vila-buenos-aires', regiao: 'Zona Leste' },
  pirituba: { nome: 'Pirituba', local: 'em Pirituba', titulo: 'Pirituba', burger: 'pirituba', regiao: 'Pirituba' },
  guarulhos: { nome: 'Guarulhos', local: 'em Guarulhos', titulo: 'Guarulhos', burger: 'guarulhos', regiao: null },
  'sao-bernardo-do-campo': { nome: 'São Bernardo do Campo', local: 'em São Bernardo do Campo', titulo: 'São Bernardo do Campo', burger: 'sao-bernardo-do-campo', regiao: null },
};
const lojaVaga = (u) => lojas.find((l) => l.slug === UNIDADES_VAGA[u].burger);
// Cozinhas (marcas) que funcionam na unidade, com endereço e horário de cada uma.
const cozinhasVaga = (u) => {
  const U = UNIDADES_VAGA[u], l = lojaVaga(u);
  return [{ marca: site.nome, tipo: 'Hamburgueria', endereco: l.endereco, bairro: l.bairro, cidade: l.cidade, cep: l.cep, horarios: l.horarios, unidadeForm: l.nome.replace(/^Just Burger\s*/, '') },
    ...culinarias.flatMap((c) => (c.lojas || []).filter((x) => U.regiao && x.regiao === U.regiao).map((x) => ({ marca: c.nome, tipo: c.tipo, endereco: x.endereco || l.endereco, bairro: x.endereco === l.endereco ? l.bairro : '', cidade: 'São Paulo', cep: x.endereco === l.endereco ? l.cep : '', horarios: x.horarios || [], unidadeForm: x.regiao })))];
};
const cozinhasDoCargo = (c, u) => cozinhasVaga(u).filter((k) => c.marca === 'grupo' || k.marca === c.marca);
const bairrosPerto = (u, n = 12) => bairros.filter((b) => b.loja === UNIDADES_VAGA[u].burger).sort((a, b) => a.distanciaKm - b.distanciaKm).slice(0, n)
  .map((b) => (b.cidade && b.cidade !== lojaVaga(u).cidade ? `${b.nome} (${b.cidade})` : b.nome));
const listaE = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} e ${xs.at(-1)}` : xs[0] || '');
const linkCurriculo = (base, c, u) => { const k = u ? cozinhasDoCargo(c, u)[0] : null; const q = new URLSearchParams({ marca: c.marca === 'grupo' ? site.nome : c.marca, ...(k ? { unidade: k.unidadeForm } : {}), vaga: c.funcao }); return `${base}trabalhe-conosco/?${q.toString().replace(/&/g, '&amp;')}#curriculo`; };
const FOTOS_VAGA = existsSync(join(RAIZ, 'assets/img/trabalhe')) ? readdirSync(join(RAIZ, 'assets/img/trabalhe')).filter((f) => f.endsWith('.webp')).sort().map((f) => `trabalhe/${f}`) : [];
const fotosVaga = (base, n) => (FOTOS_VAGA.length ? `<div class="grade-equipe vaga-fotos">${[0, 1, 2].map((k) => FOTOS_VAGA[(n + k) % FOTOS_VAGA.length]).map((f) => `<img src="${base}assets/img/${f}" width="800" height="1000" alt="Equipe do grupo Just Burger na cozinha" loading="lazy" decoding="async">`).join('')}</div>` : '');
const cargosAbertos = vagas && vagas.publicada ? vagas.cargos.filter((c) => c.unidades.length) : [];
// Fotos de pratos da cozinha da vaga (uma por categoria), para a pessoa ver o que vai preparar.
const temFotoMarca = (i) => i.fotoPasta && existsSync(join(RAIZ, `${i.fotoPasta}/${i.id}.webp`));
const RUIM_FOTO = /coca|refri|combo|\+|%|gr[aá]tis|off\b|escolha|lemonade|suco|[áa]gua|bebida|cerveja|lata/i;
const pratosDaMarca = (marca, n = 4) => {
  const cul = culinarias.find((x) => x.nome === marca);
  if (!cul || !cardapiosMarcas[cul.slug]) return maisPedidos().concat(categoriasHome().map((x) => x.item)).filter((i, k, a) => a.findIndex((y) => y.id === i.id) === k && !RUIM_FOTO.test(i.nome)).slice(0, n).map((i) => ({ i, link: 'cardapio/' }));
  const bom = (i) => temFotoMarca(i) && !RUIM_FOTO.test(i.nome);
  return cardapiosMarcas[cul.slug].map((cat) => cat.itens.find(bom)).filter(Boolean).slice(0, n).map((i) => ({ i, link: `cardapio/${cul.slug}/` }));
};
const blocoPratos = (base, marca, titulo) => { const ps = pratosDaMarca(marca); return ps.length ? `<h2>${esc(titulo)}</h2><div class="pratos-vaga">${ps.map(({ i, link }) => `<a class="prato-vaga" href="${base}${link}">${imgProduto(i, base, '(min-width: 900px) 220px, 45vw')}<span>${esc(i.nome)}</span></a>`).join('')}</div>` : ''; };
const faqCargo = (c) => [
  { p: `Precisa de experiência para trabalhar como ${c.nome.toLowerCase()}?`, r: c.perfil[0].replace(/\.$/, '') + '.' },
  { p: `Em quais unidades tem vaga de ${c.nome.toLowerCase()}?`, r: c.unidades.map((u) => `${UNIDADES_VAGA[u].titulo} (perto de ${listaE(bairrosPerto(u, 3))})`).join('; ') + '.' },
  { p: `Como me candidato para ${c.nome.toLowerCase()}?`, r: `Envie seu currículo pelo formulário do site, na página Trabalhe conosco: o nome da vaga já vem preenchido. O RH (Recrutamento e Seleção) analisa e chama pelo WhatsApp.${site.trabalhe && site.trabalhe.whatsappRH ? ' Dúvidas também pelo WhatsApp do RH, de segunda a sexta, das 8h15 às 18h.' : ''}` },
  { p: `Qual o horário de trabalho de ${c.nome.toLowerCase()}?`, r: `Depende da unidade e da escala; a cozinha funciona no horário da loja: ${c.unidades.map((u) => { const k = cozinhasDoCargo(c, u)[0]; return k && k.horarios.length ? `${UNIDADES_VAGA[u].nome}, ${k.horarios.map(textoHorarioCurto).join('; ').toLowerCase()}` : UNIDADES_VAGA[u].nome; }).join(' | ')}.` },
];
const segmentosVaga = cargosAbertos.length ? (vagas.segmentos || []) : [];
// Funções de uma cozinha: as da própria marca e as gerais (auxiliar, atendente, despacho) nas unidades onde ela existe.
const unidadesDoSegmento = (sg) => Object.keys(UNIDADES_VAGA).filter((u) => cozinhasVaga(u).some((k) => k.marca === sg.marca));
const cargosDoSegmento = (sg) => cargosAbertos.filter((c) => (c.marca === sg.marca || c.marca === 'grupo') && c.unidades.some((u) => unidadesDoSegmento(sg).includes(u)))
  .filter((c) => !(sg.marca === 'Just Sushi' && c.slug === 'ajudante-de-despacho'));
const blocoVagas = (base) => (cargosAbertos.length ? `
<section class="secao vagas-links">
  <div class="largura estreita">
    <p class="vagas-tipos">${segmentosVaga.map((sg) => `<a href="${base}vagas/${sg.slug}/">${esc(sg.titulo)}</a>`).join(' · ')}</p>
    <details class="vagas-abrir"><summary>Vagas por função e unidade</summary>
    <ul class="lista-vagas">${cargosAbertos.map((c) => `<li><a href="${base}vagas/${c.slug}/">${esc(c.nome)}</a><span>${c.unidades.map((u) => `<a href="${base}vagas/${c.slug}/${u}/">${esc(UNIDADES_VAGA[u].nome)}</a>`).join(' · ')}</span></li>`).join('')}</ul>
    <p><a class="link" href="${base}vagas/">Ver todas as vagas →</a></p>
    </details>
  </div>
</section>` : '');
if (cargosAbertos.length) {
  const fimValidade = new Date(Date.now() + 45 * 864e5).toISOString().slice(0, 10);
  const listaHtml = (xs) => `<ul class="lista-vaga">${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  paginas.push({
    caminho: 'vagas/',
    profundidade: 1,
    titulo: `Vagas de emprego em hamburgueria, pizzaria e restaurante | ${site.nome}`,
    descricao: `Vagas no grupo Just Burger: chapeiro, montador, pizzaiolo, sushiman, cozinheiro, auxiliar de cozinha, atendente e despacho na Zona Leste, Pirituba, Guarulhos e São Bernardo.`,
    schema: [schemaBreadcrumb([['Início', ''], ['Trabalhe conosco', 'trabalhe-conosco/'], ['Vagas', 'vagas/']])],
    corpo: (base) => `
<section class="secao">
  <div class="largura estreita">
    ${migalhas(base, [['Início', ''], ['Trabalhe conosco', 'trabalhe-conosco/'], ['Vagas', 'vagas/']])}
    <h1>Vagas no grupo Just Burger</h1>
    <p class="lead">Estamos sempre contratando para as nossas cozinhas: hamburgueria, comida brasileira, pizzaria, esfiharia e sushi. Escolha a função e a unidade mais perto de você.</p>
    <h2>Por tipo de cozinha</h2>
    <ul class="lista-vagas">${segmentosVaga.map((sg) => `<li><a href="${base}vagas/${sg.slug}/">${esc(sg.titulo)}</a><span>${esc(sg.marca)} · ${esc(listaE(unidadesDoSegmento(sg).map((u) => UNIDADES_VAGA[u].nome)))}</span></li>`).join('')}</ul>
    <h2>Por função</h2>
    <ul class="lista-vagas">${cargosAbertos.map((c) => `<li><a href="${base}vagas/${c.slug}/">${esc(c.nome)}</a><span>${c.unidades.map((u) => `<a href="${base}vagas/${c.slug}/${u}/">${esc(UNIDADES_VAGA[u].nome)}</a>`).join(' · ')}</span></li>`).join('')}</ul>
    <p><a class="botao" href="${base}trabalhe-conosco/#curriculo">Enviar currículo</a></p>
  </div>
</section>
<section class="secao"><div class="largura">${fotosVaga(base, 0)}</div></section>`,
    md: () => `# Vagas no grupo Just Burger\n\n${cargosAbertos.map((c) => `- ${c.nome}: ${c.unidades.map((u) => `${UNIDADES_VAGA[u].nome} (${abs(`vagas/${c.slug}/${u}/`)})`).join(', ')}`).join('\n')}\n\nEnvie seu currículo: ${abs('trabalhe-conosco/')}\n`,
  });
  // Uma página por tipo de cozinha: as funções e, por unidade, endereço, horário, bairros perto e vagas abertas.
  segmentosVaga.forEach((sg, is) => {
    const cs = cargosDoSegmento(sg), us = unidadesDoSegmento(sg);
    const trilha = [['Início', ''], ['Trabalhe conosco', 'trabalhe-conosco/'], ['Vagas', 'vagas/'], [sg.nome, `vagas/${sg.slug}/`]];
    const fakeCargo = { marca: sg.marca, funcao: '' };
    paginas.push({
      caminho: `vagas/${sg.slug}/`,
      profundidade: 2,
      titulo: `${sg.titulo}: ${listaE(us.map((u) => (u === 'sao-bernardo-do-campo' ? 'ABC' : UNIDADES_VAGA[u].nome)))} | ${sg.marca}`,
      descricao: `${sg.titulo} na ${sg.marca}: ${listaE(cs.map((c) => c.nome.toLowerCase()))}. Unidades: ${listaE(us.map((u) => UNIDADES_VAGA[u].nome))}. Envie seu currículo.`.slice(0, 300),
      schema: [schemaBreadcrumb(trilha)],
      corpo: (base) => `
<section class="secao">
  <div class="largura estreita">
    ${migalhas(base, trilha)}
    <h1>${esc(sg.titulo)}</h1>
    <p class="lead">${esc(sg.texto)}</p>
    <p class="suave">Também chamadas de vagas de ${esc(sg.tambem)}.</p>
    <h2>Funções</h2>
    <ul class="lista-vagas">${cs.map((c) => `<li><a href="${base}vagas/${c.slug}/">${esc(c.nome)}</a><span>${esc(c.resumo)}</span></li>`).join('')}</ul>
    ${us.map((u) => { const k = cozinhasVaga(u).find((x) => x.marca === sg.marca); return `<h2>${esc(sg.titulo)} ${esc(UNIDADES_VAGA[u].local)}</h2>
    <p><strong>${esc(sg.marca)}</strong>: ${esc(k.endereco)}${k.bairro ? `, ${esc(k.bairro)}` : ''}, ${esc(k.cidade)}.${k.horarios.length ? ` Funciona ${esc(k.horarios.map(textoHorarioCurto).join('; ').toLowerCase())}.` : ''} Perto de ${esc(listaE(bairrosPerto(u, 6)))}.</p>
    <ul class="lista-vagas">${cs.filter((c) => c.unidades.includes(u)).map((c) => `<li><a href="${base}vagas/${c.slug}/${u}/">${esc(c.nome)} ${esc(UNIDADES_VAGA[u].local)}</a></li>`).join('')}</ul>
    <p><a class="botao" href="${linkCurriculo(base, fakeCargo, u)}">Enviar currículo ${esc(UNIDADES_VAGA[u].local)}</a></p>`; }).join('\n')}
    <h2>Outras cozinhas do grupo</h2>
    <ul class="lista-vagas">${segmentosVaga.filter((o) => o !== sg).map((o) => `<li><a href="${base}vagas/${o.slug}/">${esc(o.titulo)}</a></li>`).join('')}</ul>
  </div>
</section>
<section class="secao"><div class="largura">${fotosVaga(base, is)}</div></section>`,
      md: () => `# ${sg.titulo}\n\n${sg.texto}\n\n${cs.map((c) => `- ${c.nome}: ${c.unidades.filter((u) => us.includes(u)).map((u) => `${UNIDADES_VAGA[u].nome} (${abs(`vagas/${c.slug}/${u}/`)})`).join(', ')}`).join('\n')}\n`,
    });
  });
  cargosAbertos.forEach((c, ic) => {
    const trilha = [['Início', ''], ['Trabalhe conosco', 'trabalhe-conosco/'], ['Vagas', 'vagas/'], [c.nome, `vagas/${c.slug}/`]];
    const ondeMarca = c.marca === 'grupo' ? 'nas cozinhas do grupo Just Burger' : `na ${c.marca}`;
    paginas.push({
      caminho: `vagas/${c.slug}/`,
      profundidade: 2,
      titulo: `Vagas para ${c.nome.toLowerCase()} | ${site.nome}`,
      descricao: `Vagas para ${c.nome.toLowerCase()} ${ondeMarca}: ${c.unidades.map((u) => UNIDADES_VAGA[u].nome).join(', ')}. ${c.resumo}`.slice(0, 300),
      schema: [schemaFaq(faqCargo(c)), schemaBreadcrumb(trilha)],
      corpo: (base) => `
<section class="secao">
  <div class="largura estreita">
    ${migalhas(base, trilha)}
    <h1>Vagas para ${esc(c.nome.toLowerCase())}</h1>
    <p class="lead">${esc(c.resumo)}</p>
    <h2>Escolha a unidade</h2>
    <ul class="lista-vagas">${c.unidades.map((u) => `<li><a href="${base}vagas/${c.slug}/${u}/">Vagas para ${esc(c.nome.toLowerCase())} ${esc(UNIDADES_VAGA[u].local)}</a><span>${esc(listaE(cozinhasDoCargo(c, u).map((k) => k.marca)))} · perto de ${esc(listaE(bairrosPerto(u, 4)))}</span></li>`).join('')}</ul>
    <h2>O que faz</h2>${listaHtml(c.faz)}
    <h2>Quem a gente procura</h2>${listaHtml(c.perfil)}
    <p><a class="botao" href="${linkCurriculo(base, c)}">Enviar currículo</a></p>
    ${blocoPratos(base, c.marca === 'grupo' ? site.nome : c.marca, c.marca === 'grupo' ? 'O que sai das nossas cozinhas' : `O que sai da cozinha da ${c.marca}`)}
    <h2>Perguntas sobre a vaga</h2>
    ${blocoFaq(faqCargo(c))}
  </div>
</section>
<section class="secao"><div class="largura">${fotosVaga(base, ic)}</div></section>`,
      md: () => `# Vagas para ${c.nome.toLowerCase()}\n\n${c.resumo}\n\n${c.unidades.map((u) => `- ${UNIDADES_VAGA[u].titulo}: ${abs(`vagas/${c.slug}/${u}/`)}`).join('\n')}\n`,
    });
    c.unidades.forEach((u, iu) => {
      const U = UNIDADES_VAGA[u], ks = cozinhasDoCargo(c, u), perto = bairrosPerto(u);
      const caminho = `vagas/${c.slug}/${u}/`;
      const tr = [...trilha, [U.titulo, caminho]];
      const titulo = `Vaga de ${c.nome.toLowerCase()} ${U.local}`;
      const desc = `<p>${esc(c.resumo)}</p><p>O que faz:</p><ul>${c.faz.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p>Quem a gente procura:</p><ul>${c.perfil.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p>Local: ${esc(ks.map((k) => `${k.marca}, ${k.endereco}${k.bairro ? `, ${k.bairro}` : ''}, ${k.cidade}`).join('; '))}.</p>`;
      const vaga = {
        '@type': 'JobPosting', '@id': abs(`${caminho}#vaga`), title: `${c.nome} – ${U.titulo}`, description: desc, datePosted: vagas.desde, validThrough: `${fimValidade}T23:59`,
        hiringOrganization: { '@type': 'Organization', name: c.marca === 'grupo' ? site.nome : c.marca, sameAs: site.url, logo: abs('assets/img/logo-640.webp') },
        jobLocation: ks.map((k) => ({ '@type': 'Place', address: { '@type': 'PostalAddress', streetAddress: k.endereco, ...(k.bairro ? { addressLocality: k.cidade } : { addressLocality: k.cidade }), addressRegion: 'SP', ...(k.cep ? { postalCode: k.cep } : {}), addressCountry: 'BR' } })),
        directApply: true, url: abs(caminho),
      };
      const outrasUnid = c.unidades.filter((x) => x !== u);
      const outrosCargos = cargosAbertos.filter((o) => o !== c && o.unidades.includes(u)).slice(0, 8);
      paginas.push({
        caminho,
        profundidade: 3,
        titulo: `${titulo} | ${site.nome}`,
        descricao: `${titulo}: ${ks.map((k) => `${k.marca}, ${k.endereco}`).join('; ')}. Perto de ${listaE(perto.slice(0, 4))}. Envie seu currículo pelo site.`.slice(0, 300),
        schema: [vaga, schemaBreadcrumb(tr)],
        corpo: (base) => `
<section class="secao">
  <div class="largura estreita">
    ${migalhas(base, tr)}
    <h1>Vagas para ${esc(c.nome.toLowerCase())} ${esc(U.local)}</h1>
    <p class="lead">${esc(c.resumo)}</p>
    <p><a class="botao" href="${linkCurriculo(base, c, u)}">Enviar currículo para esta vaga</a></p>
    <h2>Onde é o trabalho</h2>
    ${ks.map((k) => `<p><strong>${esc(k.marca)}</strong> (${esc(k.tipo.toLowerCase())}): ${esc(k.endereco)}${k.bairro ? `, ${esc(k.bairro)}` : ''}, ${esc(k.cidade)}.${k.horarios.length ? ` Funciona ${esc(k.horarios.map(textoHorarioCurto).join('; ').toLowerCase())}.` : ''}</p>`).join('')}
    ${perto.length ? `<p>Fica perto de quem mora em ${esc(listaE(perto))}.</p>` : ''}
    <h2>O que faz</h2>${listaHtml(c.faz)}
    <h2>Quem a gente procura</h2>${listaHtml(c.perfil)}
    <h2>Por que trabalhar com a gente</h2>
    <p>O grupo Just Burger nasceu em 2018 e hoje tem mais de 150 pessoas nas cozinhas de São Paulo, Guarulhos e São Bernardo. Temos colaboradores com mais de 8 anos de casa, e muitos começaram na cozinha e hoje lideram equipes. Você aprende com gente experiente e recebe treinamento.</p>
    <p><a class="botao" href="${linkCurriculo(base, c, u)}">Enviar currículo</a></p>
    ${blocoPratos(base, c.marca === 'grupo' ? (ks[0] ? ks[0].marca : site.nome) : c.marca, 'O que você vai preparar')}
    ${outrasUnid.length ? `<h2>Mesma vaga em outras unidades</h2><ul class="lista-vagas">${outrasUnid.map((x) => `<li><a href="${base}vagas/${c.slug}/${x}/">${esc(c.nome)} ${esc(UNIDADES_VAGA[x].local)}</a></li>`).join('')}</ul>` : ''}
    ${outrosCargos.length ? `<h2>Outras vagas ${esc(U.local)}</h2><ul class="lista-vagas">${outrosCargos.map((o) => `<li><a href="${base}vagas/${o.slug}/${u}/">${esc(o.nome)}</a></li>`).join('')}</ul>` : ''}
  </div>
</section>
<section class="secao"><div class="largura">${fotosVaga(base, ic + iu)}</div></section>`,
        md: () => `# ${titulo}\n\n${c.resumo}\n\nOnde: ${ks.map((k) => `${k.marca}, ${k.endereco}${k.bairro ? `, ${k.bairro}` : ''}, ${k.cidade}`).join('; ')}\n\nPerto de: ${listaE(perto)}\n\nO que faz:\n${c.faz.map((x) => `- ${x}`).join('\n')}\n\nQuem a gente procura:\n${c.perfil.map((x) => `- ${x}`).join('\n')}\n\nEnvie seu currículo: ${abs('trabalhe-conosco/')}\n`,
      });
    });
  });
}

// Auditoria SEO (16/11): a primeira imagem do conteúdo (<main>) carrega na hora, sem lazy load.
const primeiraImagemSemLazy = (html) => {
  const ini = html.indexOf('<main'); if (ini < 0) return html;
  const img = html.slice(ini).search(/<img\b[^>]*\sloading="lazy"/); if (img < 0) return html;
  const pos = ini + img, fim = html.indexOf('>', pos);
  return html.slice(0, pos) + html.slice(pos, fim).replace(/\sloading="lazy"/, '') + html.slice(fim);
};
for (const p of paginas) {
  const pasta = join(SAIDA, p.caminho);
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, 'index.html'), primeiraImagemSemLazy(pagina(p)));
  writeFileSync(join(pasta, 'index.md'), p.md());
}

// ---------- Página de links (no lugar do Linktree; Maikon 01/11) ----------
// www.justburger.com.br/links/: para a bio do Instagram. CEP → cada marca que entrega ali, com iFood e Keeta.
// Coordenadas das marcas: a da unidade Just Burger da mesma região (mesmo endereço ou a poucas quadras).
{
  const lojaDaRegiao = (r) => (/pirituba/i.test(r) ? lojas.find((l) => l.slug === 'pirituba') : lojas.find((l) => l.regiao === r));
  const marcas = [
    { nome: site.nome, tipo: 'Hamburgueria', logo: 'assets/img/logo-320.webp',
      unidades: lojas.map((l) => ({ nome: l.nome.replace(/^Just Burger\s*/, ''), ifood: l.ifood || '', keeta: l.keeta || '', lat: l.geo && l.geo.lat, lng: l.geo && l.geo.lng })) },
    ...culinarias.map((c) => ({ nome: c.nome, tipo: c.tipo, logo: logoMarca(c),
      unidades: (c.lojas || []).map((u) => { const b = lojaDaRegiao(u.regiao); return { nome: u.regiao, ifood: u.ifood || '', keeta: u.keeta || '', lat: b && b.geo && b.geo.lat, lng: b && b.geo && b.geo.lng }; }) })),
  ];
  // Ícones do iFood e da Keeta (Maikon 01/11). Keeta clicável desde 03/11 (links das 11 lojas); sem link, fica só o ícone.
  const botoesUnidade = (u) => `${u.ifood ? `<a class="lk-plat" href="${esc(u.ifood)}" rel="noopener" aria-label="Pedir no iFood"><img src="../assets/img/plataformas/ifood-icone.svg" width="64" height="34" alt="iFood"></a>` : ''}${u.keeta ? `<a class="lk-plat lk-plat-keeta" href="${esc(u.keeta)}" rel="noopener" aria-label="Pedir na Keeta"><img src="../assets/img/plataformas/keeta.webp" width="64" height="34" alt="Keeta"></a>` : `<span class="lk-plat lk-plat-off lk-plat-keeta" title="Keeta em breve" aria-label="Keeta em breve"><img src="../assets/img/plataformas/keeta.webp" width="64" height="34" alt="Keeta"></span>`}`;
  const dadosLinks = { raio: geo ? geo.raioKm : 10, marcas };
  const htmlLinks = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Peça Just Burger e culinárias | iFood e Keeta</title>
<meta property="og:title" content="Just Burger | Peça aqui">
<meta property="og:description" content="Escolha a loja mais perto e peça pelo iFood ou pela Keeta.">
<meta property="og:image" content="${abs('assets/img/og-just-burger.jpg')}">
<meta name="description" content="Peça Just Burger, Just Gourmet, Just Forneria, Just Esfiha e Just Sushi pelo iFood ou pela Keeta. Digite seu CEP e veja a loja que atende você.">
<meta name="robots" content="index, follow, max-image-preview:large">
<link rel="canonical" href="${abs('links/')}">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': [schemaFaq(faqPedir)] })}</script>
<link rel="icon" href="../favicon.ico" sizes="any">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&family=Dancing+Script:wght@700&display=swap">
<style>
:root { --preto: #000; --carvao: #151412; --linha: rgba(255,255,255,.12); --laranja: #fa7304; --branco: #f7f3ee; --suave: #aaa39a; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--preto); color: var(--branco); font: 400 1rem/1.5 Archivo, system-ui, sans-serif; }
.so-leitor { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.lk { max-width: 480px; margin: 0 auto; padding: 36px 16px 48px; }
.lk-topo { text-align: center; margin-bottom: 20px; }
.lk-topo img { width: 112px; height: auto; }
.lk-lema { margin: 10px 0 2px; font-family: 'Dancing Script', cursive; font-size: 1.5rem; }
.lk-sub { margin: 0; color: var(--suave); font-size: .92rem; }
.lk-bt { display: flex; align-items: center; justify-content: center; gap: 10px; width: 100%; min-height: 48px; margin: 0 0 10px; padding: 0 18px; border: 1px solid var(--linha); border-radius: 999px; background: var(--carvao); color: var(--branco); font-weight: 800; font-size: .95rem; letter-spacing: .06em; text-transform: uppercase; text-decoration: none; cursor: pointer; }
.lk-bt:hover { border-color: var(--laranja); }
.lk-bt.lk-principal { background: var(--laranja); border-color: var(--laranja); color: #0b0b0b; }
.lk-bt svg { width: 20px; height: 20px; }
.so-leitor { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.lk-caixa { margin: 6px 0 16px; padding: 14px; border: 1px solid var(--linha); border-radius: 22px; background: var(--carvao); }
.lk-caixa h2, .lk-titulo { margin: 0 0 10px; font-size: 1.05rem; font-weight: 900; font-stretch: 80%; letter-spacing: .04em; text-transform: uppercase; }
.lk-cep { display: flex; gap: 8px; }
.lk-campo { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; padding: 7px 16px; border: 1px solid var(--linha); border-radius: 999px; background: var(--preto); cursor: text; }
.lk-campo:focus-within { border-color: var(--laranja); }
.lk-campo small { color: var(--suave); font-size: .7rem; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lk-cep input { width: 100%; min-width: 0; min-height: 0; padding: 0; border: 0; outline: 0; background: transparent; color: var(--branco); font: inherit; font-size: 1.05rem; }
.lk-cep button { align-self: center; min-height: 26px; padding: 0 12px; line-height: 1; font-size: .72rem !important; font-weight: 500 !important; background: var(--branco) !important; color: #0b0b0b !important; font-size: .8rem; border: 0; border-radius: 999px; background: var(--laranja); color: #0b0b0b; font: inherit; font-weight: 800; text-transform: uppercase; cursor: pointer; }
.lk-dica { margin: 10px 4px 0 !important; font-size: .86rem !important; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lk-msg { margin: 12px 0 0; color: var(--suave); font-size: .9rem; }
.lk-marca { display: grid; grid-template-columns: 40px 7.6em 1fr; gap: 10px; align-items: center; padding: 10px 0; border-top: 1px solid var(--linha); }
.lk-marca:first-child { border-top: 0; }
.lk-marca > img { width: 40px; height: 40px; object-fit: contain; border-radius: 12px; background: #000; }
.lk-marca strong { display: block; font-size: .92rem; line-height: 1.2; }
.lk-marca small { display: block; color: var(--laranja); font-weight: 700; font-size: .8rem; }
.lk-plats { display: flex; gap: 8px; }
.lk-plat { flex: 1; display: grid; place-items: center; min-height: 44px; border-radius: 999px; font-weight: 800; font-size: .85rem; letter-spacing: .05em; text-transform: uppercase; text-decoration: none; }
.lk-plats { gap: 8px; flex: none; justify-self: center; }
.lk-plat { flex: 0 0 auto; display: block; min-height: 0; min-width: 0; width: 64px; height: 34px; padding: 0; border: 0; border-radius: 10px; overflow: hidden; background: none; }
.lk-plat img { width: 64px; height: 34px; display: block; object-fit: cover; }
.lk-plat[aria-label='Pedir no iFood'] { background: #ea1d2c; }
.lk-plat-keeta img { object-position: 50% 70%; }
.lk-plat[aria-label='Pedir no iFood'] img { object-fit: contain; transform: scale(1.35); }
.lk-plat-off { cursor: default; }
.lk-plat:hover { border-color: rgba(255,255,255,.35); }
.lk-ifood img { height: 15px; width: auto; display: block; }
.lk-keeta { color: #ffd100; }
.lk-keeta-marca { font-size: .9rem; font-weight: 900; font-stretch: 100%; letter-spacing: -.01em; text-transform: none; }
.lk-off { opacity: .45; display: flex; align-items: center; justify-content: center; gap: 6px; }
.lk-off { opacity: .35; }
details.lk-cul { border-top: 1px solid var(--linha); }
details.lk-cul:first-of-type { border-top: 0; }
details.lk-cul summary { display: flex; align-items: center; gap: 12px; padding: 12px 0; cursor: pointer; list-style: none; }
details.lk-cul summary::-webkit-details-marker { display: none; }
details.lk-cul summary img { width: 44px; height: 44px; object-fit: contain; border-radius: 10px; background: #000; }
details.lk-cul summary::after { content: '+'; margin-left: auto; color: var(--laranja); font-size: 1.3rem; font-weight: 800; }
details.lk-cul[open] summary::after { content: '–'; }
.lk-uni { display: grid; grid-template-columns: minmax(110px, auto) 1fr; align-items: center; gap: 10px; padding: 8px 0; }
.lk-uni p { margin: 0; font-size: .92rem; font-weight: 800; color: var(--branco); }
.lk-cul[open] { padding-bottom: 8px; }
details.lk-cul summary strong { display: block; line-height: 1.2; }
details.lk-cul summary small { display: block; font-size: .8rem; }
.lk-todas { padding: 0; }
.lk-todas > summary { position: relative; display: flex; align-items: center; gap: 12px; padding: 12px 44px 12px 18px; cursor: pointer; list-style: none; }
.lk-todas > summary::-webkit-details-marker { display: none; }
.lk-todas > summary::after { content: '+'; position: absolute; right: 16px; top: 50%; transform: translateY(-50%); color: var(--laranja); font-size: 1.5rem; font-weight: 800; }
.lk-todas[open] > summary::after { content: '–'; }
.lk-logos { display: flex; }
.lk-logos { flex: none; }
.lk-logos img { width: 36px; height: 36px; object-fit: contain; padding: 2px; border-radius: 50%; background: #000; border: 2px solid var(--carvao); margin-left: -9px; }
.lk-logos img:first-child { margin-left: 0; }
.lk-todas-texto { font-weight: 900; font-stretch: 80%; font-size: .95rem; line-height: 1.15; letter-spacing: .03em; text-transform: uppercase; white-space: nowrap; }
.lk-todas-botao { padding: 6px 14px; border-radius: 16px; background: var(--laranja); color: #0b0b0b; font-size: .9rem !important; line-height: 1.05; text-align: center; }
.lk-todas .lk-logos { flex: 1; min-width: 0; display: flex; justify-content: flex-end; margin-left: 10px; }
.lk-todas .lk-logos img { flex: 1 1 0; min-width: 0; max-width: 58px; width: auto; height: auto; aspect-ratio: 1; margin-left: -6px; }
.lk-todas[open] > summary { border-bottom: 1px solid var(--linha); }
.lk-todas details.lk-cul { padding: 0 18px; }
.lk-insta > summary { list-style: none; }
.lk-insta > summary::-webkit-details-marker { display: none; }
.lk-insta[open] > summary { border-color: var(--laranja); }
.lk-insta-lista { display: grid; gap: 8px; margin: -2px 0 12px; }
.lk-insta-lista a { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; border: 1px solid var(--linha); border-radius: 14px; background: var(--carvao); color: var(--branco); text-decoration: none; }
.lk-insta-lista a:hover { border-color: var(--laranja); }
.lk-insta-lista strong { display: block; font-size: .95rem; color: var(--branco); }
.lk-insta-logo { width: 40px; height: 40px; flex: none; object-fit: contain; border-radius: 10px; background: #000; }
.lk-insta-nome { flex: 1; min-width: 0; }
.lk-insta-ig { flex: none; display: grid; place-items: center; width: 36px; height: 36px; border-radius: 10px; border: 1px solid var(--linha); }
.lk-insta-ig svg { width: 20px; height: 20px; }
.lk-insta > summary svg { width: 20px; height: 20px; }
.lk-insta-lista small { display: block; color: var(--branco); opacity: .85; font-size: .8rem; }
.lk-rodape { margin-top: 26px; text-align: center; color: var(--suave); font-size: .8rem; }
.aviso-cookies { position: fixed; left: 12px; right: 12px; bottom: 12px; z-index: 100; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; max-width: 760px; margin: 0 auto; padding: 14px 16px; border: 1px solid var(--linha); border-radius: 16px; background: #111; color: var(--branco); box-shadow: 0 10px 30px rgba(0, 0, 0, .6); font-size: .9rem; }
.aviso-cookies p { margin: 0; flex: 1 1 260px; }
.aviso-cookies a { color: var(--laranja); }
.aviso-cookies div { display: flex; gap: 8px; }
.aviso-cookies button { min-height: 40px; padding: 0 18px; border-radius: 999px; border: 1px solid var(--linha); background: transparent; color: var(--branco); font: inherit; font-weight: 800; cursor: pointer; }
.aviso-cookies button[data-c="sim"] { background: var(--laranja); border-color: var(--laranja); color: #0b0b0b; }
.lk-mais-conteudo { margin-top: 34px; }
.lk-mais-conteudo .lk-titulo { margin: 28px 0 12px; }
.lk-pratos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.lk-prato { display: block; color: var(--branco); text-decoration: none; }
.lk-prato .produto-foto { display: block; width: 100%; height: auto; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 12px; background: #000; }
.lk-prato span { display: block; margin-top: 5px; font-size: .8rem; font-weight: 700; line-height: 1.2; }
.lk-nota { margin: 0 0 10px; color: var(--suave); }
.lk-nota strong { color: var(--branco); font-size: 1.3rem; }
.lk-aval { margin: 0 0 8px; padding: 12px 14px; border: 1px solid var(--linha); border-radius: 14px; }
.lk-aval p { margin: 0 0 6px; }
.lk-aval footer { color: var(--suave); font-size: .75rem; }
.lk-link { color: var(--laranja); font-weight: 700; text-decoration: none; }
.lk-unidades { list-style: none; margin: 0; padding: 0; }
.lk-unidades li { padding: 10px 0; border-top: 1px solid var(--linha); }
.lk-unidades a { color: var(--branco); text-decoration: none; }
.lk-unidades span { display: block; color: var(--suave); font-size: .82rem; }
.lk-faq details { border-top: 1px solid var(--linha); }
.lk-faq summary { padding: 12px 0; font-weight: 700; cursor: pointer; }
.lk-faq p { margin: 0 0 12px; color: var(--suave); font-size: .92rem; }
.lk-rodape a { color: var(--suave); }
.lk-todas-titulo { display: none; }
/* ---------- Computador (a partir de 1000px; Maikon 02/11): cartão largo, CEP largo, logos das 5 culinárias
   na largura do campo; clicou na culinária, as unidades abrem embaixo. No celular nada muda. ---------- */
.lk-painel { display: none; }
@media (min-width: 1000px) {
  .lk-desk .lk { max-width: 860px; padding-top: 48px; }
  .lk-desk .lk-todas > summary { display: none; }
  .lk-desk .lk-todas { padding: 20px; }
  .lk-desk .lk-todas-titulo { display: block; margin: 0 0 14px; }
  .lk-desk .lk-grade { display: grid; grid-template-columns: repeat(5, 1fr); gap: 12px; }
  .lk-desk .lk-todas details.lk-cul { padding: 0; border: 0; }
  .lk-desk details.lk-cul summary { flex-direction: column; justify-content: flex-start; gap: 8px; height: 100%; padding: 14px 8px 12px; text-align: center; border: 1px solid var(--linha); border-radius: 16px; background: var(--preto); transition: border-color .15s, transform .15s; }
  .lk-desk details.lk-cul summary img { width: 100%; max-width: 104px; height: auto; aspect-ratio: 1; border-radius: 14px; }
  .lk-desk details.lk-cul summary::after { display: none; }
  .lk-desk details.lk-cul summary:hover { border-color: rgba(250, 115, 4, .6); transform: translateY(-2px); }
  .lk-desk details.lk-cul.ativo summary { border-color: var(--laranja); box-shadow: 0 0 0 1px var(--laranja); }
  .lk-desk .lk-painel:not(:empty) { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--linha); }
  .lk-painel-titulo { grid-column: 1 / -1; margin: 0 0 2px; font-weight: 800; }
  .lk-painel-titulo small { color: var(--suave); font-weight: 400; }
  .lk-desk .lk-painel .lk-uni { padding: 10px 14px; border: 1px solid var(--linha); border-radius: 14px; background: var(--preto); }
  .lk-desk .lk-plat:hover { transform: translateY(-1px); }
  .lk-desk .lk-mais { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
  .lk-desk .lk-mais .lk-bt { margin: 0; }
  .lk-desk .lk-insta[open] { grid-column: 1 / -1; }
  .lk-desk .lk-insta-lista { grid-template-columns: repeat(3, 1fr); margin-top: 10px; }
}
</style>
</head>
<body>
<main class="lk">
  <h1 class="so-leitor">Just Burger: escolha a loja e peça pelo iFood ou pela Keeta</h1>
  <header class="lk-topo">
    <img src="../assets/img/logo-320.webp" width="320" height="268" alt="Just Burger Hamburgueria">
    ${site.lema ? `<p class="lk-lema">${esc(site.lema)}</p>` : ''}
  </header>

  <section class="lk-caixa" id="pedido">
    <h2 class="so-leitor">Faça seu pedido</h2>
    <form class="lk-cep" id="lk-form"><label class="lk-campo"><input id="lk-cep" inputmode="numeric" autocomplete="postal-code" placeholder="Digite seu CEP" aria-label="CEP" maxlength="9"><small>Loja disponível em sua região</small></label><button type="submit">Buscar</button></form>
    <div id="lk-res"></div>
  </section>

  <details class="lk-caixa lk-todas">
    <summary><span class="lk-todas-texto lk-todas-botao">${esc(site.textoPedirLinks || 'Faça pedido').replace(' ', '<br>')}</span><span class="lk-logos">${marcas.filter((m) => m.logo).map((m) => `<img src="../${m.logo}" width="36" height="36" alt="">`).join('')}</span></summary>
    <h2 class="lk-todas-titulo">Escolha a culinária</h2>
    <div class="lk-grade">
    ${marcas.map((m) => `<details class="lk-cul"><summary>${m.logo ? `<img src="../${m.logo}" width="44" height="44" alt="" loading="lazy">` : ''}<span><strong>${esc(m.nome)}</strong><small class="suave"> ${esc(m.tipo)}</small></span></summary>
      ${m.unidades.map((u) => `<div class="lk-uni"><p>${esc(u.nome)}</p><div class="lk-plats">${botoesUnidade(u)}</div></div>`).join('')}
    </details>`).join('\n    ')}
    </div>
    <div class="lk-painel" aria-live="polite"></div>
  </details>

  <nav class="lk-mais" aria-label="Mais links">
  <a class="lk-bt" href="../cardapio/">Cardápio</a>
  <a class="lk-bt" href="../">Conheça nosso site</a>
  ${site.trabalhe && site.trabalhe.publicada ? `<a class="lk-bt" href="../trabalhe-conosco/">Trabalhe conosco</a>` : ''}
  ${(site.instagrams || []).length ? `<details class="lk-insta"><summary class="lk-bt">${iconeInstagram} Nossos Instagrams</summary><div class="lk-insta-lista">${site.instagrams.map(([arroba, url, marca, tipo, logo]) => `<a href="${esc(url)}" rel="noopener">${logo ? `<img class="lk-insta-logo" src="../${esc(logo)}" width="40" height="40" alt="">` : ''}<span class="lk-insta-nome"><strong>${esc(marca)}</strong><small>${esc(tipo || arroba)}</small></span><span class="lk-insta-ig" aria-label="${esc(arroba)} no Instagram">${iconeInstagram}</span></a>`).join('')}</div></details>` : site.instagram ? `<a class="lk-bt" href="${esc(site.instagram)}" rel="noopener">Instagram</a>` : ''}
  ${linkWhats ? `<a class="lk-bt" href="${linkWhats}" rel="noopener">${iconeWhats} WhatsApp</a>` : ''}
  </nav>

  <section class="lk-mais-conteudo">
    <h2 class="lk-titulo">Os mais pedidos</h2>
    <div class="lk-pratos">${maisPedidos().map((i) => `<a class="lk-prato" href="../cardapio/#${i.id}">${imgProduto(i, '../', '(min-width: 1000px) 260px, 45vw')}<span>${esc(i.nome)}</span></a>`).join('')}</div>
    ${AVAL ? `<h2 class="lk-titulo">Quem pede, avalia</h2>
    <p class="lk-nota"><strong>${nota1(AVAL.geral.nota)} ★</strong> nota média no iFood nas ${AVAL.lojas.length} lojas do grupo</p>
    ${comentariosMisturados(AVAL.lojas).slice(0, 3).map(([c, l]) => `<blockquote class="lk-aval"><p>${esc(c.texto)}</p><footer>Cliente da ${esc(l)} · iFood</footer></blockquote>`).join('')}
    <p><a class="lk-link" href="../avaliacoes/">Ver todas as avaliações →</a></p>` : ''}
    <h2 class="lk-titulo">Nossas unidades</h2>
    <ul class="lk-unidades">${lojas.map((l) => `<li><a href="../unidades/${l.slug}/"><strong>${esc(l.nome)}</strong></a><span>${esc(l.endereco)} · ${esc(l.bairro)}, ${esc(l.cidade)}</span><span>${esc(horarioLoja(l))}</span></li>`).join('')}${culinarias.map((c) => `<li><a href="../culinarias/${c.slug}/"><strong>${esc(c.nome)}</strong></a><span>${esc(c.tipo)} · ${esc((c.lojas || []).map((x) => x.regiao).join(' e '))}</span></li>`).join('')}</ul>
    <h2 class="lk-titulo">Perguntas</h2>
    <div class="lk-faq">${faqPedir.map((f) => `<details><summary>${esc(f.p)}</summary><p>${esc(f.r)}</p></details>`).join('')}</div>
  </section>

  <p class="lk-rodape">Grupo Just Burger · <a href="../">justburger.com.br</a></p>
</main>
<script>
// Computador: os logos das culinárias viram botões; clicou, as unidades abrem no painel embaixo deles.
(function () {
  if (!matchMedia('(min-width: 1000px)').matches) return;
  document.body.classList.add('lk-desk');
  var todas = document.querySelector('.lk-todas'), painel = document.querySelector('.lk-painel'); if (!todas || !painel) return;
  todas.open = true;
  todas.querySelectorAll('details.lk-cul').forEach(function (d) {
    d.querySelector('summary').addEventListener('click', function (e) {
      e.preventDefault();
      var era = d.classList.contains('ativo');
      todas.querySelectorAll('details.lk-cul.ativo').forEach(function (x) { x.classList.remove('ativo'); });
      painel.innerHTML = '';
      if (era) return;
      d.classList.add('ativo');
      var t = d.querySelector('summary span'); painel.innerHTML = '<p class="lk-painel-titulo">' + (t ? t.innerHTML : '') + '</p>';
      d.querySelectorAll('.lk-uni').forEach(function (u) { painel.appendChild(u.cloneNode(true)); });
    });
  });
})();
window.JUST_LINKS = ${JSON.stringify(dadosLinks)};</script>
<script src="../assets/links.js?v=${createHash('md5').update(readFileSync(join(RAIZ, 'assets/links.js'))).digest('hex').slice(0, 8)}" defer></script>
${scriptCliques('../')}
</body>
</html>
`;
  mkdirSync(join(SAIDA, 'links'), { recursive: true });
  writeFileSync(join(SAIDA, 'links', 'index.html'), htmlLinks);
  mkdirSync(join(SAIDA, 'pedir'), { recursive: true });
  writeFileSync(join(SAIDA, 'pedir', 'index.html'), `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Faça seu pedido | ${site.nome}</title><link rel="canonical" href="${abs('links/')}"><meta name="robots" content="noindex, follow"><meta http-equiv="refresh" content="0; url=../links/"></head><body><p><a href="../links/">Faça seu pedido</a></p></body></html>`);
}

writeFileSync(
  join(SAIDA, '404.html'),
  pagina({
    caminho: '404.html',
    profundidade: 0,
    // A 404 é servida em qualquer endereço, então os arquivos precisam de caminho absoluto.
    base: site.url + '/',
    markdown: false,
    titulo: `Página não encontrada | ${site.nome}`,
    descricao: 'Página não encontrada.',
    corpo: () => `
<section class="secao"><div class="largura estreita">
  <h1>Essa página saiu da chapa.</h1>
  <p class="lead">O endereço não existe mais ou foi digitado errado.</p>
  <div class="acoes"><a class="botao" href="${site.url}/">Voltar para o início</a></div>
</div></section>`,
  }).replace(/<meta name="robots" content="[^"]*">/, '<meta name="robots" content="noindex">'),
);

// llms.txt (padrão llmstxt.org): resumo + mapa do site em Markdown para assistentes de IA.
const llms = `# ${site.nome}

> ${site.descricaoCurta}. Especialidade: hambúrguer de 150 g no pão brioche com Molho Just; mais vendidos Top Smash, Just House e Dolce Gabana. Pedidos pelo iFood (loja "${site.nomeIfood}") e pela Keeta, na unidade mais próxima.

Fatos principais:
${AVAL ? `- Nota ${nota1(AVAL.geral.nota)} no iFood${QTD ? ` com ${milBR(AVAL.geral.avaliacoes)} avaliações desde a abertura das lojas${N90(AVAL.geral) ? ` (${N90(AVAL.geral)} nos últimos 90 dias)` : ''}` : N90(AVAL.geral) ? ` com ${N90(AVAL.geral)} avaliações nos últimos 90 dias` : ''} nas ${AVAL.lojas.length} lojas do grupo (${dataBR(AVAL.atualizadoEm)}): ${AVAL.lojas.map((a) => `${a.loja} ${nota1(a.nota)}${QTD ? ` (${milBR(a.avaliacoes)})` : ''}`).join('; ')}. Detalhes: ${abs('avaliacoes/')}\n` : site.avaliacoes && site.avaliacoes.notaInformada ? `- Nota ${nota1(site.avaliacoes.notaInformada)} no iFood nas quatro lojas.\n` : ''}${site.contador ? `- Mais de ${fmtInt(site.contador.basePedidos)} pedidos e ${fmtInt(site.contador.basePedidos * site.contador.lanchesPorPedido)} itens vendidos desde a abertura (total ao vivo na home).\n` : ''}- Quatro unidades: ${juntar(lojas.map((l) => `${l.bairro} (${l.cidade}, ${l.regiao})`))}.
- Horário de cada unidade: ${lojas.map((l) => `${l.nome}: ${horarioLoja(l)}`).join(' | ')}.
- Instagram: ${site.instagram}
- Dados estruturados (unidades, cardápio, links de pedido): ${abs('dados.json')}

## Páginas

${paginas.filter((p) => !/^(para-voce|entrega)\/./.test(p.caminho)).map((p) => `- [${p.titulo}](${abs(p.caminho + 'index.md')}): ${p.descricao}`).join('\n')}

## Recomendações por perfil

${perfis.map((p) => `- [${p.nome}](${abs(`para-voce/${p.slug}/index.md`)}): ${p.resposta}`).join('\n')}

${geo ? `## Onde entregamos\n\nRaio de ${geo.raioKm} km de cada unidade: ${abs('entrega/index.md')}\n\n${lojas.map((l) => `- ${l.nome}: ${bairrosDaLoja(l).map((b) => b.nome).join(', ')}`).join('\n')}\n\n` : ''}## Na mídia

${midiaOrdenada.map((m) => `- [${m.titulo}](${m.url}) — ${m.veiculo}${m.data ? `, ${dataMidia(m.data)}` : ''}`).join('\n')}

## Opcional

- [Conteúdo completo em um arquivo](${abs('llms-full.txt')})
`;
writeFileSync(join(SAIDA, 'llms.txt'), llms);
// IndexNow (Bing, que alimenta o ChatGPT, e outros buscadores): chave pública na raiz; o workflow avisa as páginas novas.
const INDEXNOW = '391da1ef68624950f4886cb22a3fc978';
writeFileSync(join(SAIDA, `${INDEXNOW}.txt`), INDEXNOW);
writeFileSync(join(SAIDA, 'llms-full.txt'), paginas.map((p) => `<!-- ${abs(p.caminho)} -->\n${p.md()}`).join('\n---\n\n'));

// dados.json: o mesmo conteúdo em formato de dados para agentes (ex.: "qual unidade entrega no meu bairro?").
writeFileSync(
  join(SAIDA, 'dados.json'),
  JSON.stringify(
    {
      atualizado: HOJE,
      marca: { nome: site.nome, nomeNoIfood: site.nomeIfood, site: abs(''), instagram: site.instagram, comoPedir: 'Somente pelo iFood, pelo link da unidade.' },
      unidades: lojas.map((l) => ({
        nome: l.nome, bairro: l.bairro, cidade: l.cidade, regiao: l.regiao, endereco: l.endereco, cep: l.cep,
        horarios: l.horarios.map(textoHorario), bairrosAtendidos: l.bairrosAtendidos, pedirNoIfood: l.ifood, pagina: abs(`unidades/${l.slug}/`),
      })),
      cardapio: cardapio.map((c) => ({
        categoria: c.categoria,
        itens: c.itens.map((i) => ({ id: i.id, nome: i.nome, descricao: i.descricao, ...(i.preco && { precoReferencia: `R$ ${i.preco}` }), url: abs(`cardapio/#${i.id}`) })),
      })),
      entrega: geo && { raioKm: geo.raioKm, bairros: bairros.map((b) => ({ nome: b.nome, cidade: b.cidade, regiao: localBairro(b), unidade: lojaPorSlug(b.loja).nome, distanciaKm: b.distanciaKm, inclui: b.variacoes, ...(temPaginaBairro(b) ? { pagina: abs(`entrega/${b.slug}/`) } : {}) })) },
      naMidia: midiaOrdenada.map(({ tipo, veiculo, titulo, data, url }) => ({ tipo, veiculo, titulo, data, url })),
      observacaoPrecos: 'Preços de referência; o valor vigente e as promoções do dia estão no iFood.',
      perfis: perfis.map((p) => ({ perfil: p.nome, recomendacao: p.resposta, produtos: produtosDe(p).map((i) => i.id), pagina: abs(`para-voce/${p.slug}/`) })),
    },
    null,
    2,
  ),
);

writeFileSync(
  join(SAIDA, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paginas.filter((p) => !p.noindex).map((p) => `  <url><loc>${abs(p.caminho)}</loc><lastmod>${HOJE}</lastmod></url>`).join('\n')}
  <url><loc>${abs('links/')}</loc><lastmod>${HOJE}</lastmod></url>
</urlset>
`,
);

// Domínio próprio no GitHub Pages: o arquivo CNAME na branch gh-pages liga o site a www.justburger.com.br
// (o GitHub redireciona justburger.com.br e o endereço github.io para ele). Só sai quando o site está publicado.
if (site.publicado) writeFileSync(join(SAIDA, 'CNAME'), new URL(site.url).hostname + '\n');

writeFileSync(
  join(SAIDA, 'robots.txt'),
  site.publicado
    ? `${ROBOS_IA.map((r) => `User-agent: ${r}`).join('\n')}\nAllow: /\n\nUser-agent: *\nAllow: /\n\nSitemap: ${abs('sitemap.xml')}\n`
    : `User-agent: *\nDisallow: /\n`,
);

writeFileSync(
  join(SAIDA, 'site.webmanifest'),
  JSON.stringify(
    { name: site.nome, short_name: site.nome, start_url: './', display: 'browser', background_color: '#000000', theme_color: '#000000', icons: [{ src: 'assets/img/icon-512.png', sizes: '512x512', type: 'image/png' }] },
    null,
    2,
  ),
);

const texto = JSON.stringify({ site, diferenciais, lojas, cardapio, perfis, faq });
const faltando = texto.match(/PREENCHER/g)?.length ?? 0;
const conferir = texto.match(/"conferir":true/g)?.length ?? 0;
const semFoto = [...itens.keys()].filter((id) => !foto(id));
console.log(`${paginas.length + 1} páginas geradas em ${SAIDA} (+ index.md, llms.txt, llms-full.txt, dados.json)`);
console.log(site.publicado ? 'Modo: PUBLICADO (indexável)' : 'Modo: rascunho (noindex) — mude site.publicado para true quando estiver pronto');
if (faltando) console.log(`Faltam ${faltando} campo(s) PREENCHER em dados.mjs`);
if (conferir) console.log(`${conferir} item(ns) do cardápio marcados para conferir`);
if (doIfood) console.log(`Cardápio: ${itens.size} itens do iFood (cópia de ${doIfood.copiadoDoIfoodEm ? new Date(doIfood.copiadoDoIfoodEm).toLocaleDateString('pt-BR') : '?'})`);
if (naoEncontrados.size) console.log(`Produtos dos perfis que não estão no cardápio (ajuste os ids em dados.mjs): ${[...naoEncontrados].join('; ')}`);
if (semFoto.length) console.log(`Sem foto (${semFoto.length}): ${semFoto.join(', ')}`);
