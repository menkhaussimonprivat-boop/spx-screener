/* Tickerlisten: Schreibweisen von TradingView, Yahoo und Google, Aufzählungen, Tabellen und was nicht erkannt wird. */
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('../docs/tickerlist.js');

const KNOWN = ['AAPL', 'MSFT', 'JPM', 'BRK.B', 'A', 'SAP.DE', 'SAP', 'VOLV-B.ST', '0700.HK', '7203.T', 'BP.L', 'MC.PA', 'ASML.AS', 'M&M.NS', 'RY.TO', 'NESN.SW'];
const resolve = (t) => [t, t.replace(/-/g, '.')].find((x) => KNOWN.includes(x)) || '';
const read = (text) => K.read(text, resolve, KNOWN);
const ok = (text, tickers, missing = []) => assert.deepEqual(read(text), { tickers, missing });

test('Aufzählungen: Komma, Zeilen, Leerzeichen, Aufzählungszeichen, Kleinschreibung, Doppelte', () => {
  ok('AAPL, MSFT;SAP.DE\nBRK-B', ['AAPL', 'MSFT', 'SAP.DE', 'BRK.B']);
  ok('aapl msft jpm aapl', ['AAPL', 'MSFT', 'JPM']);
  ok('1. AAPL\r\n2) MSFT\r\n- $JPM\r\n\r\n• BRK/B', ['AAPL', 'MSFT', 'JPM', 'BRK.B']);
  ok('Ticker\nAAPL\nMSFT', ['AAPL', 'MSFT']);
  ok('AAPL,MSFT\nJPM,7203.T', ['AAPL', 'MSFT', 'JPM', '7203.T']);
  ok('AAPL Apple Inc.\nMSFT Microsoft Corporation\nJPM 5.5%', ['AAPL', 'MSFT', 'JPM']);
  ok('', []); ok('  \n ,;', []);
});

test('Export aus TradingView: Überschriften fallen weg, die Börse vorn bestimmt die Notierung', () => {
  ok('###Tech stocks,NASDAQ:AAPL,XETR:SAP,###ASIA, NEW,HKEX:700,TSE:7203,OMXSTO:VOLV_B,LSE:BP.,EURONEXT:MC,EURONEXT:ASML,NSE:M_M,NYSE:BRK.B',
    ['AAPL', 'SAP.DE', '0700.HK', '7203.T', 'VOLV-B.ST', 'BP.L', 'MC.PA', 'ASML.AS', 'M&M.NS', 'BRK.B'], ['NEW']);
  ok('NYSE:SAP', ['SAP']);
  ok('BINANCE:AAPL,XETR:AAPL', [], ['BINANCE:AAPL', 'XETR:AAPL']);                          // lieber nennen als die falsche Aktie nehmen
  ok('ETR:SAP,LON:BP,SWX:NESN,TSE:RY,EPA:MC', ['SAP.DE', 'BP.L', 'NESN.SW', 'RY.TO', 'MC.PA']);  // Google Finance
});

test('Tabellen: die Spalte mit den Kürzeln zählt, mit und ohne Kopfzeile', () => {
  ok('Symbol,Current Price,Name\nAAPL,"1,234.50","Apple, Inc."\nSAP.DE,200,SAP\nFOO,1,Foo', ['AAPL', 'SAP.DE'], ['FOO']);
  ok('Depot Dezember\n\nName;Ticker;Anteil\nApple;AAPL;5\nMicrosoft;MSFT;7', ['AAPL', 'MSFT']);
  ok('Apple\tAAPL\t5\nMicrosoft\tMSFT\t7\nToyota\t7203.T\t1', ['AAPL', 'MSFT', '7203.T']);
  ok('"AAPL","MSFT"\n"JPM","A"', ['AAPL', 'MSFT', 'JPM', 'A']);
});

test('Unbekanntes wird genannt, Eigenschaften von Objekten sind keine Kürzel', () => {
  ok('AAPL, XXXX, xxxx, US0378331005', ['AAPL'], ['XXXX', 'US0378331005']);
  assert.deepEqual(read('constructor, __proto__, constructor:AAPL').tickers, []);
});

test('Dateien: UTF-8 mit Kennung, UTF-16 aus Excel, Arbeitsmappen und Leeres mit klarer Meldung', () => {
  const buf = (b) => Uint8Array.from(b).buffer;
  assert.deepEqual(read(K.decode(buf(Buffer.from('\uFEFFAAPL\nMSFT'))).text).tickers, ['AAPL', 'MSFT']);
  assert.deepEqual(read(K.decode(buf([0xFF, 0xFE, ...Buffer.from('AAPL\tApple\r\nJPM\tJPMorgan', 'utf16le')])).text).tickers, ['AAPL', 'JPM']);
  assert.match(K.decode(buf(Buffer.from('PK\u0003\u0004'))).error, /Save the sheet as CSV/);
  assert.match(K.decode(buf([])).error, /empty/);
  assert.match(K.decode(buf([65, 0, 1, 0])).error, /not a text/);
  assert.equal(K.nameOf('My_tech list.csv'), 'My tech list');
});
