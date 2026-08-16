#!/usr/bin/env node
/*
 * proofite-mcp — il ponte stdio verso il server MCP di Proofite.
 *
 * Il server vero è remoto (https://proofite.com/mcp, Streamable HTTP): i
 * client moderni lo chiamano direttamente e questo pacchetto non serve. Serve
 * a chi sta su un client che parla solo stdio — ce ne sono ancora parecchi — e
 * a chi vuole provare in tre secondi senza configurare header.
 *
 *   PROOFITE_API_KEY=pfk_live_… npx proofite-mcp
 *
 * Dentro non c'è niente di intelligente, ed è voluto: legge messaggi JSON-RPC
 * da stdin, li inoltra tali e quali, riscrive la risposta su stdout. Nessuna
 * dipendenza, nessuna versione del protocollo cablata qui — così quando la
 * specifica cambia si aggiorna il server e questo ponte continua a funzionare
 * senza che nessuno debba reinstallare niente.
 */
const ENDPOINT = (process.env.PROOFITE_MCP_URL || 'https://proofite.com/mcp').replace(/\/$/, '');
const CHIAVE = process.env.PROOFITE_API_KEY || process.env.PROOFITE_KEY || '';

const scrivi = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
const log = (t) => process.stderr.write(`[proofite-mcp] ${t}\n`);

if (!CHIAVE) {
  log('manca PROOFITE_API_KEY. Si crea in un tocco da https://proofite.com/app/settings → Connessioni.');
  process.exit(1);
}

/*
 * Gli header che la revisione 2026-07-28 pretende si ricavano dal messaggio
 * stesso: è il ponte a doverli aggiungere, perché il client stdio non li
 * conosce. Se il valore non è rappresentabile in ASCII si usa la codifica
 * sentinella prevista dalla specifica.
 */
const intestazioneSicura = (v) => {
  const s = String(v ?? '');
  // eslint-disable-next-line no-control-regex
  return /^[\x20-\x7e]*$/.test(s) && s.trim() === s && !/^=\?base64\?/.test(s)
    ? s
    : `=?base64?${Buffer.from(s, 'utf8').toString('base64')}?=`;
};

async function inoltra(msg) {
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    authorization: `Bearer ${CHIAVE}`,
  };
  if (typeof msg?.method === 'string') headers['mcp-method'] = msg.method;
  const versione = msg?.params?._meta?.['io.modelcontextprotocol/protocolVersion'];
  if (versione) headers['mcp-protocol-version'] = versione;
  const nome = msg?.method === 'resources/read' ? msg?.params?.uri : msg?.params?.name;
  if (nome && ['tools/call', 'resources/read', 'prompts/get'].includes(msg.method)) {
    headers['mcp-name'] = intestazioneSicura(nome);
  }

  const res = await fetch(ENDPOINT, { method: 'POST', headers, body: JSON.stringify(msg) });
  if (res.status === 202) return null; // notifica accettata: niente da riportare
  const testo = await res.text();
  if (!testo) return null;
  try {
    return JSON.parse(testo);
  } catch {
    return {
      jsonrpc: '2.0',
      id: msg?.id ?? null,
      error: { code: -32603, message: `Risposta non JSON dal server (HTTP ${res.status})` },
    };
  }
}

/*
 * Le righe si spezzettano SUBITO e in modo sincrono; l'inoltro è asincrono e
 * corre per conto suo. Tenere le due cose insieme sembrava più semplice e
 * aveva due difetti veri: due `data` ravvicinati si pestavano il buffer a
 * vicenda, e — soprattutto — con l'ingresso da pipe la chiusura di stdin
 * arrivava PRIMA che le risposte tornassero, e il ponte moriva in silenzio
 * senza aver scritto niente.
 */
let inVolo = 0;
let finito = false;

async function serviti(msg) {
  inVolo++;
  try {
    const risposta = await inoltra(msg);
    if (risposta) scrivi(risposta);
  } catch (e) {
    // Una rete che cade non deve uccidere il ponte: il client riprova.
    if (msg?.id !== undefined && msg?.id !== null) {
      scrivi({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: `Proofite non raggiungibile: ${e.message}` } });
    } else {
      log(`richiesta persa: ${e.message}`);
    }
  } finally {
    inVolo--;
    if (finito && inVolo === 0) process.exit(0);
  }
}

let resto = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (pezzo) => {
  resto += pezzo;
  let taglio;
  while ((taglio = resto.indexOf('\n')) >= 0) {
    const riga = resto.slice(0, taglio).trim();
    resto = resto.slice(taglio + 1);
    if (!riga) continue;
    let msg;
    try {
      msg = JSON.parse(riga);
    } catch {
      scrivi({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON non valido' } });
      continue;
    }
    serviti(msg);
  }
});

process.stdin.on('end', () => {
  finito = true;
  if (inVolo === 0) process.exit(0);
});
