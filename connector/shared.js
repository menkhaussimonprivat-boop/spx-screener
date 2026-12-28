/* Zugang zu den Modulen des Dashboards (docs/*.js). Der Connector rechnet mit genau denselben Regeln wie die Seite, statt sie nachzubauen.
   Im Repository liegen sie nebenan. In der Cloud gibt es nur diesen Ordner, dorthin kopiert prepare.mjs sie vor dem Bereitstellen nach shared/. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const DOCS = path.join(__dirname, '..', 'docs');
const DIR = fs.existsSync(path.join(DOCS, 'logic.js')) ? DOCS : path.join(__dirname, 'shared');

const FILES = ['logic', 'watchlists', 'savedfilters', 'searches', 'trades', 'diary', 'info', 'portfolio', 'performance', 'tickerlist', 'account'];
const load = (name) => require(path.join(DIR, name + '.js'));

/* firebase-config.js ist für den Browser geschrieben und setzt nur window.SCREENER_FIREBASE. */
function firebaseConfig() {
  const window = {};
  new Function('window', fs.readFileSync(path.join(DIR, 'firebase-config.js'), 'utf8'))(window);
  return window.SCREENER_FIREBASE;
}

module.exports = {
  FILES, firebaseConfig,
  L: load('logic'), W: load('watchlists'), F: load('savedfilters'), S: load('searches'), T: load('trades'), D: load('diary'),
  P: load('portfolio'), PERF: load('performance'), TL: load('tickerlist'), ACC: load('account')
};
