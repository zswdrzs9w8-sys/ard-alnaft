import {spawn} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import './questions.js';

const port = 4317, base = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ['server.mjs'], {
  env: {...process.env, PORT: String(port), OIL_TEST_FAST: '1'}, stdio: ['ignore', 'pipe', 'inherit']
});
const bank = Object.values(globalThis.QUESTION_BANK).flat();
const correct = question => bank.find(item => item.id === question.id).c;
const byLevel = level => globalThis.QUESTION_BANK[level].map(item => item.id);
assert.equal(bank.length, 240);
assert.equal(new Set(bank.map(item => item.id)).size, bank.length);
assert.equal(new Set(bank.map(item => item.q)).size, bank.length);
assert.ok(bank.every(item => item.a.length === 4 && new Set(item.a).size === 4 && item.a[item.c]));

async function call(action, data = {}, expected = 200) {
  const response = await fetch(base + '/api/game', {
    method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({action,...data})
  });
  const payload = await response.json();
  assert.equal(response.status, expected, `${action}: ${payload.error || response.status}`);
  return payload;
}
const act = ({code,token}, action, args, status) => call(action, {code,token,...args}, status);
async function phase(player, name) {
  for (let attempt = 0; attempt < 85; attempt++) {
    const state = await act(player,'state');
    if (state.phase === name) return state;
    await wait(25);
  }
  assert.fail(`Did not enter ${name}`);
}
async function room(count, mode, usedQuestionIds = []) {
  const host = await call('create',{name:'قبطان 1',mode,usedQuestionIds},201);
  const players = [host];
  for (let i = 1; i < count; i++) {
    const joined = await call('join',{code:host.code,name:`قبطان ${i+1}`},201);
    players.push({code:host.code,token:joined.token});
  }
  await act(host,'start');
  for (const player of players) await act(player,'chooseShip',{ship:'energy'});
  return players;
}
async function every(players, action) {
  for (const player of players) await act(player,action);
}
async function middle(players, target) {
  await phase(players[0],'auctionResult');
  await every(players,'auctionSeen');
  await phase(players[0],'mission');
  await every(players,'missionRead');
  return phase(players[0],target);
}

try {
  await once(child.stdout,'data');
  const four = await room(4,'challenge');
  assert.equal((await phase(four[0],'auction')).auction.lands.length,6);
  const ten = await room(10,'challenge');
  assert.equal((await phase(ten[0],'auction')).auction.lands.length,12);
  const players = await room(2,'questions');
  const [one,two] = players;
  assert.equal((await phase(one,'auction')).auction.lands.length,4);
  await act(one,'advance',{},403);
  await act(one,'bid',{landIndex:0,amount:199},400);
  await act(one,'bid',{landIndex:0,amount:375.5},400);
  await act(one,'bid',{landIndex:0,amount:375,round:2},409);
  let state = await act(one,'bid',{landIndex:0,amount:375,round:1});
  assert.equal(state.me.cash,4625);
  assert.equal((await act(one,'bid',{landIndex:0,amount:550})).me.cash,4450);
  assert.equal((await act(one,'bid',{landIndex:0,amount:550})).me.cash,4450);
  await act(one,'bid',{landIndex:0,amount:450},409);
  await act(two,'bid',{landIndex:0,amount:400});
  await act(one,'bid',{landIndex:1,amount:300});
  await act(one,'bid',{landIndex:2,amount:600},409);
  state = await act(two,'state');
  assert.equal(state.auction.offers.length,1);
  assert.equal(state.auction.results.length,0);
  state = await phase(two,'auctionResult');
  assert.deepEqual(state.auction.results[0].bids.map(b=>b.amount),[550,400]);
  assert.equal(state.auction.results[0].name,'قبطان 1');
  assert.equal(state.auction.results[2].skipped,true);
  assert.equal(state.me.cash,4600);

  await middle(players,'questions');
  const q1 = (await act(one,'chooseQuestion',{level:'hard'})).me.question;
  const q2 = (await act(two,'chooseQuestion',{level:'hard'})).me.question;
  assert.notEqual(q1.id,q2.id);
  assert.equal(q1.c,undefined);
  const answer = await act(one,'answerQuestion',{choice:correct(q1)});
  assert.equal(answer.me.questionReward,5000);
  await act(two,'answerQuestion',{choice:correct(q2)});
  await every(players,'readyPhase');
  await phase(one,'market');
  let first = await act(one,'state');
  let second = await act(two,'state');
  const idTwo = second.me.id;

  await act(one,'createTrade',{to:idTwo,give:'oil',giveQty:1,want:'cash',wantQty:null},400);
  first = await act(one,'createTrade',{to:idTwo,give:'oil',giveQty:1,want:'cash',wantQty:480});
  second = await act(two,'state');
  const trade = second.me.incomingTrades[0];
  const beforeOne = first.me, beforeTwo = second.me;
  second = await act(two,'respondTrade',{tradeId:trade.id,accept:true});
  first = await act(one,'state');
  assert.equal(first.me.cash,beforeOne.cash+480);
  assert.equal(second.me.cash,beforeTwo.cash-480);
  assert.equal(first.me.res.oil,beforeOne.res.oil-1);
  assert.equal(second.me.res.oil,beforeTwo.res.oil+1);
  await act(two,'respondTrade',{tradeId:trade.id,accept:true},404);
  second = await act(two,'createTrade',{to:first.me.id,give:'cash',giveQty:150,want:'gas',wantQty:1});
  first = await act(one,'state');
  const reverse = first.me.incomingTrades[0];
  await act(one,'respondTrade',{tradeId:reverse.id,accept:true});
  const boxBefore = await act(two,'state');
  const box = await act(two,'buyBox');
  assert.ok(['empty','oil','gas','gold','iron'].includes(box.me.lastBox.type));
  assert.equal(box.boxPrice,3000);
  assert.ok(box.me.rewards.some(reward=>reward.kind==='box'&&reward.source==='السوق'));
  const earned = box.me.rewards.filter(reward=>reward.kind==='mission'&&!boxBefore.me.rewards.some(earlier=>earlier.id===reward.id));
  assert.equal(box.me.cash,boxBefore.me.cash-3000+earned.reduce((sum,reward)=>sum+reward.cash,0));
  const otherRewardIds = new Set(first.me.rewards.map(reward=>reward.id));
  assert.ok(box.me.rewards.every(reward=>!otherRewardIds.has(reward.id)));
  await every(players,'finishPhase');
  await phase(one,'stocks');
  await every(players,'finishPhase');
  const news = await phase(one,'news');
  assert.ok(news.news.length>=4);
  assert.ok(news.news.some(article=>article.includes('المقايضة')));

  const partial = await room(2,'questions',[...byLevel('hard'),...byLevel('easy').slice(0,-1)]);
  state = await middle(partial,'questions');
  assert.deepEqual(state.questionLevels,['easy','medium']);
  await act(partial[0],'chooseQuestion',{level:'hard'},409);
  const remaining = await act(partial[0],'chooseQuestion',{level:'easy'});
  assert.equal(remaining.me.question.id,byLevel('easy').at(-1));
  await act(partial[1],'chooseQuestion',{level:'easy'},409);
  const exhausted = await room(2,'questions',bank.map(item=>item.id));
  state = await middle(exhausted,'questionResult');
  assert.equal(state.me.question,null);
  assert.equal(state.usedQuestionIds.length,0);

  const challenge = await middle(four,'challenge');
  assert.ok(['cargoSort','theft'].includes(challenge.challenge.type));
  for(const [index,player] of four.entries()) await act(player,'submitChallenge',{success:true,duration:6200+index});
  assert.equal((await act(four[0],'state')).me.challengeReward,5000);

  let demo;
  for (let attempt=0;attempt<90;attempt++){
    const candidate=await call('demo',{difficulty:'easy',mode:'questions'},201);
    if (candidate.state.me.mission.title==='بطل الميناء') {demo=candidate;break;}
  }
  assert.ok(demo);
  await act(demo,'chooseShip',{ship:'energy'});
  state = await middle([demo],'questions');
  assert.equal(state.me.missionDone,false);
  state = await act(demo,'chooseQuestion',{level:'easy'});
  state = await act(demo,'answerQuestion',{choice:correct(state.me.question)});
  assert.equal(state.me.missionDone,true);
  assert.deepEqual(state.me.rewards.map(reward=>reward.kind),['mission','box']);
  assert.equal(state.me.rewards[0].cash,2500);
  assert.equal(state.me.rewards[0].cargo.gold,2);
  console.log('Verified 240 unique questions and exhaustion, 2/4/10-player auctions, sealed bid history, cash trades both ways, box, mission, challenge, and news.');
} finally {
  child.kill('SIGTERM');
}
