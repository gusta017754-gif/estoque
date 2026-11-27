/* Modo demonstração: imita o Google com dados de exemplo guardados só neste aparelho. */
'use strict';
const Demo = (() => {
  const K = 'estoque-demo';
  const chave = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toUpperCase();
  const dia = (n, h = 0) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, h ? 15 : 0, 0, 0); return d.toISOString(); };

  function base() {
    let id = 1;
    const e = (n, produto, qtd, fornecedor) => ({ id: id++, data: dia(n), produto, qtd, fornecedor, nf: String(1000 + id), preco: null, obs: '' });
    const s = (n, produto, qtd, talhao, aplicacao) => ({ id: id++, data: dia(n, 9), produto, qtd, talhao, aplicacao, operador: 'JOÃO', ha: null, dose: null, obs: '' });
    return {
      produtos: [
        { codigo: 'P0001', nome: 'HERBICIDA EXEMPLO', categoria: 'HERBICIDA', und: 'LT', fabricante: 'FABRICANTE A', principio: 'GLIFOSATO 480 g/L', minimo: 100, foto: '' },
        { codigo: 'P0002', nome: 'FUNGICIDA EXEMPLO', categoria: 'FUNGICIDA', und: 'LT', fabricante: 'FABRICANTE B', principio: 'AZOXISTROBINA 20%', minimo: 20, foto: '' },
        { codigo: 'P0003', nome: 'INSETICIDA EXEMPLO', categoria: 'INSETICIDA', und: 'KG', fabricante: 'FABRICANTE C', principio: 'ACETAMIPRIDO 20%', minimo: 10, foto: '' },
        { codigo: 'P0004', nome: 'ADJUVANTE EXEMPLO', categoria: 'ADJUVANTE', und: 'LT', fabricante: 'FABRICANTE D', principio: 'ÓLEO MINERAL', minimo: null, foto: '' },
        { codigo: 'P0005', nome: 'UREIA EXEMPLO', categoria: 'FERTILIZANTE', und: 'KG', fabricante: 'FABRICANTE E', principio: 'N 45%', minimo: 500, foto: '' },
        { codigo: 'P0006', nome: 'BORO EXEMPLO', categoria: 'NUTRIÇÃO', und: 'KG', fabricante: '', principio: 'B 20%', minimo: null, foto: '' },
      ],
      entradas: [
        e(30, 'HERBICIDA EXEMPLO', 400, 'FORNECEDOR 1'), e(28, 'FUNGICIDA EXEMPLO', 60, 'FORNECEDOR 2'),
        e(25, 'INSETICIDA EXEMPLO', 25, 'FORNECEDOR 1'), e(20, 'ADJUVANTE EXEMPLO', 100, 'FORNECEDOR 3'),
        e(15, 'UREIA EXEMPLO', 1000, 'FORNECEDOR 2'),
      ],
      saidas: [
        s(10, 'HERBICIDA EXEMPLO', 280, 'PIVÔ 1', 'DESSECAÇÃO'), s(10, 'ADJUVANTE EXEMPLO', 35, 'PIVÔ 1', 'DESSECAÇÃO'),
        s(6, 'FUNGICIDA EXEMPLO', 45, 'PIVÔ 2', 'FUNGICIDA'), s(3, 'UREIA EXEMPLO', 350, 'PIVÔ 3', 'COBERTURA'),
        s(1, 'INSETICIDA EXEMPLO', 8, 'PIVÔ 2', 'INSETICIDA'),
      ],
      listas: {
        talhoes: ['PIVÔ 1', 'PIVÔ 2', 'PIVÔ 3', 'CORREDOR'],
        fornecedores: ['FORNECEDOR 1', 'FORNECEDOR 2', 'FORNECEDOR 3'],
        categorias: ['ADJUVANTE', 'FERTILIZANTE', 'FUNGICIDA', 'HERBICIDA', 'INSETICIDA', 'NUTRIÇÃO'],
        unidades: ['KG', 'LT', 'TD'],
      },
      proximoId: id,
    };
  }

  let db = null;
  function abrir() {
    if (db) return db;
    try { db = JSON.parse(localStorage.getItem(K) || 'null'); } catch (e) { db = null; }
    return (db = db || base());
  }
  function salvar() { try { localStorage.setItem(K, JSON.stringify(db)); } catch (e) { /* cheio */ } }

  function saldos() {
    const s = {};
    db.entradas.forEach((m) => { s[chave(m.produto)] = (s[chave(m.produto)] || 0) + m.qtd; });
    db.saidas.forEach((m) => { s[chave(m.produto)] = (s[chave(m.produto)] || 0) - m.qtd; });
    return s;
  }
  function produtos() { const s = saldos(); return db.produtos.map((p) => ({ ...p, saldo: Math.round((s[chave(p.nome)] || 0) * 10000) / 10000 })); }
  function achar(nome) {
    const p = db.produtos.find((x) => chave(x.nome) === chave(nome));
    if (!p) throw new Error('Produto não encontrado: ' + nome);
    return p;
  }
  function movimentos() {
    const und = {}; db.produtos.forEach((p) => { und[chave(p.nome)] = p.und; });
    return [
      ...db.entradas.map((m) => ({ ...m, tipo: 'entrada', aba: 'ENTRADAS', linha: m.id, und: und[chave(m.produto)] || '' })),
      ...db.saidas.map((m) => ({ ...m, tipo: 'saida', aba: 'SAÍDAS', linha: m.id, und: und[chave(m.produto)] || '' })),
    ].sort((a, b) => (a.data !== b.data ? (a.data < b.data ? 1 : -1) : b.linha - a.linha));
  }
  function distintos(campo) { return [...new Set(db.saidas.map((m) => m[campo]).filter(Boolean))].sort(); }

  const acoes = {
    carregar: () => ({
      produtos: produtos(),
      listas: { ...db.listas, aplicacoes: distintos('aplicacao'), operadores: distintos('operador'), pulverizadores: distintos('pulverizador') },
      planilha: '', agora: new Date().toISOString(),
    }),
    historico: (d) => {
      let m = movimentos();
      if (d.tipo) m = m.filter((x) => x.tipo === d.tipo);
      if (d.produto) m = m.filter((x) => chave(x.produto) === chave(d.produto));
      if (d.busca) m = m.filter((x) => chave([x.produto, x.talhao, x.fornecedor, x.operador, x.aplicacao, x.obs].join(' ')).includes(chave(d.busca)));
      const i = d.inicio || 0;
      return { total: m.length, itens: m.slice(i, i + (d.limite || 50)) };
    },
    exportar: () => ({ produtos: produtos(), movimentos: movimentos() }),
    entrada: (d) => lancar('entrada', d),
    saida: (d) => lancar('saida', d),
    desfazer: (d) => {
      const lista = d.aba === 'ENTRADAS' ? db.entradas : db.saidas;
      const i = lista.findIndex((m) => m.id === Number(d.linha));
      if (i < 0) throw new Error('Lançamento não encontrado.');
      lista.splice(i, 1);
      return { produto: d.produto, saldo: saldos()[chave(d.produto)] || 0 };
    },
    produtoNovo: (d) => {
      const nome = String(d.nome || '').replace(/\s+/g, ' ').trim().toUpperCase();
      if (!nome) throw new Error('Digite o nome do produto.');
      if (db.produtos.some((p) => chave(p.nome) === nome)) throw new Error('Já existe um produto com esse nome.');
      const maior = Math.max(0, ...db.produtos.map((p) => Number((/^P(\d+)$/.exec(p.codigo) || [0, 0])[1])));
      const codigo = d.codigo || 'P' + String(maior + 1).padStart(4, '0');
      db.produtos.push({ codigo, nome, categoria: d.categoria || '', und: (d.und || '').toUpperCase(), fabricante: d.fabricante || '', principio: d.principio || '', minimo: d.minimo ?? null, foto: '' });
      if (d.saldoInicial > 0) lancar('entrada', { produto: nome, quantidade: d.saldoInicial, fornecedor: 'SALDO INICIAL', obs: 'Cadastrado pelo app' });
      return { codigo, nome };
    },
    editarProduto: (d) => {
      const p = achar(d.nome);
      ['categoria', 'und', 'fabricante', 'principio', 'minimo', 'codigo'].forEach((k) => { if (d[k] !== undefined) p[k] = d[k]; });
      return { nome: p.nome };
    },
    foto: (d) => { const p = achar(d.nome); p.foto = d.imagem; return { foto: d.imagem }; },
  };

  function lancar(tipo, d) {
    const p = achar(d.produto);
    const qtd = Number(d.quantidade);
    if (!(qtd > 0)) throw new Error('Digite uma quantidade maior que zero.');
    const m = { id: db.proximoId++, data: d.data || new Date().toISOString(), produto: p.nome, qtd, obs: d.obs || '' };
    if (tipo === 'entrada') db.entradas.push({ ...m, fornecedor: d.fornecedor || '', nf: d.nf || '', preco: d.preco ?? null, vencimento: d.vencimento || '' });
    else db.saidas.push({ ...m, talhao: d.talhao || '', aplicacao: d.aplicacao || '', operador: d.operador || '', pulverizador: d.pulverizador || '', ha: d.ha ?? null, dose: d.dose ?? null });
    return { aba: tipo === 'entrada' ? 'ENTRADAS' : 'SAÍDAS', linha: m.id, produto: p.nome, qtd, saldo: saldos()[chave(p.nome)] || 0 };
  }

  return {
    async chamar(acao, dados) {
      abrir();
      await new Promise((r) => setTimeout(r, 200));
      if (!acoes[acao]) throw new Error('Ação desconhecida: ' + acao);
      const r = acoes[acao](dados || {});
      salvar();
      return JSON.parse(JSON.stringify(r));
    },
    zerar() { db = base(); salvar(); },
  };
})();
