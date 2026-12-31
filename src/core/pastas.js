'use strict';

/**
 * Onde moram os dados, as artes e os modelos.
 *
 * Sempre na pasta do usuário, ao lado da base (macOS: ~/Library/Application Support/Biel; Windows:
 * %APPDATA%\\Biel), nunca dentro da pasta do código: assim logo, foto, fonte e peça de cliente não
 * ficam ao lado do repositório e o `npm test` não encosta neles. Os modelos de fábrica (`templates/`
 * do repositório) são copiados para lá quando o app ou a CLI abrem.
 *
 * GERADOR_RAIZ_DADOS troca a pasta inteira; com só GERADOR_BASE (os testes), os dados ficam ao lado
 * da base escolhida. GERADOR_SAIDA, GERADOR_TEMPLATES e GERADOR_ELEMENTOS trocam uma pasta só.
 */

const path = require('node:path');
const os = require('node:os');

const NOME_APP = 'Biel';
function pastaDoUsuario() {
  if (process.env.GERADOR_BASE) return path.dirname(process.env.GERADOR_BASE);
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), NOME_APP);
  return path.join(os.homedir(), 'Library', 'Application Support', NOME_APP);
}

const raiz = () => process.env.GERADOR_RAIZ_DADOS || pastaDoUsuario();
/** Os modelos que vêm com o app, na pasta do código. */
const modelosDeFabrica = () => path.join(__dirname, '..', '..', 'templates');

const dados = (...p) => path.join(raiz(), 'dados', ...p);
const saida = (...p) => path.join(process.env.GERADOR_SAIDA || path.join(raiz(), 'saida'), ...p);
const templates = (...p) => path.join(process.env.GERADOR_TEMPLATES || path.join(raiz(), 'templates'), ...p);

/** A tarefa como parte do nome de um arquivo: a do app de Design é `ad:espaço:id`, e o Windows não aceita ":". */
const nomeDaTarefa = (tarefa) => String(tarefa).replace(/[^\w-]+/g, '-');

module.exports = { nomeDaTarefa, raiz, dados, saida, templates, modelosDeFabrica };
