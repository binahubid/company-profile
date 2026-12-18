import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url),ts=require('typescript');
const source=await readFile(fileURLToPath(new URL('../src/lib/program-journey-url.ts',import.meta.url)),'utf8');
const scope={URL,exports:{}};
vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,scope);
const build=scope.exports.programJourneyUrl;
const incoming='https://binahub.id/id/?utm_source=email&utm_campaign=program&email=person@example.invalid&token=private&utm_content=person@example.invalid';
for(const destination of ['/id/rekomendasi-program','https://app.binahub.id/discovery']){
 const target=new URL(build(destination,incoming));
 assert.equal(target.searchParams.get('utm_source'),'email');assert.equal(target.searchParams.get('utm_campaign'),'program');
 assert.equal(target.searchParams.get('email'),null);assert.equal(target.searchParams.get('token'),null);assert.equal(target.searchParams.get('utm_content'),null);
}
const id='11111111-1111-4111-8111-111111111111';
assert.equal(new URL(build('/id/rekomendasi-program','https://binahub.id/?bh_journey='+id)).searchParams.get('bh_journey'),id);
assert.equal(new URL(build('/id/rekomendasi-program','https://binahub.id/?bh_journey=private')).searchParams.get('bh_journey'),null);
console.log('PASS: program entry attribution, internal and app handoff, no private query data.');
const readModule = async (name, dependencies = {}, globals = {}) => {
 const code = await readFile(new URL('../src/lib/' + name + '.ts', import.meta.url), 'utf8');
 const env = { URL, URLSearchParams, ...globals, exports: {}, require: id => dependencies[id] };
 vm.runInNewContext(ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, env);
 return env.exports;
};
const referral = await readModule('inbound-referral');
const attribution = await readModule('attribution', { './inbound-referral': referral });
const chatgpt = attribution.readPageAttribution('https://binahub.id/id/pricing', 'https://chat.openai.com/c/private');
assert.equal(chatgpt.utmSource, 'chatgpt.com');
assert.equal(chatgpt.utmMedium, 'ai_referral');
assert.equal(attribution.readPageAttribution('https://binahub.id/?utm_source=newsletter', 'https://chatgpt.com').utmSource, 'newsletter');
assert.equal(attribution.readPageAttribution('https://binahub.id/', '').utmSource, undefined);
assert.equal(attribution.readPageAttribution('https://binahub.id/?utm_source=chatgpt.com', '').utmMedium, 'ai_referral');

const storage = new Map(), events = [];
const window = { localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) }, location: {} };
const setLocation = url => { window.location = new URL(url); };
setLocation('https://binahub.id/id/?utm_source=linkedin&utm_medium=social&utm_campaign=program');
const journey = await readModule('inbound-journey', {
 '@/lib/public-api': { appApiUrl: path => path }, '@/lib/attribution': attribution,
}, {
 window, localStorage: window.localStorage, document: { referrer: 'https://chatgpt.com' }, crypto: globalThis.crypto,
 fetch: async (_url, options) => {
  const event = JSON.parse(options.body);
  events.push(event);
  return { ok: true, json: async () => ({ success: true, journeyId: event.journeyId }) };
 },
});
await journey.recordInboundJourneyEvent('landing_view');
setLocation('https://binahub.id/id/rekomendasi-program/');
const handoff = new URL(journey.withInboundJourney('https://app.binahub.id/discovery'));
assert.equal(handoff.searchParams.get('bh_journey'), events[0].journeyId);
assert.equal(events[0].attribution.utmCampaign, 'program');
await journey.recordInboundJourneyEvent('landing_view');
assert.equal(events[1].journeyId, events[0].journeyId);
setLocation('https://binahub.id/id/?utm_source=instagram&utm_campaign=another');
await journey.recordInboundJourneyEvent('landing_view');
assert.notEqual(events[2].journeyId, events[0].journeyId);
console.log('PASS: automatic AI attribution, campaign precedence and visit continuity across form handoff.');
