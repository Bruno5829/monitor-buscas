const test = require('node:test');
const assert = require('node:assert');
const { extractPrice, parseBRL } = require('../server.js');

test('parseBRL formatos brasileiros', () => {
  assert.equal(parseBRL('4.047,91'), 4047.91);
  assert.equal(parseBRL('3.000'), 3000);
  assert.equal(parseBRL(2999.9), 2999.9);
});
test('extrai preço de JSON-LD', () => {
  const html = '<script type="application/ld+json">{"@type":"Product","offers":{"@type":"Offer","price":"2899.90"}}</script>';
  assert.equal(extractPrice(html), 2899.9);
});
test('extrai preço de meta tag', () => {
  assert.equal(extractPrice('<meta property="product:price:amount" content="2.750,00">'), 2750);
});
test('extrai R$ visível como último recurso', () => {
  assert.equal(extractPrice('<p>Por apenas R$ 2.999,00 à vista</p>'), 2999);
});
test('sem preço retorna null', () => assert.equal(extractPrice('<p>sem preço</p>'), null));
