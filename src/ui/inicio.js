'use strict';

const path = require('node:path');

/**
 * A porta de entrada do app EMPACOTADO para o Windows (Epic 005, 26/09/2026).
 * No Mac e no `npm run dev` ela não roda: lá o Electron abre `main.js` direto.
 *
 * Decide qual código abrir: o que veio no zip, ou a versão mais nova que o app baixou sozinho
 * (ver `core/versoes.js`). Se a baixada falhar ao carregar, volta para a do zip — uma
 * atualização quebrada não pode deixar o PC sem o app.
 */

const RAIZ = path.join(__dirname, '..', '..');
let pasta = null;
try {
  pasta = require('../core/versoes.js').pastaParaCarregar(RAIZ);
} catch (erro) {
  console.error('[versão] não consegui ler as versões baixadas:', erro.message);
}

if (pasta) {
  try {
    require(path.join(pasta, 'src', 'ui', 'main.js'));
  } catch (erro) {
    console.error('[versão] a versão baixada falhou ao abrir; voltando para a do zip:', erro.message);
    require('./main.js');
  }
} else {
  require('./main.js');
}
