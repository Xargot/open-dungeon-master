import assert from 'node:assert/strict';
import {openWorld} from './lib/enforce-world.mjs';
import {suite} from './lib/enforce-harness.mjs';
import {combatKit,TRAINED} from './lib/enforce-combat.mjs';
const {test,finish}=suite('test-actor-sex');
const world=await openWorld();
const kit=await combatKit(world);
const {getEnemy,renameEnemy,patchEnemyHp}=await import('../src/lib/db/encounters.ts');
const {writeEnemyForm}=await import('../src/lib/db/enemy-form.ts');
const {upsertNpc}=await import('../src/lib/db/npcs.ts');
const {insertToken}=await import('../src/lib/db/battle-maps.ts');
const {buildPlayerMapView}=await import('../src/lib/battlemap/view.ts');
const {boardSnapshot}=await import('../src/lib/addons/board-bridge.ts');
const {actorSex}=await import('../src/lib/actor-sex.ts');
world.addHero({class:'fighter',level:5,proficiencies:TRAINED});
await world.beginFight([{monster:'bandit',name:'Woman',sex:'Female',cr:0.125},{monster:'bandit',name:'Man',sex:'Male',cr:0.125},{monster:'bandit',count:3,cr:0.125}]);
kit.openField();
const enemies=world.enemies();
await test('automatic assignment is stable from saved IDs and explicit values win',()=>{
  assert.equal(new Set(Array.from({length:16},(_,i)=>actorSex('actor-'+i))).size,2);
  assert.equal(actorSex('same'),actorSex('same'));
  assert.equal(actorSex('same','Female'),'Female');
  assert.equal(actorSex('same','Male'),'Male');
});
await test('real enemy creation stores explicit sex and assigns stable automatic values',()=>{
  assert.equal(enemies[0].stats.sex,'Female');
  assert.equal(enemies[1].stats.sex,'Male');
  for(const enemy of enemies) assert(['Male','Female'].includes(enemy.stats.sex));
});
await test('stored sex survives reload, renaming, damage and form replacement',()=>{
  const enemy=enemies[0];
  renameEnemy(enemy.id,'Renamed');patchEnemyHp(enemy.id,Math.max(1,enemy.currentHp-1),'alive');
  const form={...enemy.stats};delete form.sex;
  writeEnemyForm(enemy.id,form);
  assert.equal(getEnemy(enemy.id).stats.sex,'Female');
});
await test('NPCs and enemies carry authoritative sex through the real projection and addon bridge',()=>{
  const npc=upsertNpc({campaignId:world.campaignId,name:'Scout Ada',gender:'Female'});
  const male=upsertNpc({campaignId:world.campaignId,name:'Scout Ben',gender:'Male'});
  const unknown=upsertNpc({campaignId:world.campaignId,name:'Scout Ari'});
  const tokens=[npc,male,unknown].map((n,i)=>insertToken({mapId:kit.map().id,campaignId:world.campaignId,kind:'npc',refId:n.id,name:n.name,x:2+i,y:2}));
  const hidden=insertToken({mapId:kit.map().id,campaignId:world.campaignId,kind:'npc',refId:'npc:hidden',name:'Secret',x:8,y:8,hidden:true});
  const prop=insertToken({mapId:kit.map().id,campaignId:world.campaignId,kind:'prop',refId:'prop:crate',name:'Crate',x:7,y:7});
  const project=()=>buildPlayerMapView(world.campaignId,world.owner.id,{fullVision:true});
  const view=project(),snap=boardSnapshot(view,'combat-tabletop',{canDirect:true,appearance:'miniatures'});
  assert.equal(snap.tokens.find(t=>t.id===tokens[0].id).sex,'Female');
  assert.equal(snap.tokens.find(t=>t.id===tokens[1].id).sex,'Male');
  const assigned=snap.tokens.find(t=>t.id===tokens[2].id).sex;
  assert(['Male','Female'].includes(assigned));
  assert.equal(project().tokens.find(t=>t.id===tokens[2].id).sex,assigned);
  assert.equal(snap.tokens.find(t=>t.id===prop.id).sex,undefined,'props have no automatic sex');
  for(const token of snap.tokens.filter(t=>t.kind==='enemy')) assert.equal(token.sex,getEnemy(view.tokens.find(t=>t.id===token.id).refId).stats.sex);
  const player=buildPlayerMapView(world.campaignId,world.owner.id);
  assert(!player.tokens.some(t=>t.id===hidden.id),'hidden NPC metadata never leaves its viewer projection');
});
await test('invalid explicit sex is refused instead of silently assigning a different value',async()=>{
  const before=world.enemies().length;
  const out=await world.invoke('add_enemies',{enemies:[{monster:'bandit',sex:'invalid'}]});
  assert.equal(out.ok,false);
  assert.equal(world.enemies().length,before);
});
await test('an unlinked NPC keeps its automatic sex when a same-name cast entry is registered',()=>{
  const token=insertToken({mapId:kit.map().id,campaignId:world.campaignId,kind:'npc',refId:'npc:independent',name:'Newcomer',x:6,y:2});
  const projected=()=>buildPlayerMapView(world.campaignId,world.owner.id,{fullVision:true}).tokens.find(t=>t.id===token.id).sex;
  const before=projected();
  upsertNpc({campaignId:world.campaignId,name:'Newcomer',gender:before==='Female'?'Male':'Female'});
  assert.equal(projected(),before,'display names must not change an existing actor identity');
});
await kit.endFight();world.close();finish();
