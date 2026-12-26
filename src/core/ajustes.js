'use strict';

/**
 * Ajustes deste computador que não são da base: as chaves das APIs. Cada uma é colada
 * em ⚙ Ajustes, e todas viajam pela sincronia (cifradas — o servidor nunca lê).
 */

const fs = require('node:fs');
const path = require('node:path');
const base = require('./store/base.js');

const caminho = () => path.join(path.dirname(base.caminhoBase()), 'ajustes.json');

function todos() {
  try {
    return JSON.parse(fs.readFileSync(caminho(), 'utf8'));
  } catch {
    return {};
  }
}
const ler = (nome) => todos()[nome] ?? null;
function gravar(nome, valor) {
  const a = { ...todos(), [nome]: valor };
  fs.mkdirSync(path.dirname(caminho()), { recursive: true });
  fs.writeFileSync(caminho(), JSON.stringify(a, null, 2));
}

/**
 * As chaves que o app usa. A variável de ambiente existe para testes; fora deles, a chave vem do
 * cofre do sistema ou foi colada em ⚙ Ajustes.
 */
const CHAVES = {
  clickup: { nome: 'clickup_api_key', env: 'CLICKUP_API_KEY', rotulo: 'ClickUp', dica: 'ClickUp → Configurações → Apps → API Token (começa com pk_)' },
  // a do Figma vem do cofre do sistema primeiro (Keychain no Mac, Gerenciador de Credenciais no Windows):
  // token fora de arquivo. A colada em ⚙ Ajustes só vale se o cofre não tiver.
  figma: {
    nome: 'figma_token', env: 'FIGMA_TOKEN', rotulo: 'Figma',
    dica: 'fica no cofre do sistema: Keychain no Mac ("figma-token"), Gerenciador de Credenciais no Windows ("figma-token:conta-oficial"); colar aqui só se o cofre não tiver',
    // no Windows o endereço repete serviço:conta do Mac, deixando lugar para outras contas
    cofre: { servico: 'figma-token', conta: 'conta-oficial', alvoWindows: 'figma-token:conta-oficial' },
  },
  magnific: { nome: 'magnific_api_key', env: 'MAGNIFIC_API_KEY', rotulo: 'Magnific (Principal)', dica: 'a chave da API da Magnific/Freepik do espaço principal — melhorar e gerar imagem no espaço principal' },
  // a chave da conta PESSOAL nova (26/10/2026, Magnific por espaço): vale nos espaços pessoais, e só neles
  magnificPessoal: { nome: 'magnific_api_key_pessoal', env: 'MAGNIFIC_API_KEY_PESSOAL', rotulo: 'Magnific (conta pessoal)', dica: 'a chave da sua conta pessoal da Magnific/Freepik — melhorar e gerar imagem nos espaços pessoais (Estúdio Exemplo, loja)' },
  // o cliente OAuth PESSOAL do Google (26/10/2026, Google por espaço): o dos espaços
  // pessoais. Viaja cifrado como as outras chaves (o PC precisa dele), mas não entra na lista das
  // chaves dos Ajustes: é colado no Editar espaços (oculta), como JSON compacto { id, segredo }.
  googlePessoal: { nome: 'google_cliente_pessoal', env: 'GERADOR_GOOGLE_CLIENTE_PESSOAL_JSON', rotulo: 'Google (cliente pessoal)', dica: 'o client_secret do Google Cloud da conta pessoal', oculta: true },
};

/**
 * O comando que lê o cofre do sistema, ou null onde não há cofre conhecido. Sem dependência nova:
 * no Mac o `security`; no Windows o CredRead do advapi32 pelo PowerShell (a credencial genérica
 * gravada pelo Gerenciador de Credenciais ou pelo cmdkey, com o segredo em UTF-16).
 */
function comandoDoCofre(plataforma, cofre) {
  if (plataforma === 'darwin') return ['security', ['find-generic-password', '-s', cofre.servico, '-a', cofre.conta, '-w']];
  if (plataforma === 'win32') {
    const alvo = String(cofre.alvoWindows).replace(/'/g, "''");
    const script = [
      "Add-Type -Namespace Cofre -Name Win -MemberDefinition '",
      '[DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool CredRead(string t, int ty, int f, out IntPtr c);',
      '[DllImport("advapi32.dll")] public static extern void CredFree(IntPtr c);',
      "';",
      '$p = [IntPtr]::Zero;',
      `if (-not [Cofre.Win]::CredRead('${alvo}', 1, 0, [ref]$p)) { exit 1 };`,
      // CREDENTIAL no x64: BlobSize no byte 32, Blob (ponteiro) no 40; no x86, 20 e 24
      '$x64 = [IntPtr]::Size -eq 8;',
      '$n = [Runtime.InteropServices.Marshal]::ReadInt32($p, $(if ($x64) { 32 } else { 20 }));',
      '$b = [Runtime.InteropServices.Marshal]::ReadIntPtr($p, $(if ($x64) { 40 } else { 24 }));',
      '[Console]::Out.Write([Runtime.InteropServices.Marshal]::PtrToStringUni($b, [int]($n / 2)));',
      '[Cofre.Win]::CredFree($p)',
    ].join(' ');
    return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]];
  }
  return null;
}

// lido uma vez por processo: cada leitura abre um processo (security/PowerShell)
const cacheDoCofre = new Map();
function doCofre(cofre) {
  if (!cofre) return null;
  // nos testes, um JSON faz o papel do cofre — o de verdade nunca é lido por eles
  if (process.env.GERADOR_COFRE_TESTE) {
    try {
      return JSON.parse(fs.readFileSync(process.env.GERADOR_COFRE_TESTE, 'utf8'))[`${cofre.servico}/${cofre.conta}`] || null;
    } catch {
      return null;
    }
  }
  // e nenhum teste lê o cofre de verdade (a chave real mudaria o resultado e passaria a ser usada)
  if (process.env.NODE_TEST_CONTEXT) return null;
  const k = `${cofre.servico}/${cofre.conta}`;
  if (cacheDoCofre.has(k)) return cacheDoCofre.get(k);
  let v = null;
  const cmd = comandoDoCofre(process.platform, cofre);
  if (cmd) {
    try {
      v = require('node:child_process').execFileSync(cmd[0], cmd[1], { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim() || null;
    } catch {
      v = null; // não há no cofre (ou o cofre recusou): segue para a colada
    }
  }
  cacheDoCofre.set(k, v);
  return v;
}

/** A chave, ou null. `id` é uma das CHAVES (clickup, figma, magnific, magnificPessoal…). */
function chave(id) {
  const c = CHAVES[id];
  if (!c) throw new Error(`chave desconhecida: ${id}`);
  return process.env[c.env] || doCofre(c.cofre) || ler(c.nome) || null;
}

/** Cola (ou apaga, com texto vazio) uma chave neste computador. */
function gravarChave(id, valor) {
  const c = CHAVES[id];
  if (!c) throw new Error(`chave desconhecida: ${id}`);
  const v = String(valor || '').trim();
  if (v && (v.length < 10 || /\s/.test(v))) throw new Error(`essa chave do ${c.rotulo} não parece completa — copie de novo`);
  const a = todos();
  if (v) a[c.nome] = v;
  else delete a[c.nome];
  fs.mkdirSync(path.dirname(caminho()), { recursive: true });
  fs.writeFileSync(caminho(), JSON.stringify(a, null, 2));
}

/** Para a tela: quais existem e de onde vêm — NUNCA a chave em si. */
function estadoDasChaves() {
  return Object.fromEntries(Object.entries(CHAVES).filter(([, c]) => !c.oculta).map(([id, c]) => {
    const onde = process.env[c.env] ? 'ambiente' : doCofre(c.cofre) ? 'cofre' : ler(c.nome) ? 'app' : null;
    return [id, { rotulo: c.rotulo, dica: c.dica, tem: !!onde, onde }];
  }));
}

module.exports = { ler, gravar, todos, caminho, CHAVES, chave, gravarChave, estadoDasChaves, comandoDoCofre };
