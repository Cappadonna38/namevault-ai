import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { scoreDomain, classifyRegistrarResult, generateCandidates } from './scoring.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Load .env before reading runtime configuration. No third-party dotenv package is required.
const { readFileSync } = await import('node:fs');
try {
  for (const line of readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {}
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_FILE = path.resolve(ROOT, process.env.DATA_FILE || './data/namevault.json');
const PUBLIC = path.join(ROOT, 'public');
const jobs = new Map();
const retailStatsCache = new Map();
let lastRetailStatsCall = 0;
let state = { watchlist: [], portfolio: [], history: [], lastResults: [] };

await ensureState();
async function ensureState() {
  await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
  try { state = JSON.parse(await fs.readFile(DATA_FILE, 'utf8')); }
  catch { await persist(); }
  state.watchlist ||= []; state.portfolio ||= []; state.history ||= []; state.lastResults ||= [];
}
async function persist() { await fs.writeFile(DATA_FILE, JSON.stringify(state, null, 2), { mode: 0o600 }); }

function send(res, status, data, contentType = 'application/json; charset=utf-8') {
  const body = contentType.startsWith('application/json') ? JSON.stringify(data) : data;
  res.writeHead(status, { 'Content-Type': contentType, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}
async function bodyJson(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > 1_000_000) throw new Error('Request body too large'); chunks.push(chunk); }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}
function safeDomain(input) {
  const domain = String(input || '').trim().toLowerCase().replace(/^https?:\/\//,'').replace(/\/$/,'');
  if (domain.length > 253 || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) return null;
  return domain;
}
function providerStatus() {
  return {
    porkbun: { configured: !!(process.env.PORKBUN_API_KEY && process.env.PORKBUN_SECRET_API_KEY), live: !!(process.env.PORKBUN_API_KEY && process.env.PORKBUN_SECRET_API_KEY), detail: 'Porkbun domain availability & pricing API' },
    godaddy: { configured: !!process.env.GODADDY_PAT, live: !!process.env.GODADDY_PAT, detail: 'GoDaddy v3; indicative positive results are retained as UNVERIFIED unless definitive=true' },
    openai: { configured: !!process.env.OPENAI_API_KEY, live: !!process.env.OPENAI_API_KEY, detail: process.env.OPENAI_MODEL || 'gpt-6.2-astra' },
    namebio: { configured: !!(process.env.NAMEBIO_API_ALLOWED === 'true' && process.env.NAMEBIO_EMAIL && process.env.NAMEBIO_API_KEY), live: !!(process.env.NAMEBIO_API_ALLOWED === 'true' && process.env.NAMEBIO_EMAIL && process.env.NAMEBIO_API_KEY), detail: 'Requires prior written permission for product/service use' },
    trademark: { configured: false, live: false, detail: 'WIPO/EUIPO/USPTO connector not configured; all statuses remain NOT CHECKED' }
  };
}

async function registrarPorkbun(domains) {
  const apiKey = process.env.PORKBUN_API_KEY;
  const secret = process.env.PORKBUN_SECRET_API_KEY;
  if (!apiKey || !secret) return domains.map(domain => ({ domain, status:'UNVERIFIED', provider:null, checkedAt:null, error:'Porkbun API credentials are not configured' }));
  const base = (process.env.PORKBUN_API_BASE || 'https://api.porkbun.com/api/json/v3').replace(/\/$/,'');
  const url = `${base}/domain/checkDomain`;
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type':'application/json' },
    body: JSON.stringify({ apikey: apiKey, secretapikey: secret, domains })
  });
  const json = await response.json().catch(() => ({}));
  const nonProduction = json.sandbox === true || response.headers.get('x-porkbun-sandbox') === 'true' || response.headers.get('x-porkbun-mock') === 'true';
  if (nonProduction) return domains.map(domain => ({ domain, status:'UNVERIFIED', provider:'Porkbun', checkedAt:new Date().toISOString(), error:'Porkbun sandbox/mock response is not accepted as live production evidence' }));
  if (!response.ok || json.status === 'ERROR') {
    const error = new Error(`Porkbun ${response.status}: ${json.message || json.code || 'API request failed'}`);
    error.status = response.status;
    error.retryAfter = Number(response.headers.get('retry-after') || json.retryAfter || json.ttlRemaining || 0);
    throw error;
  }
  const results = [];
  const map = json.domains || {};
  for (const domain of domains) {
    if (map[domain]) results.push(classifyRegistrarResult('porkbun', { response: map[domain], status: json.status }, domain));
    else if ((json.unresolved || []).includes(domain)) results.push({ domain, status:'UNVERIFIED', provider:'Porkbun', checkedAt:new Date().toISOString(), error:'Registry did not answer; this is not an availability result' });
    else if ((json.invalid || []).some(x => x.domain === domain)) results.push({ domain, status:'ERROR', provider:'Porkbun', checkedAt:new Date().toISOString(), error:'Provider rejected the domain as invalid or unsupported' });
    else results.push({ domain, status:'UNVERIFIED', provider:'Porkbun', checkedAt:new Date().toISOString(), error:'No definitive result returned for this domain' });
  }
  return results;
}
async function registrarGoDaddy(domains) {
  const token = process.env.GODADDY_PAT;
  if (!token) return domains.map(domain => ({ domain, status:'UNVERIFIED', provider:null, checkedAt:null, error:'GoDaddy PAT is not configured' }));
  const base = (process.env.GODADDY_API_BASE || 'https://api.godaddy.com/v3').replace(/\/$/,'');
  const testEnvironment = /(?:\.ote-godaddy\.com$|sandbox|test)/i.test(new URL(base).hostname);
  const results = [];
  for (const domain of domains) {
    try {
      const url = new URL(`${base}/domains/check-availability`);
      url.searchParams.set('domain', domain); url.searchParams.set('optimizeFor', 'ACCURACY');
      const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.message || json.code || `HTTP ${response.status}`);
      const normalized = classifyRegistrarResult('godaddy', json, domain);
      if (testEnvironment && normalized.status !== 'ERROR') { normalized.status='UNVERIFIED'; normalized.evidence='GoDaddy test environment; not live production availability'; normalized.error='Test-environment results are not accepted as production evidence'; }
      results.push(normalized);
    } catch (e) {
      results.push({ domain, status:'ERROR', provider:'GoDaddy', checkedAt:new Date().toISOString(), error:e.message });
    }
    // Stay below the documented GoDaddy API rate limit.
    if (domains.length > 1) await delay(1050);
  }
  return results;
}
async function checkDomains(domains, onProgress = () => {}) {
  const clean = [...new Set(domains.map(safeDomain).filter(Boolean))];
  if (!clean.length) return [];
  if (process.env.PORKBUN_API_KEY && process.env.PORKBUN_SECRET_API_KEY) {
    const out = [];
    for (let i = 0; i < clean.length; i += 25) {
      const chunk = clean.slice(i, i + 25);
      let attempts = 0;
      while (true) {
        try { out.push(...await registrarPorkbun(chunk)); break; }
        catch (e) {
          if (e.status === 429 && attempts < 3) {
            attempts++;
            const waitSeconds = Math.max(1, e.retryAfter || 60);
            await delay(Math.min(waitSeconds, 600) * 1000);
            continue;
          }
          out.push(...chunk.map(domain => ({ domain, status:'ERROR', provider:'Porkbun', checkedAt:new Date().toISOString(), error:e.message })));
          break;
        }
      }
      onProgress(out.length, clean.length);
      // Porkbun bulk checks have a 200-domain / 60-second budget. Pause at that boundary.
      if (i + 25 < clean.length && ((i / 25 + 1) % 8 === 0)) await delay(61000);
    }
    return out;
  }
  if (process.env.GODADDY_PAT) {
    const out = [];
    for (let i = 0; i < clean.length; i++) { const result = await registrarGoDaddy([clean[i]]); out.push(...result); onProgress(out.length, clean.length); }
    return out;
  }
  const out = clean.map(domain => ({ domain, status:'UNVERIFIED', provider:null, checkedAt:null, error:'No live registrar integration configured. Add Porkbun or GoDaddy credentials in .env.' }));
  onProgress(out.length, clean.length);
  return out;
}
function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

function extractResponseText(json) {
  if (json.output_text) return json.output_text;
  for (const item of (json.output || [])) for (const c of (item.content || [])) if (c.type === 'output_text') return c.text;
  return '';
}
async function generateWithAI(options) {
  if (!process.env.OPENAI_API_KEY) return null;
  const model = process.env.OPENAI_MODEL || 'gpt-6.2-astra';
  const prompt = `Generate unique, commercially plausible domain SLD names for an investor. Return ONLY JSON: {"names":["name1",...]} with lowercase ASCII names, no TLD, no hyphens, no digits, each 3-16 chars. Don't imitate famous trademarks or existing famous brands. Niche: ${options.industry}. Keywords: ${(options.keywords||[]).join(', ')}. Style: ${options.style}. Need up to ${Math.min(options.count, 150)} candidates. Favor buyers and commercial use cases rather than trendy buzzwords.`;
  const res = await fetch('https://api.openai.com/v1/responses', {
    method:'POST', headers:{ 'Authorization':`Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type':'application/json' },
    body:JSON.stringify({ model, input:prompt, text:{ format:{ type:'json_schema', name:'domain_name_list', strict:true, schema:{ type:'object', additionalProperties:false, properties:{ names:{ type:'array', items:{ type:'string' } } }, required:['names'] } } } })
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`OpenAI API ${res.status}: ${json.error?.message || 'request failed'}`);
  const text = extractResponseText(json);
  const parsed = JSON.parse(text);
  return (parsed.names || []).map(x => String(x).toLowerCase().replace(/[^a-z0-9]/g,'')).filter(x => x.length >= 3 && x.length <= 22);
}

function normalizeDiscoveryOptions(raw = {}) {
  const numberOr = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  const domains = Array.isArray(raw.domains) ? raw.domains : typeof raw.domains === 'string' ? raw.domains.split(/[\s,;]+/) : [];
  const extensions = Array.isArray(raw.extensions) ? raw.extensions : ['com'];
  const keywords = Array.isArray(raw.keywords) ? raw.keywords : typeof raw.keywords === 'string' ? raw.keywords.split(',') : [];
  const styles = new Set(['brandable','keyword','compound']);
  const strategies = new Set(['quick','brand','hold']);
  return {
    domains: [...new Set(domains.map(safeDomain).filter(Boolean))].slice(0,1000),
    count: Math.max(1, Math.min(1000, Math.trunc(numberOr(raw.count,50)))),
    extensions: [...new Set(extensions.map(x=>String(x).replace(/^\./,'').toLowerCase()).filter(x=>/^[a-z]{2,24}$/.test(x)))].slice(0,12),
    keywords: keywords.map(x=>String(x).trim().slice(0,40)).filter(Boolean).slice(0,12),
    industry: String(raw.industry || 'General').slice(0,80),
    style: styles.has(raw.style) ? raw.style : 'brandable',
    strategy: strategies.has(raw.strategy) ? raw.strategy : 'brand',
    minimumScore: Math.max(0, Math.min(100, numberOr(raw.minimumScore,0))),
    maxRegistrationPrice: Math.max(0, numberOr(raw.maxRegistrationPrice,0)),
    useAI: raw.useAI !== false
  };
}
async function createJob(options) {
  const id = crypto.randomUUID();
  const job = { id, status:'queued', createdAt:new Date().toISOString(), completedAt:null, progress:0, total:0, message:'Queued', results:[], error:null };
  jobs.set(id, job);
  runJob(job, normalizeDiscoveryOptions(options)).catch(e => { job.status='error'; job.error=e.message; job.message='Discovery failed'; job.completedAt=new Date().toISOString(); });
  return job;
}
async function runJob(job, options) {
  job.status = 'running'; job.message = 'Generating candidate names';
  let names = options.domains || [];
  if (!names.length) {
    const requested = Math.min(1000, Math.max(1, Number(options.count || 50)));
    let slds = null;
    if (options.useAI !== false && process.env.OPENAI_API_KEY) {
      try { slds = await generateWithAI({ ...options, count:requested }); job.generationSource='OpenAI Responses API'; }
      catch (e) { job.aiWarning = e.message; }
    }
    if (!slds?.length) { slds = []; job.generationSource='Local deterministic naming engine'; }
    const localSupplement = generateCandidates({ ...options, count: requested, extensions:['com'] }).map(x => x.split('.')[0]);
    const beforeSupplement = slds.length;
    slds = [...new Set([...slds, ...localSupplement])].slice(0, requested);
    if (beforeSupplement && slds.length > beforeSupplement) job.generationSource='OpenAI Responses API + local deterministic supplement';
    else if (!beforeSupplement) job.generationSource='Local deterministic naming engine';
    const extensions = (options.extensions || ['com']).map(x => String(x).replace(/^\./,'').toLowerCase()).filter(x => /^[a-z]{2,24}$/.test(x));
    names = [];
    for (const sld of slds) for (const tld of (extensions.length ? extensions : ['com'])) { names.push(`${sld}.${tld}`); if (names.length >= requested) break; }
    names = [...new Set(names)].slice(0, requested);
  } else {
    names = names.map(safeDomain).filter(Boolean).slice(0, 1000);
    job.generationSource = 'User-supplied bulk list';
  }
  job.total = names.length;
  job.message = 'Checking availability and registrar prices';
  const scored = names.map(domain => ({ domain, ...scoreDomain(domain, { industry:options.industry || 'General', keywords:options.keywords || [], strategy:options.strategy || 'brand' }), status:'UNVERIFIED', provider:null, checkedAt:null, registrationPrice:null, renewalPrice:null, currency:null, premium:false, error:null }));
  const checkResults = await checkDomains(names, (done, total) => { job.progress = done; job.message = `Registrar checks: ${done} / ${total}`; });
  const byDomain = new Map(checkResults.map(x => [x.domain, x]));
  for (let i=0; i<scored.length; i++) {
    const result = byDomain.get(scored[i].domain);
    if (result) Object.assign(scored[i], result);
    const max = Number(options.maxRegistrationPrice || 0);
    if (max > 0 && scored[i].registrationPrice !== null && scored[i].registrationPrice > max) scored[i].priceFlag = 'OVER_BUDGET';
    if (max > 0 && scored[i].registrationPrice === null) scored[i].priceFlag = 'PRICE_UNVERIFIED';
    if (scored[i].status === 'AVAILABLE' && scored[i].registrationPrice === null) scored[i].priceFlag = 'PRICE_NOT_RETURNED';
  }
  const minScore = Number(options.minimumScore || 0);
  job.results = scored.filter(x => x.total >= minScore && x.priceFlag !== 'OVER_BUDGET').sort((a,b) => b.total - a.total || (a.registrationPrice ?? Infinity) - (b.registrationPrice ?? Infinity));
  state.lastResults = job.results;
  const bySavedDomain = new Map(job.results.map(x => [x.domain, x]));
  for (const saved of state.watchlist) {
    const latest = bySavedDomain.get(saved.domain);
    if (latest) saved.snapshot = { total:latest.total, status:latest.status, checkedAt:latest.checkedAt, registrationPrice:latest.registrationPrice, renewalPrice:latest.renewalPrice, currency:latest.currency, provider:latest.provider };
  }
  job.progress = job.total;
  job.status = 'completed'; job.message = `${job.results.length} candidate(s) analyzed`; job.completedAt = new Date().toISOString();
  state.history.unshift({ id: job.id, createdAt: job.createdAt, completedAt:job.completedAt, count:job.results.length, available:job.results.filter(x=>x.status==='AVAILABLE').length, highPotential:job.results.filter(x=>x.total>=80).length, source:job.generationSource });
  state.history = state.history.slice(0, 30); await persist();
}

async function searchCloseouts(url) {
  const key = process.env.PORKBUN_API_KEY, secret = process.env.PORKBUN_SECRET_API_KEY;
  if (!key || !secret) throw new Error('Porkbun API credentials are required for closeout search');
  const base = (process.env.PORKBUN_API_BASE || 'https://api.porkbun.com/api/json/v3').replace(/\/$/,'');
  const target = new URL(`${base}/closeout/search`);
  for (const field of ['query','tld','nameLength','ageMin','ageMax','priceMin','priceMax','sortName','sortDirection','start','limit']) if (url.searchParams.has(field)) target.searchParams.set(field,url.searchParams.get(field));
  const res = await fetch(target, { headers:{ 'X-API-Key':key, 'X-Secret-API-Key':secret } });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.status === 'ERROR') throw new Error(json.message || `Porkbun closeout API ${res.status}`);
  return json;
}
async function getNameBioComps(domain) {
  if (!(process.env.NAMEBIO_API_ALLOWED === 'true' && process.env.NAMEBIO_EMAIL && process.env.NAMEBIO_API_KEY)) throw new Error('NameBio API is not enabled. Obtain written permission for use in a commercial product before setting NAMEBIO_API_ALLOWED=true.');
  const form = new URLSearchParams({ email:process.env.NAMEBIO_EMAIL, key:process.env.NAMEBIO_API_KEY, domain, order_by:'date', order_dir:'desc', months_old:'60' });
  const res = await fetch('https://api.namebio.com/comps/', { method:'POST', headers:{ 'Content-Type':'application/x-www-form-urlencoded' }, body:form });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.status !== 'success') throw new Error(json.status_message || `NameBio ${res.status}`);
  const values = (json.comps || []).map(row => Number(row[1])).filter(n => Number.isFinite(n) && n > 0).sort((a,b)=>a-b);
  const quantile = q => values.length ? values[Math.min(values.length-1, Math.max(0, Math.floor((values.length-1)*q)))] : null;
  json.valuation = values.length >= 3 ? { status:'INDICATIVE_FROM_COMPS', currency:'USD', comparableCount:values.length, quickFlip:quantile(.25), expectedRetail:quantile(.5), premiumRetail:quantile(.75), method:'25th / 50th / 75th percentile of returned NameBio retail comparables; this is an indicative statistical range, not a guaranteed sale price.' } : null;
  return json;
}
async function getRetailStats(keyword) {
  const key = keyword.toLowerCase();
  const cached = retailStatsCache.get(key);
  if (cached && Date.now() - cached.at < 24 * 60 * 60 * 1000) return { ...cached.data, cached: true };
  const wait = Math.max(0, 15000 - (Date.now() - lastRetailStatsCall));
  if (wait) await delay(wait);
  lastRetailStatsCall = Date.now();
  const form = new URLSearchParams({ keyword:key });
  const res = await fetch('https://api.namebio.com/retailstats', { method:'POST', headers:{ 'Content-Type':'application/x-www-form-urlencoded' }, body:form });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.data) throw new Error(json.message || `NameBio RetailStats ${res.status}`);
  const result = { ...json, attribution:'RetailStats data by NameBio; aggregated keyword sales data, not direct domain comparables.' };
  retailStatsCache.set(key,{ at:Date.now(), data:result });
  return result;
}

const MIME = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon' };
async function staticFile(req, res, url) {
  const requested = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const file = path.resolve(PUBLIC, `.${requested}`);
  if (file !== PUBLIC && !file.startsWith(`${PUBLIC}${path.sep}`)) return send(res,403,{error:'Forbidden'});
  try { const data = await fs.readFile(file); send(res,200,data,MIME[path.extname(file)] || 'application/octet-stream'); }
  catch { send(res,404,{error:'Not found'}); }
}

const server = http.createServer(async (req,res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (req.method === 'GET' && url.pathname === '/api/health') return send(res,200,{ ok:true, name:'NameVault AI', version:'1.0.0' });
    if (req.method === 'GET' && url.pathname === '/api/status') return send(res,200,{ providers:providerStatus(), dataFile:path.basename(DATA_FILE), node:process.version });
    if (req.method === 'GET' && url.pathname === '/api/state') return send(res,200,{ ...state, stats:{ generated:state.history.reduce((s,x)=>s+x.count,0), available:state.history.reduce((s,x)=>s+x.available,0), highPotential:state.history.reduce((s,x)=>s+x.highPotential,0), watchlist:state.watchlist.length, portfolio:state.portfolio.length } });
    if (req.method === 'POST' && url.pathname === '/api/discover') {
      const data = await bodyJson(req); const job = await createJob(data); return send(res,202,{ id:job.id, status:job.status });
    }
    if (req.method === 'POST' && url.pathname === '/api/bulk-scan') {
      const data = await bodyJson(req); const domains = String(data.domains || '').split(/[\s,;]+/).map(safeDomain).filter(Boolean);
      if (!domains.length) return send(res,400,{error:'Introduce cel puțin un domeniu valid.'});
      const job = await createJob({ ...data, domains:[...new Set(domains)].slice(0,1000) }); return send(res,202,{ id:job.id, status:job.status });
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/jobs/')) {
      const id = url.pathname.split('/').pop(); const job = jobs.get(id);
      if (!job) return send(res,404,{error:'Job not found'});
      return send(res,200,job);
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/recheck/')) {
      const domain = safeDomain(decodeURIComponent(url.pathname.split('/').pop()));
      if (!domain) return send(res,400,{error:'Invalid domain'});
      const [result] = await checkDomains([domain]);
      const current = (state.lastResults || []).find(x => x.domain === domain);
      if (current && result) Object.assign(current, result);
      const saved = state.watchlist.find(x => x.domain === domain);
      if (saved && result) saved.snapshot = { ...(saved.snapshot || {}), ...result, total:current?.total ?? saved.snapshot?.total };
      await persist();
      return send(res,200,{result,score:current?.total ?? saved?.snapshot?.total ?? null});
    }
    if (req.method === 'POST' && url.pathname === '/api/watchlist') {
      const data = await bodyJson(req); const domain = safeDomain(data.domain); if (!domain) return send(res,400,{error:'Invalid domain'});
      const existing = state.watchlist.find(x=>x.domain===domain);
      if (!existing) state.watchlist.unshift({ domain, addedAt:new Date().toISOString(), snapshot:data.snapshot || null });
      await persist(); return send(res,200,{ok:true,watchlist:state.watchlist});
    }
    if (req.method === 'DELETE' && url.pathname.startsWith('/api/watchlist/')) {
      const domain = safeDomain(decodeURIComponent(url.pathname.split('/').pop())); state.watchlist = state.watchlist.filter(x=>x.domain!==domain); await persist(); return send(res,200,{ok:true});
    }
    if (req.method === 'POST' && url.pathname === '/api/portfolio') {
      const data = await bodyJson(req); const domain = safeDomain(data.domain); if (!domain) return send(res,400,{error:'Invalid domain'});
      const money = value => Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : 0;
      const currency = ['USD','EUR','RON'].includes(data.currency) ? data.currency : 'USD';
      const statuses = ['Holding','Listed','Negotiating','Sold'];
      const entry = { id:crypto.randomUUID(), domain, acquiredAt:/^\d{4}-\d{2}-\d{2}$/.test(String(data.acquiredAt||'')) ? data.acquiredAt : new Date().toISOString().slice(0,10), acquisitionCost:money(data.acquisitionCost), currency, renewalCost:money(data.renewalCost), askingPrice:money(data.askingPrice), marketplace:String(data.marketplace||'').slice(0,100), status:statuses.includes(data.status) ? data.status : 'Holding', notes:String(data.notes||'').slice(0,1000) };
      state.portfolio.unshift(entry); await persist(); return send(res,201,{ok:true,entry});
    }
    if (req.method === 'DELETE' && url.pathname.startsWith('/api/portfolio/')) {
      const id = url.pathname.split('/').pop(); state.portfolio = state.portfolio.filter(x=>x.id!==id); await persist(); return send(res,200,{ok:true});
    }
    if (req.method === 'GET' && url.pathname === '/api/export.csv') {
      const rows = [['Domain','Status','Provider','Score','Tier','RegistrationPrice','RenewalPrice','Currency','TrademarkRisk','CheckedAt'], ...state.history.flatMap(()=>[])];
      const results = state.lastResults || [];
      for (const x of results) rows.push([x.domain,x.status,x.provider||'',x.total,x.tier,x.registrationPrice??'',x.renewalPrice??'',x.currency||'',x.legalRisk,x.checkedAt||'']);
      const csv = rows.map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\r\n');
      return send(res,200,csv,'text/csv; charset=utf-8');
    }
    if (req.method === 'GET' && url.pathname === '/api/closeouts') {
      const data = await searchCloseouts(url); return send(res,200,data);
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/retailstats/')) {
      const keyword = decodeURIComponent(url.pathname.split('/').pop()).toLowerCase().replace(/[^a-z0-9-]/g,'').slice(0,40);
      if (!keyword) return send(res,400,{error:'Invalid keyword'});
      const data = await getRetailStats(keyword); return send(res,200,data);
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/comps/')) {
      const domain = safeDomain(decodeURIComponent(url.pathname.split('/').pop())); if (!domain) return send(res,400,{error:'Invalid domain'});
      const data = await getNameBioComps(domain); return send(res,200,data);
    }
    return staticFile(req,res,url);
  } catch (e) { return send(res,500,{error:e.message || 'Internal server error'}); }
});

server.listen(PORT, HOST, () => console.log(`NameVault AI running at http://${HOST}:${PORT}`));
