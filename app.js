'use strict';
/* ============================================================
   APP DE ESTOQUE
   ============================================================ */

const XLSX_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';

/* ---------------- utilidades ---------------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const chave = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toUpperCase();
const simples = (s) => chave(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
const enc = encodeURIComponent;

function lerLS(k, padrao) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : padrao; } catch (e) { return padrao; } }
function gravarLS(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sem espaço / bloqueado */ } }

function parseNum(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  let s = String(v == null ? '' : v).trim();
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return isFinite(n) ? n : null;
}
function fmt(n) { return n == null || n === '' ? '' : Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 3 }); }
function fmtData(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const dia = d.toLocaleDateString('pt-BR');
  return d.getHours() || d.getMinutes() ? dia + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : dia;
}
function hojeISO() { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
/** Data do campo (aaaa-mm-dd) → instante. Hoje = agora; outro dia = meio-dia daquele dia. */
function dataDoCampo(v) {
  if (!v || v === hojeISO()) return new Date().toISOString();
  const [a, m, d] = v.split('-').map(Number);
  return new Date(a, m - 1, d, 12, 0, 0).toISOString();
}

/* ---------------- estado ---------------- */
const S = {
  config: lerLS('estoque-config', null), // { api, senha }
  dados: lerLS('estoque-cache', null),    // resposta de "carregar"
  offline: false,
  filtro: lerLS('estoque-filtro', 'todos'),
  categoria: '',
  busca: '',
};

/* ---------------- comunicação com o Google ---------------- */
async function api(acao, dados = {}) {
  const cfg = S.config;
  if (!cfg || !cfg.api) throw new Error('O app ainda não foi configurado.');
  if (cfg.api === 'demo') return Demo.chamar(acao, dados, cfg.aparelho || '');
  let r;
  try {
    r = await fetch(cfg.api, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ senha: cfg.senha, aparelho: cfg.aparelho || '', acao, dados }),
    });
  } catch (e) {
    throw new Error('Sem conexão com a internet. Confira o sinal e tente de novo.');
  }
  let j;
  try { j = await r.json(); } catch (e) {
    throw new Error('O Google não respondeu como esperado. Confira o endereço em Mais → Configurações.');
  }
  if (!j.ok) throw new Error(j.erro || 'Erro desconhecido.');
  return j.dados;
}

async function recarregar({ silencioso = false } = {}) {
  if (!silencioso) carregando(true, 'Buscando dados…');
  try {
    S.dados = await api('carregar');
    S.offline = false;
    gravarLS('estoque-cache', S.dados);
    atualizarStatus();
    return true;
  } catch (e) {
    S.offline = true;
    atualizarStatus();
    if (!silencioso || !S.dados) toast(e.message, { erro: true });
    return false;
  } finally {
    if (!silencioso) carregando(false);
  }
}

function produtos() { return (S.dados && S.dados.produtos) || []; }
function listas() { return (S.dados && S.dados.listas) || {}; }
function acharProduto(nome) { const k = chave(nome); return produtos().find((p) => chave(p.nome) === k); }
function estaBaixo(p) { return p.minimo != null && p.minimo !== '' && Number(p.minimo) > 0 && p.saldo <= Number(p.minimo); }
function atualizarSaldoLocal(nome, saldo) {
  const p = acharProduto(nome);
  if (p) { p.saldo = Math.round(saldo * 10000) / 10000; gravarLS('estoque-cache', S.dados); }
}

/* ---------------- interface geral ---------------- */
function carregando(on, msg) {
  $('#carregando').hidden = !on;
  if (msg) $('#carregando-msg').textContent = msg;
}

let toastTimer;
function toast(msg, { erro = false, acao, rotulo, tempo } = {}) {
  const t = $('#toast');
  clearTimeout(toastTimer);
  t.className = 'toast' + (erro ? ' erro' : '');
  t.innerHTML = `<span>${esc(msg)}</span>${acao ? `<button type="button">${esc(rotulo)}</button>` : ''}<button type="button" aria-label="Fechar">✕</button>`;
  const botoes = $$('button', t);
  if (acao) botoes[0].onclick = () => { t.hidden = true; acao(); };
  botoes[botoes.length - 1].onclick = () => { t.hidden = true; };
  t.hidden = false;
  toastTimer = setTimeout(() => { t.hidden = true; }, tempo || (acao ? 10000 : erro ? 7000 : 4000));
}

function modal(html) {
  const fundo = $('#modal');
  $('.modal', fundo).innerHTML = html;
  fundo.hidden = false;
  return $('.modal', fundo);
}
function fecharModal() { $('#modal').hidden = true; }
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') fecharModal(); });

function confirmar(titulo, textoHTML, { ok = 'Confirmar', cor = '' } = {}) {
  return new Promise((resolve) => {
    const m = modal(`<h3>${esc(titulo)}</h3>${textoHTML}
      <button type="button" class="btn grande ${cor}" data-r="1">${esc(ok)}</button>
      <button type="button" class="btn claro" data-r="0">Cancelar</button>`);
    $$('[data-r]', m).forEach((b) => { b.onclick = () => { fecharModal(); resolve(b.dataset.r === '1'); }; });
  });
}

function perguntarNumero(titulo, valor, dica) {
  return new Promise((resolve) => {
    const m = modal(`<h3>${esc(titulo)}</h3>${dica ? `<p class="dica">${esc(dica)}</p>` : ''}
      <input id="m-num" inputmode="decimal" value="${esc(valor == null ? '' : fmt(valor))}" style="font-size:26px;text-align:center;font-weight:700">
      <button type="button" class="btn grande" data-r="1">Salvar</button>
      <button type="button" class="btn claro" data-r="0">Cancelar</button>`);
    const inp = $('#m-num', m);
    setTimeout(() => inp.focus(), 50);
    $$('[data-r]', m).forEach((b) => {
      b.onclick = () => { fecharModal(); resolve(b.dataset.r === '1' ? { valor: inp.value.trim() } : null); };
    });
  });
}

function atualizarStatus() {
  const st = $('#status');
  if (!S.config) { st.textContent = ''; return; }
  if (S.config.api === 'demo') st.textContent = 'Modo demonstração';
  else if (S.offline) st.textContent = '⚠ Sem internet – dados salvos';
  else st.textContent = '';
}

function thumbHTML(p, cls = 'thumb') {
  const letra = esc((p.nome || '?').trim().charAt(0));
  return `<div class="${cls}">${p.foto ? `<img src="${esc(p.foto)}" alt="" loading="lazy" onerror="this.remove()">` : ''}${p.foto ? '' : `<span class="letra">${letra}</span>`}</div>`;
}

function datalist(id, itens) {
  return `<datalist id="${id}">${(itens || []).map((v) => `<option value="${esc(v)}">`).join('')}</datalist>`;
}

/* ---------------- rotas ---------------- */
const ROTAS = {
  estoque: telaEstoque,
  produto: telaProduto,
  saida: (p) => (lerLS('estoque-modo-saida', 'um') === 'lote' ? telaLote(p) : telaLancamento('saida', p)),
  entrada: (p) => telaLancamento('entrada', p),
  historico: telaHistorico,
  mais: telaMais,
  novo: telaNovoProduto,
  editar: telaEditar,
  config: telaConfig,
};

function ir(hash) { if (location.hash === hash) rotear(); else location.hash = hash; }

function rotear() {
  const [rota, ...resto] = location.hash.replace(/^#/, '').split('/');
  const param = resto.length ? decodeURIComponent(resto.join('/')) : '';
  let nome = ROTAS[rota] ? rota : 'estoque';
  if (!S.config) nome = 'config';
  const ativo = { produto: 'estoque', novo: 'mais', editar: 'estoque', config: 'mais' }[nome] || nome;
  $$('#menu a').forEach((a) => a.classList.toggle('ativo', a.dataset.rota === ativo));
  $('#menu').hidden = !S.config;
  fecharModal();
  window.scrollTo(0, 0);
  ROTAS[nome](param);
}

function titulo(t) { $('#titulo').textContent = t; document.title = t === 'Estoque' ? 'Estoque' : t + ' – Estoque'; }

/* ================= TELA: ESTOQUE ================= */
function telaEstoque() {
  titulo('Estoque');
  const v = $('#view');
  if (!S.dados) {
    v.innerHTML = `<p class="vazio">Nenhum dado ainda.</p><button class="btn" id="tentar">Tentar de novo</button>`;
    $('#tentar').onclick = async () => { if (await recarregar()) rotear(); };
    return;
  }
  const cats = [...new Set(produtos().map((p) => p.categoria).filter(Boolean))].sort();
  v.innerHTML = `
    <div class="resumo">
      <button type="button" data-f="todos"><b id="n-todos"></b><span>produtos</span></button>
      <button type="button" data-f="baixo" class="alerta"><b id="n-baixo"></b><span>com estoque baixo</span></button>
    </div>
    <div class="busca"><input type="search" id="busca" placeholder="Buscar nome, código ou princípio ativo" value="${esc(S.busca)}" autocomplete="off"></div>
    <div class="chips">
      <button type="button" class="chip" data-f="todos">Todos</button>
      <button type="button" class="chip alerta" data-f="baixo">⚠ Estoque baixo</button>
      <button type="button" class="chip" data-f="comsaldo">Com saldo</button>
      <select class="chip" id="categoria"><option value="">Categoria</option>${cats.map((c) => `<option ${c === S.categoria ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    </div>
    <ul class="lista" id="lista"></ul>`;
  $('#busca').addEventListener('input', (e) => { S.busca = e.target.value; desenharLista(); });
  $('#categoria').addEventListener('change', (e) => { S.categoria = e.target.value; desenharLista(); });
  $$('[data-f]', v).forEach((b) => b.addEventListener('click', () => { S.filtro = b.dataset.f; gravarLS('estoque-filtro', S.filtro); desenharLista(); }));
  desenharLista();
}

function combina(p, termo) {
  if (!termo) return true;
  const alvo = simples([p.nome, p.codigo, p.principio, p.categoria, p.fabricante].join(' '));
  return simples(termo).split(' ').every((pal) => alvo.includes(pal));
}

function desenharLista() {
  const todos = produtos();
  const baixos = todos.filter(estaBaixo);
  $('#n-todos').textContent = todos.length;
  $('#n-baixo').textContent = baixos.length;
  $$('.chip[data-f]').forEach((c) => c.classList.toggle('ativo', c.dataset.f === S.filtro));
  const lista = todos
    .filter((p) => S.filtro !== 'baixo' || estaBaixo(p))
    .filter((p) => S.filtro !== 'comsaldo' || p.saldo > 0)
    .filter((p) => !S.categoria || p.categoria === S.categoria)
    .filter((p) => combina(p, S.busca))
    .sort((a, b) => (estaBaixo(b) - estaBaixo(a)) || a.nome.localeCompare(b.nome, 'pt-BR'));
  $('#lista').innerHTML = lista.length ? lista.map((p) => {
    const baixo = estaBaixo(p);
    return `<li><a class="card ${baixo ? 'baixo' : ''} ${p.saldo <= 0 ? 'zerado' : ''}" href="#produto/${enc(p.nome)}">
      ${thumbHTML(p)}
      <div class="info">
        <div class="nome">${esc(p.nome)}</div>
        <div class="sub">${esc([p.codigo, p.categoria].filter(Boolean).join(' · '))}</div>
        ${baixo ? `<span class="selo">⚠ Estoque baixo · mín. ${fmt(p.minimo)}</span>` : ''}
      </div>
      <div class="saldo"><b>${fmt(p.saldo)}</b><small>${esc(p.und)}</small></div>
    </a></li>`;
  }).join('') : `<li class="vazio">Nenhum produto encontrado.${S.filtro === 'baixo' ? '<br>Ótimo: nada abaixo do mínimo!' : ''}</li>`;
}

/* ================= TELA: PRODUTO ================= */
async function telaProduto(nome) {
  const p = acharProduto(nome);
  const v = $('#view');
  if (!p) { v.innerHTML = '<p class="vazio">Produto não encontrado.</p>'; return; }
  titulo('Produto');
  const baixo = estaBaixo(p);
  v.innerHTML = `
    <a class="voltar" href="#estoque">‹ Voltar ao estoque</a>
    <div class="foto-grande">
      ${p.foto ? `<img src="${esc(p.foto)}" alt="Foto de ${esc(p.nome)}">` : `<span class="letra">${esc(p.nome.charAt(0))}</span>`}
      <label>📷 ${p.foto ? 'Trocar foto' : 'Adicionar foto'}<input type="file" accept="image/*" id="foto" hidden></label>
    </div>
    <h1 style="margin-top:14px">${esc(p.nome)}</h1>
    <div class="saldo-grande ${baixo ? 'baixo' : ''}">
      <div class="rotulo">Saldo em estoque</div>
      <b>${fmt(p.saldo)} ${esc(p.und)}</b>
      ${baixo ? `<div class="dica aviso">⚠ Abaixo do mínimo (${fmt(p.minimo)} ${esc(p.und)})</div>` : ''}
    </div>
    <div class="btn-linha">
      <a class="btn grande vermelho" href="#saida/${enc(p.nome)}">− Saída</a>
      <a class="btn grande" href="#entrada/${enc(p.nome)}">+ Entrada</a>
    </div>
    <dl class="ficha">
      <div><dt>Código</dt><dd>${esc(p.codigo || '—')}</dd></div>
      <div><dt>Estoque mínimo</dt><dd><button type="button" class="chip" id="minimo">${p.minimo != null && p.minimo !== '' ? fmt(p.minimo) + ' ' + esc(p.und) + ' ✎' : 'Definir ✎'}</button></dd></div>
      <div><dt>Categoria</dt><dd>${esc(p.categoria || '—')}</dd></div>
      <div><dt>Unidade</dt><dd>${esc(p.und || '—')}</dd></div>
      <div><dt>Fabricante</dt><dd>${esc(p.fabricante || '—')}</dd></div>
      <div><dt>Princípio ativo</dt><dd>${esc(p.principio || '—')}</dd></div>
    </dl>
    <a class="btn claro" href="#editar/${enc(p.nome)}">✎ Editar dados do produto</a>
    <h2>Últimas movimentações</h2>
    <ul class="lista" id="hist"><li class="vazio">Carregando…</li></ul>`;

  $('#minimo').onclick = async () => {
    const r = await perguntarNumero('Estoque mínimo', p.minimo, `Avisar quando o saldo ficar igual ou abaixo deste valor (${p.und}). Deixe vazio para não avisar.`);
    if (!r) return;
    const valor = r.valor === '' ? null : parseNum(r.valor);
    if (r.valor !== '' && (valor == null || valor < 0)) { toast('Número inválido.', { erro: true }); return; }
    carregando(true, 'Salvando…');
    try {
      await api('editarProduto', { nome: p.nome, minimo: valor == null ? '' : valor });
      p.minimo = valor;
      gravarLS('estoque-cache', S.dados);
      toast('Estoque mínimo salvo.');
      rotear();
    } catch (e) { toast(e.message, { erro: true }); } finally { carregando(false); }
  };

  $('#foto').onchange = async (e) => {
    const arq = e.target.files[0];
    if (!arq) return;
    carregando(true, 'Enviando foto…');
    try {
      const imagem = await reduzirFoto(arq);
      const r = await api('foto', { nome: p.nome, imagem });
      p.foto = r.foto;
      gravarLS('estoque-cache', S.dados);
      toast('Foto salva.');
      rotear();
    } catch (err) { toast(err.message, { erro: true }); } finally { carregando(false); }
  };

  try {
    const h = await api('historico', { produto: p.nome, limite: 15 });
    const el = $('#hist');
    if (el) {
      el.innerHTML = h.itens.length ? h.itens.map(movHTML).join('') : '<li class="vazio">Nenhuma movimentação ainda.</li>';
      ligarMovs(el, h.itens, rotear);
    }
  } catch (e) {
    const el = $('#hist');
    if (el) el.innerHTML = `<li class="vazio">Não foi possível carregar o histórico.<br>${esc(e.message)}</li>`;
  }
}

function reduzirFoto(arquivo, max = 900) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(arquivo);
    img.onload = () => {
      const fator = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * fator);
      c.height = Math.round(img.height * fator);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.78));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não consegui abrir essa foto.')); };
    img.src = url;
  });
}

/* ================= SELETOR DE PRODUTO ================= */
function seletorProduto(el, { inicial, aoMudar }) {
  let escolhido = inicial ? acharProduto(inicial) : null;
  function desenhar() {
    if (escolhido) {
      el.innerHTML = `<div class="escolhido">${thumbHTML(escolhido)}
        <div class="info"><div class="nome">${esc(escolhido.nome)}</div>
        <div class="sub">Saldo: <b>${fmt(escolhido.saldo)} ${esc(escolhido.und)}</b>${escolhido.codigo ? ' · ' + esc(escolhido.codigo) : ''}</div></div>
        <button type="button">Trocar</button></div>`;
      $('button', el).onclick = () => { escolhido = null; desenhar(); aoMudar(null); $('input', el).focus(); };
    } else {
      el.innerHTML = `<input type="search" placeholder="Digite o nome ou código" autocomplete="off" aria-label="Produto"><ul class="sugestoes"></ul>`;
      const inp = $('input', el), ul = $('ul', el);
      inp.addEventListener('input', () => {
        const t = inp.value.trim();
        if (!t) { ul.innerHTML = ''; return; }
        const achados = produtos().filter((p) => combina(p, t)).slice(0, 8);
        ul.innerHTML = achados.length ? achados.map((p, i) => `<li><button type="button" data-i="${i}">
          <span><span class="s-nome">${esc(p.nome)}</span><br><span class="s-sub">${esc([p.codigo, p.categoria].filter(Boolean).join(' · '))}</span></span>
          <span class="s-saldo">${fmt(p.saldo)} ${esc(p.und)}</span></button></li>`).join('')
          : '<li class="vazio" style="padding:14px">Nenhum produto com esse nome. <a href="#novo">Cadastrar novo</a></li>';
        $$('button', ul).forEach((b) => { b.onclick = () => { escolhido = achados[Number(b.dataset.i)]; desenhar(); aoMudar(escolhido); }; });
      });
    }
  }
  desenhar();
  return {
    get: () => escolhido,
    limpar: () => { escolhido = null; desenhar(); },
    atualizar: () => { if (escolhido) { escolhido = acharProduto(escolhido.nome); desenhar(); } },
  };
}

/* ================= TELA: SAÍDA / ENTRADA ================= */
function telaLancamento(tipo, nomeInicial) {
  const saida = tipo === 'saida';
  titulo(saida ? 'Dar baixa (saída)' : 'Lançar entrada');
  const L = listas();
  const ultimo = lerLS('estoque-ultima-' + tipo, {});
  const v = $('#view');
  v.innerHTML = `
    <h1>${saida ? '− Dar baixa (saída)' : '+ Lançar entrada'}</h1>
    ${saida ? seletorModoHTML('um') : ''}
    <form id="form" novalidate>
      <label>Produto</label>
      <div id="seletor"></div>
      <label for="qtd">Quantidade</label>
      <div class="qtd-linha"><input id="qtd" inputmode="decimal" placeholder="0" autocomplete="off"><span class="und" id="und"></span></div>
      <p class="dica" id="dica-qtd"></p>
      ${saida ? `
        <label for="talhao">Talhão <span class="opc">(opcional)</span></label>
        <input id="talhao" list="dl-talhoes" autocomplete="off" value="${esc(ultimo.talhao || '')}">
        ${datalist('dl-talhoes', L.talhoes)}` : `
        <label for="fornecedor">Fornecedor <span class="opc">(opcional)</span></label>
        <input id="fornecedor" list="dl-fornecedores" autocomplete="off">
        ${datalist('dl-fornecedores', L.fornecedores)}`}
      <details class="mais-detalhes">
        <summary>Mais detalhes (opcional)</summary>
        <label for="data">Data</label>
        <input id="data" type="date" value="${hojeISO()}" max="${hojeISO()}">
        ${saida ? `
          <label for="aplicacao">Aplicação</label>
          <input id="aplicacao" list="dl-aplicacoes" autocomplete="off" value="${esc(ultimo.aplicacao || '')}" placeholder="Ex.: DESSECAÇÃO">
          ${datalist('dl-aplicacoes', L.aplicacoes)}
          <div class="duas">
            <div><label for="ha">Área (ha)</label><input id="ha" inputmode="decimal" value="${esc(ultimo.ha || '')}"></div>
            <div><label for="dose">Dose por ha</label><input id="dose" inputmode="decimal"></div>
          </div>
          <p class="dica">Preenchendo área e dose, a quantidade é calculada sozinha.</p>
          <label for="operador">Operador</label>
          <input id="operador" list="dl-operadores" autocomplete="off" value="${esc(ultimo.operador || '')}">
          ${datalist('dl-operadores', L.operadores)}
          <div class="duas">
            <div><label for="pulverizador">Pulverizador</label><input id="pulverizador" list="dl-pulv" autocomplete="off" value="${esc(ultimo.pulverizador || '')}">${datalist('dl-pulv', L.pulverizadores)}</div>
            <div><label for="vazao">Vazão</label><input id="vazao" inputmode="decimal" value="${esc(ultimo.vazao || '')}"></div>
          </div>` : `
          <label for="nf">Nº da nota fiscal</label>
          <input id="nf" autocomplete="off">
          <label for="preco">Preço unitário (R$)</label>
          <input id="preco" inputmode="decimal" placeholder="0,00">
          <div class="duas">
            <div><label for="fabricado">Fabricado em</label><input id="fabricado" type="date"></div>
            <div><label for="vencimento">Vencimento</label><input id="vencimento" type="date"></div>
          </div>`}
        <label for="obs">Observação</label>
        <textarea id="obs"></textarea>
      </details>
      <button type="submit" class="btn grande ${saida ? 'vermelho' : ''}">${saida ? 'Confirmar baixa' : 'Confirmar entrada'}</button>
    </form>`;

  if (saida) ligarSeletorModo();
  const qtd = $('#qtd');
  const sel = seletorProduto($('#seletor'), { inicial: nomeInicial, aoMudar: atualizarDica });
  function atualizarDica() {
    const p = sel.get();
    $('#und').textContent = p ? p.und : '';
    const q = parseNum(qtd.value);
    const dica = $('#dica-qtd');
    dica.className = 'dica';
    if (!p) { dica.textContent = ''; return; }
    if (q == null || q <= 0) { dica.textContent = `Saldo atual: ${fmt(p.saldo)} ${p.und}`; return; }
    const novo = saida ? p.saldo - q : p.saldo + q;
    dica.textContent = `Saldo vai de ${fmt(p.saldo)} para ${fmt(novo)} ${p.und}`;
    if (saida && novo < 0) { dica.className = 'dica aviso'; dica.textContent += ' — ficaria negativo!'; }
  }
  qtd.addEventListener('input', () => { qtd.dataset.auto = ''; atualizarDica(); });
  atualizarDica();

  if (saida) {
    const calc = () => {
      const ha = parseNum($('#ha').value), dose = parseNum($('#dose').value);
      if (ha > 0 && dose > 0 && (qtd.value === '' || qtd.dataset.auto)) {
        qtd.value = fmt(Math.round(ha * dose * 1000) / 1000);
        qtd.dataset.auto = '1';
        atualizarDica();
      }
    };
    $('#ha').addEventListener('input', calc);
    $('#dose').addEventListener('input', calc);
  }

  $('#form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const p = sel.get();
    const q = parseNum(qtd.value);
    if (!p) { toast('Escolha o produto.', { erro: true }); const b = $('#seletor input'); if (b) b.focus(); return; }
    if (q == null || q <= 0) { toast('Digite a quantidade.', { erro: true }); qtd.focus(); return; }
    const val = (id) => { const el = $('#' + id); return el ? el.value.trim() : ''; };
    const novo = saida ? p.saldo - q : p.saldo + q;
    const ok = await confirmar(
      saida ? 'Confirmar baixa?' : 'Confirmar entrada?',
      `<p><b>${saida ? '−' : '+'} ${fmt(q)} ${esc(p.und)}</b> de <b>${esc(p.nome)}</b></p>
       <p class="dica">Saldo: ${fmt(p.saldo)} → <b>${fmt(novo)} ${esc(p.und)}</b></p>
       ${saida && novo < 0 ? '<p class="dica aviso">⚠ O saldo vai ficar negativo. Confira se a quantidade está certa.</p>' : ''}
       ${saida && val('talhao') ? `<p class="dica">Talhão: ${esc(val('talhao'))}</p>` : ''}`,
      { ok: saida ? 'Sim, dar baixa' : 'Sim, lançar entrada', cor: saida ? 'vermelho' : '' });
    if (!ok) return;

    const dados = { produto: p.nome, quantidade: q, data: dataDoCampo(val('data')), obs: val('obs') };
    if (saida) {
      Object.assign(dados, {
        talhao: val('talhao'), aplicacao: val('aplicacao'), operador: val('operador'), pulverizador: val('pulverizador'),
        ha: parseNum(val('ha')), dose: parseNum(val('dose')), vazao: parseNum(val('vazao')),
      });
      gravarLS('estoque-ultima-saida', { talhao: dados.talhao, aplicacao: dados.aplicacao, operador: dados.operador, pulverizador: dados.pulverizador, ha: val('ha'), vazao: val('vazao') });
    } else {
      Object.assign(dados, {
        fornecedor: val('fornecedor'), nf: val('nf'), preco: parseNum(val('preco')),
        fabricado: val('fabricado'), vencimento: val('vencimento'),
      });
    }
    carregando(true, 'Salvando…');
    try {
      const r = await api(tipo, dados);
      atualizarSaldoLocal(r.produto, r.saldo);
      sel.limpar();
      qtd.value = '';
      qtd.dataset.auto = '';
      ['dose', 'obs', 'nf', 'preco', 'fabricado', 'vencimento'].forEach((id) => { const el = $('#' + id); if (el) el.value = ''; });
      atualizarDica();
      toast(`${saida ? 'Baixa' : 'Entrada'} registrada! ${r.produto}: ${fmt(r.saldo)} ${p.und}`, {
        acao: () => desfazer(r, p.und), rotulo: 'Desfazer',
      });
    } catch (err) {
      toast(err.message, { erro: true });
    } finally { carregando(false); }
  });
}

/** Desfaz um lançamento ({aba, linha, produto, qtd}) ou um lote inteiro ({itens: [...]}). */
async function desfazer(r, und) {
  carregando(true, 'Desfazendo…');
  try {
    const pedido = r.itens ? { itens: r.itens } : { aba: r.aba, linha: r.linha, produto: r.produto, qtd: r.qtd };
    const x = await api('desfazer', pedido);
    if (x.saldos) Object.keys(x.saldos).forEach((n) => atualizarSaldoLocal(n, x.saldos[n]));
    else atualizarSaldoLocal(x.produto, x.saldo);
    toast(x.n > 1 ? `Lote desfeito (${x.n} produtos).` : `Desfeito. ${x.produto}: ${fmt(x.saldo)} ${und || ''}`);
    if (/^#(estoque|produto|saida)/.test(location.hash)) rotear();
  } catch (e) { toast(e.message, { erro: true }); } finally { carregando(false); }
}

/* ================= BAIXA EM LOTE ================= */
function seletorModoHTML(atual) {
  return `<div class="modo">
    <button type="button" data-modo="um" class="${atual === 'um' ? 'ativo' : ''}">Um produto</button>
    <button type="button" data-modo="lote" class="${atual === 'lote' ? 'ativo' : ''}">Vários produtos (lote)</button>
  </div>`;
}
function ligarSeletorModo() {
  $$('[data-modo]').forEach((b) => {
    b.onclick = () => {
      if (b.classList.contains('ativo')) return;
      gravarLS('estoque-modo-saida', b.dataset.modo);
      rotear();
    };
  });
}

function telaLote(nomeInicial) {
  titulo('Baixa em lote');
  const L = listas();
  const ultimo = lerLS('estoque-ultima-saida', {});
  const v = $('#view');
  v.innerHTML = `
    <h1>− Dar baixa (saída)</h1>
    ${seletorModoHTML('lote')}
    <form id="form" novalidate>
      <section class="bloco">
        <h2>1. Dados da aplicação</h2>
        <p class="dica">Preencha uma vez só: valem para todos os produtos.</p>
        <div class="duas">
          <div><label for="data">Data</label><input id="data" type="date" value="${hojeISO()}" max="${hojeISO()}"></div>
          <div><label for="ha">Área (ha)</label><input id="ha" inputmode="decimal" value="${esc(ultimo.ha || '')}"></div>
        </div>
        <label for="talhao">Talhão</label>
        <input id="talhao" list="dl-talhoes" autocomplete="off" value="${esc(ultimo.talhao || '')}">
        ${datalist('dl-talhoes', L.talhoes)}
        <label for="aplicacao">Aplicação</label>
        <input id="aplicacao" list="dl-aplicacoes" autocomplete="off" value="${esc(ultimo.aplicacao || '')}" placeholder="Ex.: DESSECAÇÃO">
        ${datalist('dl-aplicacoes', L.aplicacoes)}
        <label for="operador">Operador</label>
        <input id="operador" list="dl-operadores" autocomplete="off" value="${esc(ultimo.operador || '')}">
        ${datalist('dl-operadores', L.operadores)}
        <details class="mais-detalhes">
          <summary>Mais detalhes (opcional)</summary>
          <div class="duas">
            <div><label for="pulverizador">Pulverizador</label><input id="pulverizador" list="dl-pulv" autocomplete="off" value="${esc(ultimo.pulverizador || '')}">${datalist('dl-pulv', L.pulverizadores)}</div>
            <div><label for="vazao">Vazão</label><input id="vazao" inputmode="decimal" value="${esc(ultimo.vazao || '')}"></div>
          </div>
          <label for="obs">Observação</label>
          <textarea id="obs"></textarea>
        </details>
      </section>
      <h2>2. Produtos</h2>
      <div id="itens" class="itens"></div>
      <button type="button" class="btn claro" id="adicionar">+ Adicionar outro produto</button>
      <button type="submit" class="btn grande vermelho" id="confirmar">Confirmar baixa de todos</button>
    </form>`;

  let seq = 0;
  const itens = [];
  const ha = () => parseNum($('#ha').value);

  function calcular(it) {
    const dose = parseNum(it.dose.value);
    if (ha() > 0 && dose > 0 && (it.qtd.value === '' || it.auto)) {
      it.qtd.value = fmt(Math.round(ha() * dose * 1000) / 1000);
      it.auto = true;
    } else if (it.auto && !(ha() > 0 && dose > 0)) {
      it.qtd.value = '';
    }
  }

  function adicionar(inicial) {
    const id = ++seq;
    const box = document.createElement('div');
    box.className = 'item-lote';
    box.innerHTML = `
      <div class="item-topo"><b class="item-num"></b><button type="button" class="remover">✕ Remover</button></div>
      <div class="item-sel"></div>
      <div class="duas">
        <div><label for="dose-${id}" class="lbl-dose">Dose por ha</label><input id="dose-${id}" class="dose" inputmode="decimal"></div>
        <div><label for="qtd-${id}" class="lbl-qtd">Quantidade total</label><input id="qtd-${id}" class="qtd" inputmode="decimal"></div>
      </div>
      <p class="dica item-dica"></p>`;
    $('#itens').appendChild(box);
    const it = { box, auto: false, dose: $('.dose', box), qtd: $('.qtd', box) };
    it.sel = seletorProduto($('.item-sel', box), { inicial, aoMudar: atualizar });
    it.dose.addEventListener('input', () => { calcular(it); atualizar(); });
    it.qtd.addEventListener('input', () => { it.auto = false; atualizar(); });
    $('.remover', box).onclick = () => {
      itens.splice(itens.indexOf(it), 1);
      box.remove();
      if (!itens.length) adicionar();
      atualizar();
    };
    itens.push(it);
    atualizar();
    return it;
  }

  /** Mostra "saldo atual → saldo depois" em cada produto (descontando repetidos). */
  function atualizar() {
    const usado = {};
    let n = 0;
    itens.forEach((it, i) => {
      const p = it.sel.get();
      const q = parseNum(it.qtd.value);
      const dica = $('.item-dica', it.box);
      $('.item-num', it.box).textContent = 'Produto ' + (i + 1);
      $('.lbl-dose', it.box).textContent = 'Dose por ha' + (p ? ` (${p.und}/ha)` : '');
      $('.lbl-qtd', it.box).textContent = 'Quantidade total' + (p ? ` (${p.und})` : '');
      it.box.classList.remove('negativo');
      dica.className = 'dica item-dica';
      if (!p) { dica.textContent = ''; return; }
      const k = chave(p.nome);
      const antes = p.saldo - (usado[k] || 0);
      if (!(q > 0)) { dica.textContent = `Saldo atual: ${fmt(antes)} ${p.und}`; return; }
      n++;
      const repetido = usado[k] > 0;
      usado[k] = (usado[k] || 0) + q;
      const depois = antes - q;
      dica.textContent = `Saldo: ${fmt(antes)} → ${fmt(depois)} ${p.und}${repetido ? ' (produto repetido na lista)' : ''}`;
      if (depois < 0) {
        dica.className += ' aviso';
        dica.textContent += ' — ficaria negativo!';
        it.box.classList.add('negativo');
      }
    });
    $('#confirmar').textContent = n > 1 ? `Confirmar baixa de todos (${n})` : 'Confirmar baixa de todos';
  }

  $('#ha').addEventListener('input', () => { itens.forEach(calcular); atualizar(); });
  $('#adicionar').onclick = () => { const it = adicionar(); const b = $('input', it.box); if (b) b.focus(); };
  ligarSeletorModo();
  adicionar(nomeInicial || undefined);

  $('#form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = (id) => $('#' + id).value.trim();
    const linhas = [];
    for (let i = 0; i < itens.length; i++) {
      const it = itens[i];
      const p = it.sel.get();
      const q = parseNum(it.qtd.value);
      if (!p && !it.qtd.value.trim() && !it.dose.value.trim()) continue; // linha vazia: ignora
      if (!p) { toast(`Produto ${i + 1}: escolha o produto.`, { erro: true }); return; }
      if (!(q > 0)) { toast(`Produto ${i + 1} (${p.nome}): digite a dose ou a quantidade.`, { erro: true }); it.qtd.focus(); return; }
      linhas.push({ p, q, dose: parseNum(it.dose.value) });
    }
    if (!linhas.length) { toast('Adicione pelo menos um produto.', { erro: true }); return; }

    const usado = {};
    let negativos = 0;
    const resumo = linhas.map((l) => {
      const k = chave(l.p.nome);
      const antes = l.p.saldo - (usado[k] || 0);
      usado[k] = (usado[k] || 0) + l.q;
      const depois = antes - l.q;
      if (depois < 0) negativos++;
      return `<li class="${depois < 0 ? 'neg' : ''}"><span><b>${esc(l.p.nome)}</b><br>
        <small>${fmt(antes)} → ${fmt(depois)} ${esc(l.p.und)}${depois < 0 ? ' ⚠ negativo' : ''}</small></span>
        <b class="q">−${fmt(l.q)} ${esc(l.p.und)}</b></li>`;
    }).join('');
    const info = [
      'Data: ' + val('data').split('-').reverse().join('/'),
      val('talhao') && 'Talhão: ' + val('talhao'),
      val('aplicacao') && 'Aplicação: ' + val('aplicacao'),
      val('operador') && 'Operador: ' + val('operador'),
      ha() > 0 && 'Área: ' + fmt(ha()) + ' ha',
    ].filter(Boolean).map(esc).join(' · ');
    const ok = await confirmar(
      `Dar baixa de ${linhas.length} produto${linhas.length > 1 ? 's' : ''}?`,
      `<p class="dica">${info}</p><ul class="resumo-lote">${resumo}</ul>
       ${negativos ? `<p class="dica aviso">⚠ ${negativos} produto${negativos > 1 ? 's vão' : ' vai'} ficar com saldo negativo. Confira as quantidades.</p>` : ''}`,
      { ok: 'Sim, dar baixa de todos', cor: 'vermelho' });
    if (!ok) return;

    const comum = {
      data: dataDoCampo(val('data')), talhao: val('talhao'), aplicacao: val('aplicacao'), operador: val('operador'),
      ha: ha(), pulverizador: val('pulverizador'), vazao: parseNum(val('vazao')), obs: val('obs'),
    };
    gravarLS('estoque-ultima-saida', { talhao: comum.talhao, aplicacao: comum.aplicacao, operador: comum.operador, pulverizador: comum.pulverizador, ha: val('ha'), vazao: val('vazao') });
    carregando(true, 'Salvando o lote…');
    try {
      const r = await api('saidaLote', { comum, itens: linhas.map((l) => ({ produto: l.p.nome, quantidade: l.q, dose: l.dose })) });
      Object.keys(r.saldos).forEach((n) => atualizarSaldoLocal(n, r.saldos[n]));
      itens.slice().forEach((it) => it.box.remove());
      itens.length = 0;
      $('#obs').value = '';
      adicionar();
      toast(`Baixa de ${r.linhas.length} produto${r.linhas.length > 1 ? 's' : ''} registrada!`, {
        acao: () => desfazer({ itens: r.linhas }), rotulo: 'Desfazer lote',
      });
    } catch (err) {
      toast(err.message, { erro: true });
    } finally { carregando(false); }
  });
}

/* ================= DETALHE E EXCLUSÃO DE LANÇAMENTO ================= */
/** Liga o toque nos itens de uma lista de movimentações. */
function ligarMovs(ul, itens, depois) {
  ul.onclick = (e) => {
    const li = e.target.closest('[data-i]');
    if (li && itens[Number(li.dataset.i)]) detalheMov(itens[Number(li.dataset.i)], depois);
  };
  ul.onkeydown = (e) => { if (e.key === 'Enter') ul.onclick(e); };
}

function detalheMov(m, depois) {
  const ent = m.tipo === 'entrada';
  const campos = [
    ['Data', fmtData(m.data)],
    ['Quantidade', `${ent ? '+' : '−'}${fmt(m.qtd)} ${m.und || ''}`],
    ...(ent
      ? [['Fornecedor', m.fornecedor], ['Nota fiscal', m.nf], ['Preço unitário', m.preco == null ? '' : 'R$ ' + fmt(m.preco)], ['Vencimento', fmtData(m.vencimento)]]
      : [['Talhão', m.talhao], ['Aplicação', m.aplicacao], ['Operador', m.operador], ['Área (ha)', fmt(m.ha)], ['Dose por ha', fmt(m.dose)],
        ['Lote', m.loteN > 1 ? `${m.loteN} produtos lançados juntos` : '']]),
    ['Observação', m.obs],
  ].filter((c) => c[1] !== '' && c[1] != null);
  const md = modal(`<h3>${ent ? '+ Entrada' : '− Saída'} · ${esc(m.produto)}</h3>
    <dl class="ficha">${campos.map((c) => `<div><dt>${esc(c[0])}</dt><dd>${esc(c[1])}</dd></div>`).join('')}</dl>
    <button type="button" class="btn vermelho" data-a="excluir">🗑 Excluir lançamento</button>
    <button type="button" class="btn claro" data-a="fechar">Fechar</button>`);
  $('[data-a="fechar"]', md).onclick = fecharModal;
  $('[data-a="excluir"]', md).onclick = () => excluirMov(m, depois);
}

function perguntarLote(m, resumoHTML) {
  return new Promise((resolve) => {
    const md = modal(`<h3>Tem certeza que quer excluir?</h3>${resumoHTML}
      <p class="dica">Este lançamento faz parte de uma <b>baixa em lote</b> com ${m.loteN} produtos.</p>
      <button type="button" class="btn vermelho" data-r="um">Excluir só este produto</button>
      <button type="button" class="btn vermelho" data-r="lote">Excluir o lote inteiro (${m.loteN} produtos)</button>
      <button type="button" class="btn claro" data-r="">Cancelar</button>`);
    $$('[data-r]', md).forEach((b) => { b.onclick = () => { fecharModal(); resolve(b.dataset.r); }; });
  });
}

async function excluirMov(m, depois) {
  const ent = m.tipo === 'entrada';
  const resumo = `<p><b>${esc(m.produto)}</b></p>
    <p>${esc(fmtData(m.data))} · <b>${ent ? '+' : '−'}${fmt(m.qtd)} ${esc(m.und || '')}</b> (${ent ? 'entrada' : 'saída'})</p>`;
  let loteInteiro = false;
  if (m.lote && m.loteN > 1) {
    const r = await perguntarLote(m, resumo);
    if (!r) return;
    loteInteiro = r === 'lote';
  } else {
    const ok = await confirmar('Tem certeza que quer excluir?',
      resumo + '<p class="dica">O saldo do produto será recalculado. Fica um registro na aba EXCLUÍDOS da planilha.</p>',
      { ok: 'Sim, excluir', cor: 'vermelho' });
    if (!ok) return;
  }
  carregando(true, 'Excluindo…');
  try {
    const r = await api('excluir', { aba: m.aba, linha: m.linha, produto: m.produto, qtd: m.qtd, data: m.data, loteInteiro });
    Object.keys(r.saldos).forEach((n) => atualizarSaldoLocal(n, r.saldos[n]));
    toast(r.n > 1 ? `Lote excluído (${r.n} lançamentos).` : 'Lançamento excluído.');
    if (depois) depois();
  } catch (e) { toast(e.message, { erro: true }); } finally { carregando(false); }
}

/* ================= TELA: HISTÓRICO ================= */
function movHTML(m, i) {
  const ent = m.tipo === 'entrada';
  const detalhes = ent
    ? [m.fornecedor, m.nf && 'NF ' + m.nf].filter(Boolean).join(' · ')
    : [m.talhao, m.aplicacao, m.operador].filter(Boolean).join(' · ');
  return `<li class="mov ${m.tipo}" data-i="${i}" tabindex="0" role="button">
    <div class="seta">${ent ? '+' : '−'}</div>
    <div class="info">
      <div class="nome">${esc(m.produto)}</div>
      <div class="sub">${esc(fmtData(m.data))}${detalhes ? ' · ' + esc(detalhes) : ''}</div>
      ${m.obs ? `<div class="sub">${esc(m.obs)}</div>` : ''}
      ${m.loteN > 1 ? `<span class="selo-lote">Lote · ${m.loteN} produtos</span>` : ''}
    </div>
    <div class="q">${ent ? '+' : '−'}${fmt(m.qtd)} <small>${esc(m.und || '')}</small></div>
  </li>`;
}

function telaHistorico() {
  titulo('Histórico');
  const v = $('#view');
  const H = { tipo: '', busca: '', inicio: 0 };
  v.innerHTML = `
    <h1>Histórico</h1>
    <div class="busca"><input type="search" id="h-busca" placeholder="Buscar produto, talhão, fornecedor…" autocomplete="off"></div>
    <div class="chips">
      <button type="button" class="chip ativo" data-t="">Tudo</button>
      <button type="button" class="chip" data-t="entrada">+ Entradas</button>
      <button type="button" class="chip" data-t="saida">− Saídas</button>
    </div>
    <p class="dica" id="h-total"></p>
    <p class="dica">Toque num lançamento para ver os detalhes ou excluir.</p>
    <ul class="lista" id="h-lista"></ul>
    <button type="button" class="btn claro" id="h-mais" hidden>Carregar mais</button>`;

  let pedido = 0;
  const itens = [];
  ligarMovs($('#h-lista'), itens, () => buscar(false));
  async function buscar(acrescentar) {
    const meu = ++pedido;
    if (!acrescentar) { H.inicio = 0; $('#h-lista').innerHTML = '<li class="vazio">Carregando…</li>'; }
    try {
      const r = await api('historico', { tipo: H.tipo, busca: H.busca, inicio: H.inicio, limite: 40 });
      if (meu !== pedido) return;
      if (!acrescentar) itens.length = 0;
      const html = r.itens.map((m) => movHTML(m, itens.push(m) - 1)).join('');
      if (acrescentar) $('#h-lista').insertAdjacentHTML('beforeend', html);
      else $('#h-lista').innerHTML = html || '<li class="vazio">Nada encontrado.</li>';
      H.inicio += r.itens.length;
      $('#h-total').textContent = `${r.total} lançamento${r.total === 1 ? '' : 's'}`;
      $('#h-mais').hidden = H.inicio >= r.total;
    } catch (e) {
      if (meu !== pedido) return;
      $('#h-lista').innerHTML = `<li class="vazio">${esc(e.message)}</li>`;
    }
  }
  let t;
  $('#h-busca').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { H.busca = e.target.value.trim(); buscar(false); }, 400); });
  $$('[data-t]', v).forEach((b) => b.addEventListener('click', () => {
    $$('[data-t]', v).forEach((x) => x.classList.toggle('ativo', x === b));
    H.tipo = b.dataset.t; buscar(false);
  }));
  $('#h-mais').onclick = () => buscar(true);
  buscar(false);
}

/* ================= TELA: MAIS ================= */
function telaMais() {
  titulo('Mais opções');
  const planilha = S.dados && S.dados.planilha;
  $('#view').innerHTML = `
    <h1>Mais opções</h1>
    <div class="opcoes">
      <a href="#novo"><span class="ic">🆕</span>Cadastrar produto novo</a>
      <button type="button" id="exportar"><span class="ic">📊</span>Exportar para Excel</button>
      ${planilha ? `<a href="${esc(planilha)}" target="_blank" rel="noopener"><span class="ic">🗂️</span>Abrir a planilha no Google</a>` : ''}
      <button type="button" id="atualizar"><span class="ic">🔄</span>Atualizar dados agora</button>
      <a href="#config"><span class="ic">⚙️</span><span>Configurações<br><small class="dica">Este aparelho: ${esc((S.config && S.config.aparelho) || 'sem nome')}</small></span></a>
    </div>
    <p class="dica" style="margin-top:20px">${S.dados && S.dados.agora ? 'Dados atualizados em ' + esc(fmtData(S.dados.agora)) : ''}</p>`;
  $('#exportar').onclick = exportarExcel;
  $('#atualizar').onclick = async () => { if (await recarregar()) toast('Dados atualizados.'); telaMais(); };
}

function carregarScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('Não consegui baixar o gerador de Excel. Confira a internet.'));
    document.head.appendChild(s);
  });
}

async function exportarExcel() {
  carregando(true, 'Gerando arquivo do Excel…');
  try {
    if (!window.XLSX) await carregarScript(XLSX_URL);
    const d = await api('exportar');
    const dt = (iso) => (iso ? new Date(iso) : '');
    const estoque = d.produtos.map((p) => ({
      'Código': p.codigo, 'Produto': p.nome, 'Categoria': p.categoria, 'Unidade': p.und, 'Saldo': p.saldo,
      'Estoque mínimo': p.minimo == null ? '' : p.minimo, 'Situação': estaBaixo(p) ? 'ESTOQUE BAIXO' : (p.saldo <= 0 ? 'ZERADO' : 'OK'),
      'Fabricante': p.fabricante, 'Princípio ativo': p.principio,
    }));
    const entradas = d.movimentos.filter((m) => m.tipo === 'entrada').map((m) => ({
      'Data': dt(m.data), 'Produto': m.produto, 'Quantidade': m.qtd, 'Unidade': m.und, 'Fornecedor': m.fornecedor,
      'Nota fiscal': m.nf, 'Preço unitário': m.preco == null ? '' : m.preco, 'Vencimento': dt(m.vencimento), 'Obs': m.obs,
    }));
    const saidas = d.movimentos.filter((m) => m.tipo === 'saida').map((m) => ({
      'Data': dt(m.data), 'Produto': m.produto, 'Quantidade': m.qtd, 'Unidade': m.und, 'Talhão': m.talhao,
      'Aplicação': m.aplicacao, 'ha': m.ha == null ? '' : m.ha, 'Dose / ha': m.dose == null ? '' : m.dose, 'Operador': m.operador, 'Obs': m.obs,
    }));
    const wb = XLSX.utils.book_new();
    const folha = (linhas, larguras) => {
      const ws = XLSX.utils.json_to_sheet(linhas, { dateNF: 'dd/mm/yyyy hh:mm', cellDates: true });
      ws['!cols'] = larguras.map((w) => ({ wch: w }));
      return ws;
    };
    XLSX.utils.book_append_sheet(wb, folha(estoque, [8, 32, 14, 8, 10, 14, 14, 30, 30]), 'Estoque');
    XLSX.utils.book_append_sheet(wb, folha(entradas, [16, 32, 11, 8, 32, 12, 13, 14, 24]), 'Entradas');
    XLSX.utils.book_append_sheet(wb, folha(saidas, [16, 32, 11, 8, 14, 16, 8, 10, 16, 24]), 'Saídas');
    XLSX.writeFile(wb, `estoque-${hojeISO()}.xlsx`);
    toast('Arquivo do Excel gerado! Veja em Downloads.');
  } catch (e) { toast(e.message, { erro: true }); } finally { carregando(false); }
}

/* ================= TELA: PRODUTO NOVO / EDITAR ================= */
function camposProduto(p = {}) {
  const L = listas();
  const unds = [...new Set([...(L.unidades || ['KG', 'LT']), p.und].filter(Boolean))];
  const cats = [...new Set([...(L.categorias || []), p.categoria].filter(Boolean))];
  return `
    <div class="duas">
      <div><label for="p-und">Unidade</label><select id="p-und">${unds.map((u) => `<option ${u === p.und ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select></div>
      <div><label for="p-codigo">Código <span class="opc">(opcional)</span></label><input id="p-codigo" value="${esc(p.codigo || '')}" placeholder="automático" autocomplete="off"></div>
    </div>
    <label for="p-categoria">Categoria</label>
    <select id="p-categoria"><option value="">—</option>${cats.map((c) => `<option ${c === p.categoria ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <label for="p-minimo">Estoque mínimo <span class="opc">(para o alerta)</span></label>
    <input id="p-minimo" inputmode="decimal" value="${esc(p.minimo == null ? '' : fmt(p.minimo))}" placeholder="Ex.: 50">
    <label for="p-fabricante">Fabricante <span class="opc">(opcional)</span></label>
    <input id="p-fabricante" value="${esc(p.fabricante || '')}" autocomplete="off">
    <label for="p-principio">Princípio ativo / composição <span class="opc">(opcional)</span></label>
    <input id="p-principio" value="${esc(p.principio || '')}" autocomplete="off">`;
}

function lerCamposProduto() {
  const m = $('#p-minimo').value.trim();
  const minimo = m === '' ? '' : parseNum(m);
  if (minimo == null) throw new Error('Estoque mínimo inválido.');
  return {
    und: $('#p-und').value, codigo: $('#p-codigo').value.trim(), categoria: $('#p-categoria').value,
    minimo, fabricante: $('#p-fabricante').value.trim(), principio: $('#p-principio').value.trim(),
  };
}

function telaNovoProduto() {
  titulo('Produto novo');
  $('#view').innerHTML = `
    <a class="voltar" href="#mais">‹ Voltar</a>
    <h1>Cadastrar produto novo</h1>
    <form id="form" novalidate>
      <label for="p-nome">Nome do produto</label>
      <input id="p-nome" autocomplete="off" style="text-transform:uppercase" placeholder="Ex.: GLIFOSATO 480">
      ${camposProduto({ und: 'LT' })}
      <label for="p-saldo">Quantidade que já tem em estoque <span class="opc">(opcional)</span></label>
      <input id="p-saldo" inputmode="decimal" placeholder="0">
      <label>Foto <span class="opc">(opcional)</span></label>
      <input id="p-foto" type="file" accept="image/*">
      <button type="submit" class="btn grande">Cadastrar produto</button>
    </form>`;
  $('#form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const nome = $('#p-nome').value.trim();
      if (!nome) throw new Error('Digite o nome do produto.');
      if (acharProduto(nome)) throw new Error('Já existe um produto com esse nome.');
      const saldoInicial = parseNum($('#p-saldo').value) || 0;
      const dados = { nome, saldoInicial, ...lerCamposProduto() };
      carregando(true, 'Cadastrando…');
      const r = await api('produtoNovo', dados);
      const arq = $('#p-foto').files[0];
      if (arq) {
        carregando(true, 'Enviando foto…');
        try { await api('foto', { nome: r.nome, imagem: await reduzirFoto(arq) }); } catch (err) { toast('Produto salvo, mas a foto falhou: ' + err.message, { erro: true }); }
      }
      await recarregar({ silencioso: true });
      toast('Produto cadastrado!');
      ir('#produto/' + enc(r.nome));
    } catch (err) { toast(err.message, { erro: true }); } finally { carregando(false); }
  });
}

function telaEditar(nome) {
  const p = acharProduto(nome);
  if (!p) { $('#view').innerHTML = '<p class="vazio">Produto não encontrado.</p>'; return; }
  titulo('Editar produto');
  $('#view').innerHTML = `
    <a class="voltar" href="#produto/${enc(p.nome)}">‹ Voltar</a>
    <h1>${esc(p.nome)}</h1>
    <p class="dica">O nome não pode ser trocado pelo app (ele liga o produto ao histórico). Para renomear, mude na planilha em todas as abas.</p>
    <form id="form" novalidate>
      ${camposProduto(p)}
      <button type="submit" class="btn grande">Salvar</button>
    </form>`;
  $('#form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const d = lerCamposProduto();
      carregando(true, 'Salvando…');
      await api('editarProduto', { nome: p.nome, ...d });
      Object.assign(p, d, { minimo: d.minimo === '' ? null : d.minimo, codigo: d.codigo || p.codigo });
      gravarLS('estoque-cache', S.dados);
      toast('Alterações salvas.');
      ir('#produto/' + enc(p.nome));
    } catch (err) { toast(err.message, { erro: true }); } finally { carregando(false); }
  });
}

/* ================= TELA: CONFIGURAÇÕES ================= */
function telaConfig() {
  titulo('Configurações');
  const c = S.config || {};
  const real = c.api && c.api !== 'demo';
  $('#view').innerHTML = `
    ${S.config ? '<a class="voltar" href="#mais">‹ Voltar</a>' : ''}
    <h1>${S.config ? 'Configurações' : 'Bem-vindo! 👋'}</h1>
    ${S.config ? '' : '<p>Para começar, cole o endereço do seu Google Apps Script e a senha que você escolheu. O passo a passo explica onde achar.</p>'}
    <form id="form" novalidate>
      <label for="c-api">Endereço do App da Web (Google)</label>
      <input id="c-api" value="${esc(real ? c.api : '')}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off" inputmode="url">
      <label for="c-senha">Senha do app</label>
      <input id="c-senha" type="password" value="${esc(real ? c.senha : '')}" autocomplete="current-password">
      <label for="c-aparelho">Nome deste aparelho</label>
      <input id="c-aparelho" value="${esc(c.aparelho || '')}" placeholder="Ex.: Celular do escritório" autocomplete="off" maxlength="40">
      <p class="dica">Aparece na aba EXCLUÍDOS da planilha, para saber de qual aparelho veio cada exclusão.</p>
      <button type="submit" class="btn grande">${S.config ? 'Salvar' : 'Conectar'}</button>
    </form>
    <h2>Só quer ver como funciona?</h2>
    <button type="button" class="btn claro" id="c-demo">Experimentar com dados de exemplo</button>
    ${c.api === 'demo' ? '<button type="button" class="btn claro" id="c-zerar">Recomeçar os dados de exemplo</button>' : ''}`;

  $('#form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const apiUrl = $('#c-api').value.trim();
    const senha = $('#c-senha').value;
    if (!/^https:\/\/script\.google(usercontent)?\.com\/.+/.test(apiUrl)) { toast('O endereço deve começar com https://script.google.com/', { erro: true }); return; }
    if (!senha) { toast('Digite a senha.', { erro: true }); return; }
    const antes = S.config;
    S.config = { api: apiUrl, senha, aparelho: $('#c-aparelho').value.trim() };
    if (await recarregar()) {
      gravarLS('estoque-config', S.config);
      toast('Conectado! ' + produtos().length + ' produtos carregados.');
      ir('#estoque');
    } else {
      S.config = antes;
    }
  });
  $('#c-demo').onclick = async () => {
    S.config = { api: 'demo', senha: '', aparelho: $('#c-aparelho').value.trim() };
    gravarLS('estoque-config', S.config);
    await recarregar();
    ir('#estoque');
  };
  const z = $('#c-zerar');
  if (z) z.onclick = async () => { Demo.zerar(); await recarregar(); toast('Dados de exemplo recomeçados.'); };
}

/** Pergunta uma vez o nome do aparelho (para quem já usava o app antes desse campo existir). */
function perguntarAparelho() {
  const md = modal(`<h3>Qual o nome deste aparelho?</h3>
    <p class="dica">Ele aparece na aba EXCLUÍDOS da planilha, para saber de qual aparelho veio cada exclusão. Dá para mudar depois em Mais → Configurações.</p>
    <input id="m-aparelho" placeholder="Ex.: Celular do escritório" maxlength="40" autocomplete="off">
    <button type="button" class="btn grande" data-r="1">Salvar</button>
    <button type="button" class="btn claro" data-r="0">Agora não</button>`);
  const inp = $('#m-aparelho', md);
  setTimeout(() => inp.focus(), 50);
  $$('[data-r]', md).forEach((b) => {
    b.onclick = () => {
      S.config.aparelho = b.dataset.r === '1' ? inp.value.trim() : '';
      gravarLS('estoque-config', S.config);
      fecharModal();
      if (S.config.aparelho) toast('Nome do aparelho salvo.');
    };
  });
}

/* ================= INÍCIO ================= */
window.addEventListener('hashchange', rotear);
window.addEventListener('online', () => recarregar({ silencioso: true }).then(() => { if (/^#?(estoque)?$/.test(location.hash)) rotear(); }));
document.addEventListener('visibilitychange', () => {
  // ao voltar para o app, busca dados novos (ex.: lançados pelo computador)
  if (document.visibilityState === 'visible' && S.config && /^#?(estoque)?$/.test(location.hash)) {
    recarregar({ silencioso: true }).then((ok) => {
      if (!ok || !/^#?(estoque)?$/.test(location.hash)) return;
      if ($('#lista')) desenharLista(); else rotear();
    });
  }
});

(async function iniciar() {
  atualizarStatus();
  rotear();
  if (S.config) {
    const tinha = !!S.dados;
    const ok = await recarregar({ silencioso: tinha });
    // redesenha só telas que mostram saldos, sem apagar formulário em andamento
    if (ok && $('#modal').hidden && /^#?(estoque|produto\/.*)?$/.test(location.hash)) rotear();
    if (S.config.aparelho === undefined && $('#modal').hidden) perguntarAparelho();
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* sem modo offline */ });
  }
})();
