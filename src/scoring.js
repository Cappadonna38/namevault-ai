const COMMERCIAL_TERMS = new Set([
  'ai','automation','cloud','data','cyber','security','pay','fin','wallet','capital','invest',
  'growth','sales','market','shop','commerce','store','ship','property','realty','home','health',
  'care','med','learn','academy','course','travel','trip','hotel','game','gaming','play','studio',
  'design','build','robot','energy','solar','green','eco','work','task','flow','sync','smart',
  'digital','web','app','software','saas','crypto','token','chain','analytics','legal','tax'
]);
const INDUSTRY_TERMS = {
  'Artificial Intelligence': ['ai','intel','neural','prompt','agent','model','automate'],
  'Automation': ['auto','flow','robot','task','process','bot','ops'],
  'SaaS': ['cloud','stack','suite','desk','flow','sync','app','software'],
  'Cybersecurity': ['cyber','secure','guard','shield','vault','trust','privacy'],
  'Finance / Fintech': ['fin','pay','wallet','capital','cash','ledger','bank','invest'],
  'Health Technology': ['health','care','med','clinic','well','vital','doctor'],
  'Gaming': ['game','play','quest','guild','arcade','pixel','level'],
  'E-commerce': ['shop','cart','store','market','commerce','deal','buyer'],
  'Marketing': ['brand','reach','growth','lead','social','campaign','ads'],
  'Real Estate': ['home','house','realty','property','estate','rent'],
  'Education': ['learn','study','class','course','academy','tutor'],
  'Travel': ['travel','trip','stay','hotel','tour','voyage'],
  'Productivity': ['work','task','focus','flow','plan','time','desk'],
  'Renewable Energy': ['solar','energy','green','eco','power','volt'],
  'Robotics': ['robot','bot','motion','mecha','automate']
};
const TLD_SCORES = { com: 100, ai: 76, io: 72, co: 70, net: 62, org: 58, app: 68, dev: 68, tech: 58, xyz: 42 };
const HIGH_GROWTH_PROXY = new Set(['artificial intelligence','automation','cybersecurity','robotics','renewable energy','finance / fintech']);

function clamp(n, min=0, max=100) { return Math.max(min, Math.min(max, Math.round(n))); }
function sldOf(domain) { return domain.toLowerCase().split('.')[0] || ''; }
function tldOf(domain) { return domain.toLowerCase().split('.').slice(1).join('.') || ''; }
function vowelRatio(s) { return (s.match(/[aeiouy]/g) || []).length / Math.max(1, s.length); }
function syllables(s) {
  const groups = s.toLowerCase().replace(/[^a-z]/g, '').match(/[aeiouy]+/g);
  return Math.max(1, groups ? groups.length : 1);
}
function splitTokens(s) {
  return s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

export function scoreDomain(domain, { industry = 'General', keywords = [], extension = null, strategy = 'brand' } = {}) {
  const sld = sldOf(domain);
  const tld = extension || tldOf(domain);
  const tokens = splitTokens(sld);
  const length = sld.length;
  const vr = vowelRatio(sld);
  const syll = syllables(sld);
  const consonantRun = /[bcdfghjklmnpqrstvwxz]{4,}/i.test(sld);
  const digitPenalty = /\d/.test(sld) ? 16 : 0;
  const hyphenPenalty = /-/.test(sld) ? 24 : 0;
  const repeatPenalty = /(.)\1\1/.test(sld) ? 10 : 0;

  let brandability = 70;
  brandability += length <= 6 ? 18 : length <= 9 ? 12 : length <= 12 ? 5 : length <= 15 ? -4 : -14;
  brandability += (vr >= 0.30 && vr <= 0.55) ? 8 : -4;
  brandability += syll <= 3 ? 5 : syll === 4 ? 0 : -8;
  brandability -= (consonantRun ? 14 : 0) + digitPenalty + hyphenPenalty + repeatPenalty;
  if (tokens.length > 2) brandability -= 8;
  brandability = clamp(brandability);

  const allTerms = new Set([...tokens, ...keywords.map(k => String(k).toLowerCase())]);
  const commercialHits = [...allTerms].filter(t => COMMERCIAL_TERMS.has(t)).length;
  const commercial = clamp(34 + Math.min(4, commercialHits) * 13 + (tokens.length === 2 ? 8 : 0));

  const normalizedIndustry = Object.keys(INDUSTRY_TERMS).find(k => k.toLowerCase() === String(industry).toLowerCase());
  const industryTerms = INDUSTRY_TERMS[normalizedIndustry] || [];
  const industryHits = tokens.filter(t => industryTerms.includes(t)).length;
  const keywordHits = tokens.filter(t => keywords.some(k => String(k).toLowerCase() === t)).length;
  // These are linguistic relevance proxies, not live search-volume or market-demand measurements.
  const marketDemand = clamp(38 + Math.min(3, industryHits) * 13 + Math.min(2, keywordHits) * 8);
  const memorability = clamp(45 + (length <= 8 ? 22 : length <= 11 ? 12 : -5) + (syll <= 3 ? 15 : 0) + (consonantRun ? -18 : 0) + (digitPenalty ? -18 : 0) + (hyphenPenalty ? -25 : 0));
  const lengthScore = clamp(length <= 4 ? 100 : length <= 6 ? 95 : length <= 8 ? 85 : length <= 10 ? 72 : length <= 12 ? 58 : length <= 15 ? 40 : 20);
  const growthContext = normalizedIndustry && HIGH_GROWTH_PROXY.has(normalizedIndustry.toLowerCase()) ? 72 : 55;
  const industryGrowth = clamp(growthContext + (industryHits ? 8 : 0));
  const seo = clamp(36 + Math.min(3, keywordHits) * 20 + (tokens.length === 2 ? 4 : 0));
  const extensionQuality = TLD_SCORES[tld] ?? 45;
  // No trademark provider is queried in this build; risk is NOT_CHECKED and therefore neutral in the weighted score.
  const legalSafetyProxy = 50;
  const weights = strategy === 'quick'
    ? { brandability:.18, commercial:.24, demand:.18, memorability:.08, length:.12, growth:.08, seo:.05, extension:.02, legal:.05 }
    : strategy === 'hold'
      ? { brandability:.13, commercial:.17, demand:.20, memorability:.08, length:.07, growth:.20, seo:.05, extension:.05, legal:.05 }
      : { brandability:.20, commercial:.20, demand:.15, memorability:.10, length:.10, growth:.10, seo:.05, extension:.05, legal:.05 };
  const score = clamp(
    brandability * weights.brandability + commercial * weights.commercial + marketDemand * weights.demand +
    memorability * weights.memorability + lengthScore * weights.length + industryGrowth * weights.growth +
    seo * weights.seo + extensionQuality * weights.extension + legalSafetyProxy * weights.legal
  );
  const tier = score >= 90 ? 'Exceptional Opportunity' : score >= 80 ? 'High Potential' : score >= 70 ? 'Good Opportunity' : score >= 60 ? 'Moderate Potential' : 'Low Priority';

  const buyerProfiles = [];
  if (normalizedIndustry) buyerProfiles.push(`${normalizedIndustry} startups and product teams`);
  if (commercial >= 65) buyerProfiles.push('SaaS founders and online businesses');
  if (brandability >= 75) buyerProfiles.push('Agencies and brand studios');
  if (!buyerProfiles.length) buyerProfiles.push('Early-stage founders exploring this naming territory');
  const pros = [];
  if (length <= 10) pros.push('Compact name with manageable typing effort');
  if (brandability >= 75) pros.push('Good pronunciation and brand-shape signals');
  if (commercial >= 60) pros.push('Contains commercial or category-relevant language');
  if (extensionQuality >= 70) pros.push(`The .${tld} extension has a stronger naming profile in this heuristic`);
  const cons = [];
  if (length > 12) cons.push('Longer than the typical compact brandable target');
  if (consonantRun) cons.push('Pronunciation may be less immediate');
  if (tld !== 'com') cons.push('Alternative TLD may have lower resale liquidity than .com');
  if (!tokens.length || tokens.every(t => !COMMERCIAL_TERMS.has(t))) cons.push('No strong commercial keyword signal detected');
  return {
    total: score, tier,
    breakdown: { brandability, commercialPotential: commercial, marketDemandProxy: marketDemand, memorability, length: lengthScore, industryGrowthProxy: industryGrowth, seoRelevance: seo, extensionQuality, legalSafetyNeutral: legalSafetyProxy },
    legalRisk: 'NOT CHECKED', valuationStatus: 'NO_VERIFIED_COMPS', valuation: null,
    buyerProfiles, pros, cons,
    explanation: `Scor determinist bazat pe euristici de nume, lungime, fonetică, termeni comerciali și potrivire semantică; ponderi ajustate pentru strategia ${strategy}. Cererea și creșterea sunt proxy-uri, nu volume de căutare sau dovezi de piață.`
  };
}

export function classifyRegistrarResult(provider, raw, domain) {
  const now = new Date().toISOString();
  if (!raw || raw.error) return base(domain, 'ERROR', provider, now, raw?.error || 'Empty provider response');
  if (provider === 'porkbun') {
    if (raw.sandbox === true || raw.mock === true) return base(domain, 'UNVERIFIED', 'Porkbun', now, 'Sandbox/mock response is not live production availability evidence');
    const r = raw.response || raw;
    const avail = String(r.avail ?? r.available ?? '').toLowerCase();
    const explicitlyPremium = r.premium === true || r.isPremium === true || r.isPremiumName === true || String(r.priceType || '').toLowerCase() === 'premium';
    let status = 'UNVERIFIED';
    if (['yes','true','available'].includes(avail)) status = explicitlyPremium ? 'PREMIUM' : 'AVAILABLE';
    else if (['no','false','unavailable'].includes(avail)) {
      const reason = String(r.reason || r.description || r.message || '').toLowerCase();
      if (/reserv|restrict|blocked|not eligible/.test(reason)) status = 'RESERVED';
      else if (/already registered|already taken|registered domain|domain is taken|^registered$/.test(reason)) status = 'REGISTERED';
      else status = 'UNVERIFIED';
    }
    const reg = numeric(r.price ?? r.registrationPrice ?? r.cost);
    const renewal = numeric(r.additional?.renewal?.price ?? r.renewalPrice ?? r.additional?.renewalPrice);
    return { domain, status, provider: 'Porkbun', checkedAt: now, evidence: 'Porkbun API /domain/checkDomain registry availability response', registrationPrice: reg, renewalPrice: renewal, currency: 'USD', premium: explicitlyPremium, rawMessage: r.message || raw.message || null, lastStatus: raw.status || null };
  }
  if (provider === 'godaddy') {
    const definitive = raw.definitive === true;
    const available = raw.available === true;
    const prices = Array.isArray(raw.prices) ? raw.prices : [];
    const first = prices.find(p => p.period === 1) || prices[0] || {};
    const reg = numeric(first.price?.value, 100);
    const renewal = numeric(first.renewalPrice?.value, 100);
    const status = !definitive ? 'UNVERIFIED' : available ? 'AVAILABLE' : 'REGISTERED';
    return { domain, status, provider: 'GoDaddy', checkedAt: now, evidence: definitive ? 'GoDaddy API v3 definitive availability result' : 'GoDaddy API v3 indicative result; definitive=false', registrationPrice: reg, renewalPrice: renewal, currency: first.price?.currencyCode || 'USD', premium: false, rawMessage: raw.message || null };
  }
  return base(domain, 'UNVERIFIED', provider, now, 'Provider response could not be normalized');
}
function numeric(value, divisor = 1) { const n = Number(value); return Number.isFinite(n) ? n / divisor : null; }
function base(domain, status, provider, checkedAt, error = null) { return { domain, status, provider, checkedAt, evidence: null, registrationPrice: null, renewalPrice: null, currency: null, error }; }

export function generateCandidates({ keywords = [], extensions = ['com'], count = 50, style = 'brandable', industry = 'General' }) {
  const cleanKeywords = keywords.map(k => String(k).toLowerCase().replace(/[^a-z0-9]/g,'')).filter(k => k.length >= 2 && k.length <= 18).slice(0, 12);
  const ext = extensions.map(e => String(e).replace(/^\./,'').toLowerCase()).filter(e => /^[a-z]{2,24}$/.test(e)).slice(0, 12);
  const roots = cleanKeywords.length ? cleanKeywords : (INDUSTRY_TERMS[industry] || ['brand','cloud','nova','bright','flow']);
  const left = ['nova','bright','nexa','orbit','vanta','luma','zen','hyper','next','pure','prime','quant','swift','true','blue','core','pixel','nimbus','vertex','zenith','spark'];
  const right = ['ly','ora','ify','flow','nest','pilot','forge','stack','works','labs','hub','base','wave','path','wise','loop','grid','mint','spark','craft','scope','vault'];
  const out = new Set();
  const add = (name) => { if (name && name.length >= 3 && name.length <= 22 && /^[a-z0-9]+$/.test(name)) out.add(name); };
  for (const k of roots) {
    add(k);
    for (const s of right) { add(k + s); add(s + k); }
    for (const p of left) { add(p + k); }
  }
  if (style !== 'keyword') {
    for (const p of left) for (const s of right) add(p + s);
    for (const a of roots) for (const b of roots) if (a !== b) add(a + b);
  }
  const names = [...out].sort((a,b) => {
    const sa = scoreDomain(`${a}.com`, { industry, keywords: roots }).total;
    const sb = scoreDomain(`${b}.com`, { industry, keywords: roots }).total;
    return sb - sa || a.length - b.length;
  });
  const result = [];
  for (const name of names) {
    for (const tld of ext) {
      result.push(`${name}.${tld}`);
      if (result.length >= count) return result;
    }
  }
  return result;
}
