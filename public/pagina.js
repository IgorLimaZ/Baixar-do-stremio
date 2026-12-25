import {
    DADOS, DOMINIO_PUBLICO, IDIOMAS, LEGENDAS, daParaMedir, darNome, descreverVersao, enderecoDeAddon, enderecoWeb, episodioDe, escolherLegenda,
    explicarRecusadas, faltaNaFicha, fichaDoArquivo, lerRota, linksDoAddon, listarLegendas, montarVideo, motivoParaNaoBaixar,
    objetosDe, prepararLegenda, recurso, textoDe,
} from './nucleo.js';

const PROPRIO = 'online.baixar-com-legenda'; // o id que está no manifesto, em api/addon.js
const DE_INICIO = 15; // versões à vista por addon
const POR_VEZ = 4; // links medidos ao mesmo tempo

const ANTES = 'Deixe o Stremio aberto até terminar. Se abrir uma aba em branco, espere: ela some sozinha.';
const PEDINDO = 'Pedindo o vídeo ao Stremio…';
const COMECOU = 'O vídeo está nos downloads do navegador. Deixe o Stremio aberto até terminar.';
const PROCURANDO = 'O Stremio está procurando quem tem o arquivo. Pode levar um minuto; se passar disso, feche a aba em branco e escolha outra versão.';
const ESPERANDO = 'O servidor do vídeo está demorando para responder. Se não começar, feche a aba em branco e escolha outra versão.';
const SEM_TORRENT = 'O Stremio não entregou o vídeo. Veja se ele está aberto neste aparelho e tente de novo. Se já estiver, escolha outra versão.';
const SEM_DIRETO = 'O Stremio não conseguiu pegar este vídeo. Veja se ele está aberto neste aparelho. Se já estiver, escolha outra versão ou abra o vídeo no navegador.';

const $ = (id) => document.getElementById(id);
const escrever = (el, texto) => { if (el.textContent !== texto) el.textContent = texto; };
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
function criar(tag, texto, classe) {
    const el = document.createElement(tag);
    if (texto) el.textContent = texto;
    if (classe) el.className = classe;
    return el;
}
// Nomes de arquivo quebram de linha depois de um ponto ou traço, não no meio de uma palavra.
function criarQuebravel(tag, texto) {
    const el = criar(tag);
    for (const trecho of texto.split(/([._-]+)/)) {
        el.append(trecho);
        if (/^[._-]/.test(trecho)) el.append(criar('wbr'));
    }
    return el;
}
function botao(texto, aoClicar) {
    const b = criar('button', texto, 'discreto');
    b.type = 'button';
    b.addEventListener('click', aoClicar);
    return b;
}

/* ---- memória deste navegador: conveniência, a página funciona sem ela ---- */
function lembrar(chave) {
    try { return JSON.parse(localStorage.getItem(`baixar.${chave}`)); } catch (e) { return null; }
}
function guardar(chave, valor) {
    try { localStorage.setItem(`baixar.${chave}`, JSON.stringify(valor)); } catch (e) { /* navegação privada */ }
}
function fontesGuardadas() {
    return (Array.isArray(lembrar('fontes')) ? lembrar('fontes') : []).filter((f) => textoDe(f));
}

/* ---- rede ---- */
async function ler(url, como = 'json', opcoes = {}) {
    const controle = new AbortController();
    const relogio = setTimeout(() => controle.abort(), 20000);
    try {
        const r = await fetch(url, { signal: controle.signal, ...opcoes });
        if (!r.ok) throw new Error(`resposta ${r.status}`);
        return await r[como]();
    } finally {
        clearTimeout(relogio);
    }
}

// O que cada addon é e o que oferece, segundo o manifesto dele.
const conhecidos = new Map();
function conhecer(url) {
    if (!conhecidos.has(url)) {
        const pedido = ler(url).then((m) => {
            const recursos = (Array.isArray(m.resources) ? m.resources : []).map((r) => (r && r.name) || r);
            return { id: m.id, nome: textoDe(m.name) || new URL(url).host, videos: recursos.includes('stream'), legendas: recursos.includes('subtitles') };
        });
        pedido.catch(() => conhecidos.delete(url)); // da próxima vez, tenta de novo
        conhecidos.set(url, pedido);
    }
    return conhecidos.get(url);
}

/* ---- tamanho dos links diretos, quando o addon não informa ---- */
const medidas = new Map(); // endereço do vídeo → promessa de { tamanho, extensao }
const naFila = [];
let medindo = 0;

async function naVez(tarefa) {
    if (medindo >= POR_VEZ) await new Promise((ok) => naFila.push(ok));
    medindo += 1;
    try {
        return await tarefa();
    } finally {
        medindo -= 1;
        if (naFila.length) naFila.shift()();
    }
}

async function perguntarTamanho(stream) {
    const { url } = stream;
    const { request } = (stream.behaviorHints || {}).proxyHeaders || {};
    const pedido = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, cabecalhos: request }) };
    const medida = await ler('/api/medir', 'json', pedido).catch(() => ({}));
    if (medida.tamanho || !/^https:/i.test(url)) return medida;
    // Alguns links só valem para o aparelho que os pediu. Tenta daqui, se o site do vídeo deixar.
    const r = await fetch(url, { method: 'HEAD' }).catch(() => null);
    const bytes = r && r.ok ? Number(r.headers.get('content-length')) : 0;
    return { ...medida, tamanho: bytes > 1e6 ? bytes : null };
}

function medir(stream) {
    if (!medidas.has(stream.url)) medidas.set(stream.url, naVez(() => perguntarTamanho(stream)));
    return medidas.get(stream.url);
}

/* ------------------------------------------------- addons da pessoa -- */

let fontes = [];
let endereco = location.origin;
let visita = null; // o título aberto, quando a página está em modo de baixar

function mostrarFontes() {
    $('fontes').replaceChildren(...fontes.map((url) => {
        const li = criar('li');
        const nome = criar('span', new URL(url).host);
        const remover = botao('Remover', () => {
            fontes = fontes.filter((f) => f !== url);
            guardar('fontes', fontes);
            mostrarFontes();
        });
        conhecer(url).then((info) => {
            escrever(nome, info.nome);
            remover.setAttribute('aria-label', `Remover ${info.nome}`);
        }, () => {});
        li.append(nome, remover);
        return li;
    }));
    const { https, stremio } = linksDoAddon(endereco, fontes);
    escrever($('link'), https);
    $('instalar').href = stremio;
    $('aviso-chave').hidden = !fontes.length;
}

$('form-fonte').addEventListener('submit', async (e) => {
    e.preventDefault();
    const resposta = $('resposta-fonte');
    const responder = (texto, classe = '') => { resposta.className = `resposta ${classe}`; resposta.textContent = texto; };
    responder('Abrindo o addon…');
    $('adicionar').disabled = true;
    try {
        const url = enderecoDeAddon($('fonte').value);
        const info = await conhecer(url).catch(() => { throw new Error('Esse addon não respondeu. Confira se o link veio inteiro.'); });
        if (info.id === PROPRIO) throw new Error('Esse é o próprio Baixar. Cole o link do addon de onde vêm seus vídeos.');
        if (!info.videos && !info.legendas) throw new Error(`${info.nome} não oferece vídeos nem legendas.`);
        const nova = !fontes.includes(url);
        if (nova) fontes = [...fontes, url];
        guardar('fontes', fontes);
        mostrarFontes();
        $('fonte').value = '';
        responder(`${info.nome} adicionado.`);
        if (visita && nova) visita.adicionar(url);
    } catch (erro) {
        responder(erro.message, 'erro');
    }
    $('adicionar').disabled = false;
});

$('copiar').addEventListener('click', async () => {
    try {
        await navigator.clipboard.writeText($('link').textContent);
        escrever($('copiar'), 'Copiado');
        setTimeout(() => escrever($('copiar'), 'Copiar link'), 2000);
    } catch (e) {
        getSelection().selectAllChildren($('link')); // sem permissão para copiar: deixa selecionado
    }
});

/* ------------------------------------------------------ baixar título -- */

function abrirTitulo({ tipo, id, fontes: doLink }) {
    const episodio = episodioDe(id);
    const consultadas = new Set();
    const grupos = []; // um por addon, na ordem da lista: { url, nome, aba, caixa, versoes, escolhida, recusadas }
    const todos = criarAba('Todos', null);
    const buscasDeLegenda = new Map();
    let filtro = null; // o addon escolhido na fileira; sem ele, aparecem todos
    let pendentes = 0;
    let meta = null;
    let versao = null; // a escolhida: { stream, grupo, linha, marca, corpo, medida, medindo }
    let video = null; // { href, arquivo, base, alternativa }
    let legendas = null; // as da versão escolhida: { lista, posicao, arquivo, listagem }
    let tentativa = 0; // cada toque em baixar
    const legendasSalvas = new Set();
    const versaoDaLinha = new WeakMap();

    const atual = () => visita === esta;
    const nomeDaVersao = ({ stream }) => textoDe((stream.behaviorHints || {}).filename) || descreverVersao(stream).texto.split('\n')[0];

    /* ---- o que é ---- */
    async function identificar() {
        const serie = episodio ? episodio.serie : id;
        if (/^tt\d+$/.test(serie)) meta = await ler(recurso(DADOS, 'meta', episodio ? 'series' : tipo, serie)).then((r) => r.meta, () => null);
        if (!atual()) return;
        const { titulo, detalhe } = darNome(id, meta);
        const conhecido = Boolean(meta && textoDe(meta.name));
        escrever($('titulo'), conhecido ? titulo : 'Baixar vídeo');
        escrever($('detalhe'), detalhe);
        document.title = conhecido ? `Baixar ${titulo}` : 'Baixar vídeo';
        const fundo = conhecido && enderecoWeb(meta.background);
        if (fundo) $('tela').style.setProperty('--fundo', `url(${JSON.stringify(fundo.href)})`);
        if (versao) montar();
    }

    /* ---- fileira de addons, como no Stremio ---- */
    function criarAba(texto, grupo) {
        const aba = criar('button', texto);
        aba.type = 'button';
        aba.setAttribute('aria-pressed', 'false');
        aba.addEventListener('click', () => abrirAba(grupo));
        return aba;
    }

    function abrirAba(grupo) {
        filtrar(grupo);
        // Se a lista estava rolada, volta ao começo dela, logo abaixo da fileira.
        const coberto = $('addons').getBoundingClientRect().bottom - $('versoes').getBoundingClientRect().top;
        if (coberto > 0) scrollBy(0, -coberto);
    }

    // Deixa à vista só as versões de um addon, ou as de todos.
    function filtrar(grupo) {
        filtro = grupo;
        $('versoes').classList.toggle('de-um', Boolean(grupo));
        for (const g of grupos) g.caixa.hidden = Boolean(grupo) && g !== grupo;
        for (const aba of $('addons').children) aba.setAttribute('aria-pressed', String(aba === (grupo ? grupo.aba : todos)));

        const [fileira, aba] = [$('addons'), grupo ? grupo.aba : todos];
        fileira.scrollTo({ left: aba.offsetLeft - (fileira.clientWidth - aba.offsetWidth) / 2 });

        // O botão de baixar fala sempre de uma versão que está à vista.
        if (grupo && grupo.versoes.length && !grupo.versoes.includes(versao)) marcar(grupo.escolhida || grupo.versoes[0]);
        $('barra').hidden = !versao || Boolean(grupo && !grupo.versoes.length);
        atualizar();
    }

    /* ---- versões ---- */
    function atualizar() {
        const achou = grupos.some((g) => g.versoes.length);
        const minhas = [...consultadas].filter((f) => f !== DOMINIO_PUBLICO);
        let texto = '';
        if (!achou) {
            if (!minhas.length) texto = 'Falta dizer de onde vêm seus vídeos.';
            else if (pendentes) texto = 'Procurando nos seus addons…';
            else if (!$('versoes').querySelector('.falha')) texto = 'Nenhuma versão encontrada nos seus addons.';
        }
        escrever($('procura'), texto);
        $('titulo-versoes').hidden = !achou;
        escrever($('titulo-fontes'), minhas.length ? 'Faltou algum addon?' : 'Adicione o addon que você usa para assistir');
        escrever($('recusadas'), explicarRecusadas((filtro ? [filtro] : grupos).flatMap((g) => g.recusadas)));
        $('addons').hidden = !achou || grupos.filter((g) => !g.aba.hidden).length < 2;
    }

    // Nome e texto iguais aos do Stremio; embaixo, o que ajuda a escolher: resolução, tamanho e extensão.
    function pintarVersao(v) {
        const { nome, texto } = descreverVersao(v.stream, v.grupo.nome);
        const dados = fichaDoArquivo(v.stream, v.medida);
        const ficha = criar('span', '', 'ficha');
        for (const campo of ['resolucao', 'tamanho', 'extensao']) if (dados[campo]) ficha.append(criar('b', dados[campo], campo));
        const falta = v.medindo ? 'medindo o tamanho…' : faltaNaFicha(dados, v.stream);
        if (falta) ficha.append(criar('span', falta, 'falta'));
        v.corpo.replaceChildren(criar('b', nome, 'nome'), ...(texto ? [criarQuebravel('small', texto)] : []), ficha);
    }

    function criarVersao(stream, grupo) {
        const v = { stream, grupo, linha: criar('li'), marca: criar('input'), corpo: criar('span', '', 'corpo'), medida: null, medindo: false };
        const rotulo = criar('label');
        v.marca.type = 'radio';
        v.marca.name = 'versao';
        v.marca.addEventListener('change', () => escolher(v));
        rotulo.append(v.marca, v.corpo);
        v.linha.append(rotulo);
        versaoDaLinha.set(v.linha, v);
        pintarVersao(v);
        return v;
    }

    function marcar(v) {
        v.marca.checked = true;
        escolher(v);
    }

    // Mede só o que está à vista, para não perguntar por uma lista inteira que ninguém vai ler.
    const aVista = new IntersectionObserver((linhas) => {
        for (const { isIntersecting, target } of linhas) {
            if (!isIntersecting) continue;
            aVista.unobserve(target);
            medirVersao(versaoDaLinha.get(target));
        }
    });

    async function medirVersao(v) {
        v.medindo = true;
        pintarVersao(v);
        v.medida = await medir(v.stream);
        v.medindo = false;
        if (!atual()) return;
        pintarVersao(v);
        if (v === versao) montar();
    }

    async function consultar(grupo) {
        const { url, aba, caixa } = grupo;
        pendentes += 1;
        caixa.replaceChildren();
        atualizar();
        const [manifesto, resposta] = await Promise.allSettled([conhecer(url), ler(recurso(url, 'stream', tipo, id))]);
        if (!atual()) return;
        pendentes -= 1;
        const info = manifesto.value;
        if (info) grupo.nome = info.nome;
        if (resposta.status === 'fulfilled') {
            const streams = objetosDe((resposta.value || {}).streams);
            const boas = streams.filter((s) => !motivoParaNaoBaixar(s));
            if (url !== DOMINIO_PUBLICO) grupo.recusadas = streams.filter(motivoParaNaoBaixar);
            if (boas.length) mostrarVersoes(grupo, boas);
            escrever(aba, grupo.nome);
            aba.hidden = !boas.length && !grupo.recusadas.length;
        } else if (url !== DOMINIO_PUBLICO && (!info || info.videos)) {
            const aviso = criar('p', `${grupo.nome} não respondeu. `, 'falha');
            aviso.append(botao('Tentar de novo', () => consultar(grupo)));
            caixa.append(aviso);
        }
        atualizar();
    }

    function mostrarVersoes(grupo, streams) {
        const ul = criar('ul');
        grupo.versoes = streams.map((s) => criarVersao(s, grupo));
        ul.append(...grupo.versoes.map((v) => v.linha));
        for (const v of grupo.versoes) if (daParaMedir(v.stream)) aVista.observe(v.linha);
        const resto = grupo.versoes.slice(DE_INICIO);
        resto.forEach((v) => { v.linha.hidden = true; });
        grupo.caixa.append(criar('h3', grupo.nome), ul);
        if (resto.length) {
            const mais = botao(`Mostrar mais ${resto.length}`, () => {
                resto.forEach((v) => { v.linha.hidden = false; });
                mais.remove();
                resto[0].marca.focus();
            });
            grupo.caixa.append(mais);
        }
        if (!versao) marcar(grupo.versoes[0]);
    }

    async function incluir(url) {
        if (consultadas.has(url)) return;
        consultadas.add(url);
        buscasDeLegenda.clear();
        const grupo = { url, nome: new URL(url).host, caixa: criar('div'), versoes: [], escolhida: null, recusadas: [] };
        grupo.aba = criarAba('', grupo);
        grupo.aba.hidden = true; // até o addon responder
        grupos.push(grupo);
        $('addons').append(grupo.aba);
        $('versoes').append(grupo.caixa);
        if (versao) procurarLegendas();
        await consultar(grupo);
        return grupo;
    }

    // Quem adiciona um addon por aqui quer ver o que ele trouxe.
    async function adicionar(url) {
        filtrar(null); // se ele não responder, o aviso fica à vista
        const grupo = await incluir(url);
        if (atual() && grupo && !grupo.aba.hidden && !$('addons').hidden) abrirAba(grupo);
    }

    function escolher(v) {
        versao = v;
        v.grupo.escolhida = v;
        tentativa += 1; // os avisos do pedido anterior não são mais sobre a versão escolhida
        $('barra').hidden = false;
        avisar(ANTES);
        $('ajuda').hidden = true;
        montar();
        procurarLegendas();
    }

    function montar() {
        const { titulo, base } = darNome(id, meta, nomeDaVersao(versao));
        video = montarVideo(versao.stream, base, episodio, versao.medida);
        $('baixar').href = video.href;
        $('outro-caminho').hidden = !video.alternativa;
        $('alternativa').href = video.alternativa;
        escrever($('arquivo'), video.arquivo || titulo); // num torrent sem nome informado, só o Stremio sabe
        escrever($('tamanho'), fichaDoArquivo(versao.stream, versao.medida).tamanho);
    }

    function avisar(texto, erro) {
        $('andamento').className = erro ? 'erro' : 'apoio';
        escrever($('andamento'), texto);
    }

    /* ---- o pedido do vídeo ---- */

    // A página não consegue ler a resposta do Stremio, mas vê o que acontece com a aba que abriu:
    // o navegador a fecha quando o download começa; se outra coisa aparecer nela, não era um download.
    function olhar(aba) {
        if (aba.closed) return 'baixando';
        try {
            return aba.location.href === 'about:blank' ? 'esperando' : 'erro';
        } catch (e) {
            return 'erro';
        }
    }

    // Vai até o fim mesmo que a pessoa passe a olhar outra versão, para este vídeo não ficar sem a legenda dele.
    async function acompanhar(aba) {
        tentativa += 1;
        const [vez, inicio, dele, { base, alternativa }] = [tentativa, Date.now(), legendas, video];
        const naTela = () => vez === tentativa; // a barra ainda fala deste pedido
        let demorou = false;
        avisar(PEDINDO);
        for (;;) {
            await esperar(200);
            if (!atual()) return;
            const situacao = olhar(aba);
            if (situacao === 'erro') {
                if (!naTela()) return; // a aba fica aberta, com o erro nela
                aba.close();
                avisar(alternativa ? SEM_DIRETO : SEM_TORRENT, true);
                return;
            }
            if (situacao === 'baixando') {
                if (naTela()) avisar(COMECOU);
                salvarLegenda(dele, base, false);
                return;
            }
            if (!demorou && Date.now() - inicio > 8000) {
                demorou = true;
                if (naTela()) avisar(alternativa ? ESPERANDO : PROCURANDO);
                salvarLegenda(dele, base, false); // há navegadores que não fecham a aba
            }
        }
    }

    /* ---- legendas ---- */
    function buscarLegendas({ stream }) {
        // Quando o addon informa a "impressão digital" do vídeo, a busca acha legendas já sincronizadas.
        const { videoHash, videoSize, filename } = stream.behaviorHints || {};
        const extra = textoDe(videoHash) ? { videoHash, videoSize, filename } : {};
        const chave = JSON.stringify(extra);
        if (!buscasDeLegenda.has(chave)) {
            buscasDeLegenda.set(chave, Promise.all([LEGENDAS, ...consultadas].map(async (url) => {
                try {
                    if (url !== LEGENDAS && !(await conhecer(url)).legendas) return [];
                    return objetosDe((await ler(recurso(url, 'subtitles', tipo, id, extra))).subtitles);
                } catch (e) {
                    return []; // um addon de legendas fora do ar não impede os outros
                }
            })).then((listas) => listas.flat()));
        }
        return buscasDeLegenda.get(chave);
    }

    const preferido = () => textoDe(lembrar('idioma')) || 'pt-BR';

    function procurarLegendas() {
        const v = versao;
        const l = { lista: [], posicao: -1, arquivo: Promise.resolve(null) };
        const desligada = preferido() === 'nenhuma';
        legendas = l;
        $('legenda').replaceChildren(new Option('Procurando…', ''));
        $('legenda').disabled = true;
        $('so-legenda').hidden = true;
        escrever($('aviso-legenda'), '');
        escrever($('baixar'), desligada ? 'Baixar só o vídeo' : 'Baixar vídeo e legenda');
        l.listagem = buscarLegendas(v).then((entradas) => {
            if (!atual()) return;
            const proprias = objetosDe(v.stream.subtitles).map((x) => ({ ...x, propria: true }));
            l.lista = listarLegendas([...proprias, ...entradas], nomeDaVersao(v));
            if (l === legendas) {
                $('legenda').replaceChildren(new Option('Sem legenda', ''), ...l.lista.map((x, i) => new Option(x.rotulo, String(i))));
                $('legenda').disabled = false;
            }
            usarLegenda(l, escolherLegenda(l.lista, preferido()));
            if (l === legendas && l.posicao < 0 && !desligada) avisarFalta(preferido());
        });
    }

    function avisarFalta(idioma) {
        const nome = idioma.startsWith('pt') ? 'português' : (IDIOMAS[idioma] || { nome: 'seu idioma' }).nome.toLowerCase();
        escrever($('aviso-legenda'), `Não achei legenda em ${nome}.${legendas.lista.length ? ' Há em outros idiomas.' : ''}`);
    }

    function usarLegenda(l, i) {
        l.posicao = i;
        l.arquivo = i < 0 ? Promise.resolve(null) : obterLegenda(l, l.lista[i]);
        if (l !== legendas) return;
        $('legenda').value = i < 0 ? '' : String(i);
        $('so-legenda').hidden = i < 0;
        escrever($('aviso-legenda'), '');
        escrever($('baixar'), i < 0 ? 'Baixar só o vídeo' : 'Baixar vídeo e legenda');
    }

    // Já traz o arquivo escolhido, para o toque salvar na hora. Se vier quebrado, usa o próximo do mesmo idioma.
    async function obterLegenda(l, legenda) {
        const pronta = await ler(legenda.url, 'arrayBuffer').then((b) => prepararLegenda(new Uint8Array(b)), () => null);
        if (pronta || l.lista[l.posicao] !== legenda) return pronta;
        legenda.quebrada = true;
        if (l === legendas) $('legenda').options[l.posicao + 1].disabled = true;
        usarLegenda(l, l.lista.findIndex((x) => x.idioma === legenda.idioma && !x.quebrada));
        if (l === legendas && l.posicao < 0) escrever($('aviso-legenda'), 'As legendas desse idioma não abriram. Escolha outra.');
        return l.arquivo;
    }

    // Ao tentar o mesmo vídeo de novo, a legenda não se repete; só quando a pessoa pede "Só a legenda".
    async function salvarLegenda(l, base, repetir) {
        await l.listagem;
        const pronta = await l.arquivo;
        if (!pronta) return;
        const chave = JSON.stringify([base, pronta.texto.length, l.posicao < 0 || l.lista[l.posicao].url]);
        if (!repetir && legendasSalvas.has(chave)) return;
        legendasSalvas.add(chave);
        const a = criar('a');
        a.href = URL.createObjectURL(new Blob([pronta.texto], { type: pronta.ext === '.srt' ? 'application/x-subrip' : 'application/octet-stream' }));
        a.download = base + pronta.ext;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }

    const esta = {
        adicionar,
        acompanhar,
        salvarLegenda: (repetir) => salvarLegenda(legendas, video.base, repetir),
        fechar: () => aVista.disconnect(),
        usarLegenda(i) {
            guardar('idioma', i < 0 ? 'nenhuma' : legendas.lista[i].idioma);
            usarLegenda(legendas, i);
        },
        iniciar() {
            $('addons').replaceChildren(todos);
            filtrar(null);
            identificar();
            [...doLink, ...fontes, DOMINIO_PUBLICO].forEach(incluir);
        },
    };
    return esta;
}

// O vídeo é pedido em outra aba, que o navegador fecha quando o download começa. Assim o vídeo e a
// legenda são o primeiro download de cada aba, e ele não pergunta se pode baixar vários arquivos.
$('baixar').addEventListener('click', (e) => {
    $('ajuda').hidden = false;
    const aba = e.ctrlKey || e.metaKey || e.shiftKey ? null : window.open($('baixar').href, '_blank');
    if (aba) {
        e.preventDefault();
        visita.acompanhar(aba);
    } else {
        visita.salvarLegenda(false); // o navegador não deixou acompanhar: o próprio link abre a aba
    }
});
$('so-legenda').addEventListener('click', () => visita.salvarLegenda(true));
$('legenda').addEventListener('change', () => visita.usarLegenda($('legenda').value === '' ? -1 : Number($('legenda').value)));

/* ------------------------------------------------------------- início -- */

function iniciar() {
    const rota = lerRota(location);
    const baixando = rota.tela === 'baixar';
    if (visita) visita.fechar();
    fontes = !baixando && rota.fontes.length ? rota.fontes : fontesGuardadas();
    $('versoes').replaceChildren();
    $('tela').classList.toggle('barras', !baixando);
    $('tela').style.removeProperty('--fundo');
    for (const [id, visivel] of [['passo-versoes', baixando], ['passo-instalar', !baixando], ['passo-usar', !baixando], ['barra', false], ['reinstalar', !baixando && /\/configure$/.test(location.pathname)]]) $(id).hidden = !visivel;
    escrever($('titulo'), baixando ? '' : 'Baixe do Stremio com a legenda junto');
    escrever($('detalhe'), '');
    escrever($('titulo-fontes'), '1. Diga de onde vêm seus vídeos');
    document.title = 'Baixar no Stremio';
    mostrarFontes();
    visita = baixando ? abrirTitulo(rota) : null;
    if (visita) visita.iniciar();
}

addEventListener('hashchange', () => { scrollTo(0, 0); iniciar(); });
iniciar();
ler('/endereco.json').then((r) => {
    endereco = r.endereco;
    mostrarFontes();
}, () => {});
