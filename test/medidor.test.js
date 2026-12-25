import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { medir, naInternet } from '../lib/medidor.js';
import funcao from '../api/medir.js';

const TOTAL = 1395864371; // 1,3 GB

// Um "servidor de vídeo" que responde como cada teste mandar e guarda o que recebeu.
async function servidor(t, responder) {
    const pedidos = [];
    const s = http.createServer((q, r) => { pedidos.push({ caminho: q.url, ...q.headers, metodo: q.method }); responder(q, r); });
    await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
    t.after(() => { s.closeAllConnections(); s.close(); });
    return { url: `http://127.0.0.1:${s.address().port}`, pedidos };
}
const semTrava = { conferir: async () => true };
const video = (cab = {}) => (q, r) => { r.writeHead(206, { 'Content-Type': 'video/mp4', 'Content-Range': `bytes 0-0/${TOTAL}`, 'Content-Length': 1, ...cab }); r.end('x'); };

test('descobre o tamanho pedindo só o primeiro byte', async (t) => {
    const s = await servidor(t, video());
    assert.deepEqual(await medir(`${s.url}/f.mp4`, {}, semTrava), { tamanho: TOTAL, extensao: 'mp4' });
    assert.equal(s.pedidos.length, 1);
    assert.equal(s.pedidos[0].range, 'bytes=0-0');
});

test('servidor que ignora o pedido parcial: usa o tamanho anunciado e não baixa o vídeo', async (t) => {
    let enviado = 0;
    const s = await servidor(t, (q, r) => {
        r.writeHead(200, { 'Content-Type': 'video/x-matroska', 'Content-Length': TOTAL });
        const pedaco = Buffer.alloc(65536);
        const mandar = () => { while (!r.destroyed && r.write(pedaco)) enviado += pedaco.length; };
        r.on('drain', mandar); mandar();
    });
    assert.deepEqual(await medir(`${s.url}/f`, {}, semTrava), { tamanho: TOTAL, extensao: 'mkv' });
    await new Promise((ok) => setTimeout(ok, 200));
    assert.ok(enviado < 20e6, `${enviado} bytes enviados`);
});

test('segue redirecionamentos e leva os cabeçalhos que o addon pediu', async (t) => {
    const s = await servidor(t, (q, r) => { if (q.url === '/a') { r.writeHead(302, { Location: '/b' }); return r.end(); } return video()(q, r); });
    const r = await medir(`${s.url}/a`, { Referer: 'https://site.exemplo/', 'User-Agent': 'Teste/1' }, semTrava);
    assert.equal(r.tamanho, TOTAL);
    assert.deepEqual(s.pedidos.map((p) => [p.caminho, p.referer, p['user-agent']]), [['/a', 'https://site.exemplo/', 'Teste/1'], ['/b', 'https://site.exemplo/', 'Teste/1']]);
});

test('a senha do endereço vale para o site dela, e não segue para outro', async (t) => {
    const outro = await servidor(t, video());
    const s = await servidor(t, (q, r) => { r.writeHead(302, { Location: `${outro.url.replace('127.0.0.1', 'localhost')}/x` }); r.end(); });
    await medir(s.url.replace('http://', 'http://ana:senha@'), { Authorization: 'Bearer segredo' }, semTrava);
    assert.equal(s.pedidos[0].authorization, 'Bearer segredo');
    assert.equal(outro.pedidos[0].authorization, undefined);
    await medir(s.url.replace('http://', 'http://ana:senha@'), {}, semTrava);
    assert.equal(s.pedidos[1].authorization, `Basic ${Buffer.from('ana:senha').toString('base64')}`);
    assert.equal(outro.pedidos[1].authorization, undefined);
});

test('descobre a extensão pelo nome que o servidor manda, quando o tipo é genérico', async (t) => {
    const s = await servidor(t, video({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': "attachment; filename*=UTF-8''Duna%20Parte%20Dois.MKV" }));
    assert.equal((await medir(`${s.url}/f`, {}, semTrava)).extensao, 'mkv');
    const sem = await servidor(t, video({ 'Content-Type': 'application/octet-stream' }));
    assert.deepEqual(await medir(`${sem.url}/f`, {}, semTrava), { tamanho: TOTAL, extensao: null });
});

test('página de erro, lista em partes ou arquivo minúsculo não contam como vídeo', async (t) => {
    const nada = { tamanho: null, extensao: null };
    for (const responder of [
        (q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<html>bloqueado</html>'); },
        (q, r) => { r.writeHead(403); r.end(); },
        (q, r) => { r.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Content-Length': 5000000 }); r.end(); },
        (q, r) => { r.writeHead(302, { Location: q.url }); r.end(); }, // volta sempre para o mesmo lugar
        (q, r) => q.socket.destroy(),
    ]) assert.deepEqual(await medir((await servidor(t, responder)).url, {}, semTrava), nada);
    const minusculo = await servidor(t, (q, r) => { r.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': 900 }); r.end(Buffer.alloc(900)); });
    assert.equal((await medir(minusculo.url, {}, semTrava)).tamanho, null);
});

test('servidor que não responde não deixa a página esperando', async (t) => {
    const s = await servidor(t, () => {});
    const inicio = Date.now();
    assert.equal((await medir(s.url, {}, { ...semTrava, espera: 300 })).tamanho, null);
    assert.ok(Date.now() - inicio < 2000);
});

test('só pergunta a sites da internet, nunca à rede interna, nem por redirecionamento', async (t) => {
    for (const host of ['127.0.0.1', '10.1.2.3', '192.168.0.1', '172.20.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '[::1]', '[::ffff:127.0.0.1]', '[fd00::1]', '[fe80::1]', 'localhost']) assert.equal(await naInternet(host), false, host);
    for (const host of ['8.8.8.8', '[2606:4700:4700::1111]']) assert.equal(await naInternet(host), true, host);
    const interno = await servidor(t, video());
    assert.equal((await medir(interno.url)).tamanho, null);
    assert.equal(interno.pedidos.length, 0);
    const s = await servidor(t, (q, r) => { r.writeHead(302, { Location: interno.url }); r.end(); });
    assert.equal((await medir(s.url, {}, { conferir: async (host, porta) => `http://${host}:${porta}` === s.url })).tamanho, null);
    assert.equal(interno.pedidos.length, 0);
    for (const url of ['file:///etc/passwd', 'ftp://a.exemplo/x', 'nada', '', null, 5]) assert.equal((await medir(url, {}, semTrava)).tamanho, null, String(url));
});

/* ---- a função que a página chama ---- */
const chamar = (corpo, cabecalhos = { 'sec-fetch-site': 'same-origin' }, method = 'POST') => funcao.fetch(new Request('https://baixar.exemplo/api/medir', { method, headers: { 'content-type': 'application/json', ...cabecalhos }, body: method === 'POST' ? corpo : undefined }));

test('a função só atende a própria página', async () => {
    assert.equal((await chamar('{}', { 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await chamar('{}', {})).status, 403);
    assert.equal((await chamar('{}', { origin: 'https://outro.exemplo' })).status, 403);
    assert.equal((await chamar('{}', { origin: 'https://baixar.exemplo' })).status, 200); // navegador antigo, sem sec-fetch-site
    assert.equal((await chamar(null, undefined, 'GET')).status, 405);
});

test('pedido estranho recebe "não sei", e não um erro interno', async () => {
    for (const corpo of ['', 'x', 'null', '[]', '{"url":5}', '{"url":"http://127.0.0.1/x"}', '{"url":"http://127.0.0.1/x","cabecalhos":"y"}']) {
        const r = await chamar(corpo);
        assert.equal(r.status, 200, corpo);
        assert.deepEqual(await r.json(), { tamanho: null, extensao: null }, corpo);
        assert.match(r.headers.get('cache-control'), /no-store/);
    }
});
