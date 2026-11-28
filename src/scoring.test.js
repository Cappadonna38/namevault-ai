import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreDomain, classifyRegistrarResult, generateCandidates } from './scoring.js';

test('scoreDomain returns an explainable 0-100 weighted score', () => {
  const result = scoreDomain('brightcloud.com', { industry:'SaaS', keywords:['cloud'] });
  assert.ok(result.total >= 0 && result.total <= 100);
  assert.equal(result.legalRisk, 'NOT CHECKED');
  assert.equal(result.valuationStatus, 'NO_VERIFIED_COMPS');
  assert.ok(Object.keys(result.breakdown).length >= 8);
});

test('Porkbun explicit positive availability is AVAILABLE and preserves pricing', () => {
  const result = classifyRegistrarResult('porkbun', {
    status:'SUCCESS',
    response:{ avail:'yes', price:'11.81', additional:{ renewal:{ price:'11.81' } } }
  }, 'brightcloud.com');
  assert.equal(result.status, 'AVAILABLE');
  assert.equal(result.registrationPrice, 11.81);
  assert.equal(result.renewalPrice, 11.81);
});

test('Porkbun unavailable without a reason remains UNVERIFIED, not falsely REGISTERED', () => {
  const result = classifyRegistrarResult('porkbun', { response:{ avail:'no' } }, 'example.com');
  assert.equal(result.status, 'UNVERIFIED');
});

test('Porkbun explicit restriction and registered reasons are classified separately', () => {
  assert.equal(classifyRegistrarResult('porkbun', { response:{ avail:'no', reason:'reserved by registry' } }, 'x.example').status, 'RESERVED');
  assert.equal(classifyRegistrarResult('porkbun', { response:{ avail:'no', reason:'domain already registered' } }, 'x.example').status, 'REGISTERED');
});

test('GoDaddy indicative positive availability stays UNVERIFIED', () => {
  const result = classifyRegistrarResult('godaddy', { available:true, definitive:false, prices:[{ period:1, price:{ value:1181, currencyCode:'USD' }, renewalPrice:{value:2299,currencyCode:'USD'} }] }, 'brightcloud.com');
  assert.equal(result.status, 'UNVERIFIED');
  assert.equal(result.registrationPrice, 11.81);
});

test('GoDaddy definitive result can be classified', () => {
  assert.equal(classifyRegistrarResult('godaddy', { available:true, definitive:true }, 'brightcloud.com').status, 'AVAILABLE');
  assert.equal(classifyRegistrarResult('godaddy', { available:false, definitive:true }, 'taken.com').status, 'REGISTERED');
});

test('candidate generator creates syntactically valid names and extensions', () => {
  const names = generateCandidates({ keywords:['cloud','agent'], extensions:['com','ai'], count:20, style:'brandable', industry:'Artificial Intelligence' });
  assert.ok(names.length > 0 && names.length <= 20);
  assert.ok(names.every(name => /^[a-z0-9]+\.(com|ai)$/.test(name)));
});

test('investment strategy adjusts scoring weights without breaking score bounds', () => {
  const domain = 'futureautomation.com';
  const brand = scoreDomain(domain, { industry:'Automation', strategy:'brand' });
  const quick = scoreDomain(domain, { industry:'Automation', strategy:'quick' });
  const hold = scoreDomain(domain, { industry:'Automation', strategy:'hold' });
  for (const item of [brand, quick, hold]) assert.ok(item.total >= 0 && item.total <= 100);
  assert.match(quick.explanation, /quick/);
  assert.match(hold.explanation, /hold/);
});

test('Porkbun sandbox and mock records can never become AVAILABLE', () => {
  assert.equal(classifyRegistrarResult('porkbun', { sandbox:true, response:{ avail:'yes' } }, 'demo.com').status, 'UNVERIFIED');
  assert.equal(classifyRegistrarResult('porkbun', { mock:true, response:{ avail:'yes' } }, 'demo.com').status, 'UNVERIFIED');
});
