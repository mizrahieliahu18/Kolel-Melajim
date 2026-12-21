const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('public/app.js','utf8');
const start=source.indexOf('function devicePosition()');
const end=source.indexOf('\n})}',start)+4;
assert.ok(start>=0&&end>start);
const fn=source.slice(start,end);
(async()=>{
 for(const [code,expected] of [[1,'denied'],[2,'unavailable'],[3,'timeout'],[99,'unavailable']]){
  const context=vm.createContext({navigator:{geolocation:{getCurrentPosition(success,failure,options){assert.equal(options.maximumAge,0);assert.equal(options.enableHighAccuracy,true);failure({code})}}}});
  await assert.rejects(vm.runInContext(fn+';devicePosition()',context),error=>error.locationCode===expected);
 }
 await assert.rejects(vm.runInNewContext(fn+';devicePosition()',{navigator:{}}),error=>error.locationCode==='unsupported');
 const position=await vm.runInNewContext(fn+';devicePosition()',{navigator:{geolocation:{getCurrentPosition(success){success({coords:{latitude:19,longitude:-99,accuracy:10}})}}}});
 assert.equal(position.lat,19);assert.equal(position.lon,-99);assert.equal(position.accuracy,10);
 console.log('PASS location: permission denied, position unavailable, timeout, unknown, unsupported and fresh successful coordinates.');
})().catch(error=>{console.error(error);process.exitCode=1});
