// What follows from a chapter starting and ending, from days turning and from offers ending, in each of their
// ways (town-gko.3): every event and log row with who it is told to, in order and with all its fields, the
// offers kept for the page, the board written and the coins kept of who leaves. What is expected was printed by
// the code from before transitions were set apart from what follows them.
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { STACK_KINDS } from './stacks';
import { setStored, storeHolds } from './stores';
import { OFFER_MS } from './trades';

type Town = ReturnType<typeof coinsTown>;

/** Runs steps on a town, and writes down all that came of each. */
function script(t: Town) {
  const lines: string[] = [];
  // An item of an offer, in short; one with any other field stays as it is.
  const written = (data: unknown) => JSON.stringify(data).replace(/\{"what":"(\w+)","count":(\d+),"when":"now"\}/g, '<$2 $1>');
  const say = (what: string) => {
    const { events = [], trades = [], board, keptCoins = [], world } = t.game.takeDiff();
    // Needs run down by themselves, and what everyone is worth has a test of its own (worth.test.ts): neither has anything to do with it.
    const told = events.filter(({ data }) => !['hunger', 'energy', 'social', 'mood', 'feeling', 'netWorth'].includes(data.kind));
    lines.push(
      `# ${what}`,
      ...told.map(({ data, to }) => `[${to.join(' ')}] ${written(data)}`),
      ...trades.map((trade) => `trade ${written(trade)}`),
      ...(board ? [`board ${written(board)}`] : []),
      ...keptCoins.map((kept) => `kept ${written(kept)}`),
      `= ${written({ coins: world.players.map((p) => p.coins), chapter: world.chapter, offers: world.offers?.map((o) => o.id) })}`,
    );
  };
  const send = (name: string, args: object = {}) => say(`${name} ${written(args)}: ${t.attempt(name, args)}`);
  const pass = (ms: number, what: string) => {
    t.pass(ms);
    say(what);
  };
  return { lines, send, pass, say };
}

const CHAPTERS = `
# endChapter {}: No chapter is running
= {"coins":[7,3,null]}
# setClock {"phase":"morning"}: done
[p:1] {"kind":"timeOfDay","phase":"morning"}
[] {"kind":"dayEnded","day":10,"next":11,"coins":[{"character":"human p:1","coins":7},{"character":"human p:2","coins":3}]}
board {"asOf":"morning","held":[{"character":"human p:1","coins":7},{"character":"human p:2","coins":3}]}
= {"coins":[7,3,null]}
# startChapter {}: done
[p:1] {"kind":"chapter","playerId":"p:1","what":"began","day":1,"days":168}
[p:2] {"kind":"chapter","playerId":"p:2","what":"began","day":1,"days":168}
board {"asOf":"start","held":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0}]}
= {"coins":[0,0,null],"chapter":{"id":1000,"firstDay":11,"days":168,"nutrition":true}}
# startChapter {}: A chapter is running
= {"coins":[0,0,null],"chapter":{"id":1000,"firstDay":11,"days":168,"nutrition":true}}
# setClock {"phase":"night"}: done
[p:1] {"kind":"timeOfDay","phase":"night"}
= {"coins":[0,0,null],"chapter":{"id":1000,"firstDay":11,"days":168,"nutrition":true}}
# setClock {"phase":"morning"}: done
[p:1] {"kind":"timeOfDay","phase":"morning"}
[] {"kind":"dayEnded","day":11,"next":12,"coins":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0}]}
board {"asOf":"morning","held":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0}]}
= {"coins":[0,0,null],"chapter":{"id":1000,"firstDay":11,"days":168,"nutrition":true}}
# setCoins {"playerId":"p:1","coins":12}: done
= {"coins":[12,0,null],"chapter":{"id":1000,"firstDay":11,"days":168,"nutrition":true}}
# writeBoard {}: done
board {"asOf":"now","held":[{"character":"human p:1","coins":12},{"character":"human p:2","coins":0}]}
= {"coins":[12,0,null],"chapter":{"id":1000,"firstDay":11,"days":168,"nutrition":true}}
# setChapterDay {"day":169}: Can't make it day 169
= {"coins":[12,0,null],"chapter":{"id":1000,"firstDay":11,"days":168,"nutrition":true}}
# setChapterDay {"day":166}: done
= {"coins":[12,0,null],"chapter":{"id":1000,"firstDay":-153,"days":168,"nutrition":true}}
# startDay {}: done
= {"coins":[12,0,null],"chapter":{"id":1000,"firstDay":-153,"days":168,"nutrition":true}}
# a moment
[p:2] {"kind":"wokeUp","playerId":"p:2","reason":"rested","phase":"morning","half":true}
= {"coins":[12,0,null],"chapter":{"id":1000,"firstDay":-153,"days":168,"nutrition":true}}
# startDay {}: done
[] {"kind":"dayEnded","day":12,"next":13,"coins":[{"character":"human p:1","coins":12},{"character":"human p:2","coins":0}]}
board {"asOf":"morning","held":[{"character":"human p:1","coins":12},{"character":"human p:2","coins":0}]}
= {"coins":[12,0,null],"chapter":{"id":1000,"firstDay":-153,"days":168,"nutrition":true}}
# the last moment of day 168
[p:1 p:2] {"kind":"timeOfDay","phase":"night"}
= {"coins":[12,0,null],"chapter":{"id":1000,"firstDay":-153,"days":168,"nutrition":true}}
# the morning after
[p:1 p:2] {"kind":"timeOfDay","phase":"morning"}
[] {"kind":"dayEnded","day":13,"next":14,"coins":[{"character":"human p:1","coins":12},{"character":"human p:2","coins":0}]}
[p:1] {"kind":"chapter","playerId":"p:1","what":"lastDay","day":168,"days":168}
[p:2] {"kind":"chapter","playerId":"p:2","what":"lastDay","day":168,"days":168}
board {"asOf":"morning","held":[{"character":"human p:1","coins":12},{"character":"human p:2","coins":0}]}
= {"coins":[12,0,null],"chapter":{"id":1000,"firstDay":-153,"days":168,"nutrition":true}}
# writeBoard {}: done
board {"asOf":"now","held":[{"character":"human p:1","coins":12},{"character":"human p:2","coins":0}]}
= {"coins":[12,0,null],"chapter":{"id":1000,"firstDay":-153,"days":168,"nutrition":true}}
# setClock {"phase":"morning"}: done
[] {"kind":"dayEnded","day":14,"next":15,"coins":[{"character":"human p:1","coins":12},{"character":"human p:2","coins":0}]}
[p:1] {"kind":"chapter","playerId":"p:1","what":"ended","coins":12}
[p:2] {"kind":"chapter","playerId":"p:2","what":"ended","coins":0}
board {"asOf":"end","held":[{"character":"human p:1","coins":12},{"character":"human p:2","coins":0}]}
= {"coins":[12,0,null],"chapter":{"id":1000,"firstDay":-153,"days":168,"nutrition":true,"ended":true}}
# endChapter {}: No chapter is running
= {"coins":[12,0,null],"chapter":{"id":1000,"firstDay":-153,"days":168,"nutrition":true,"ended":true}}
# setChapterDay {"day":1}: Can't make it day 1
= {"coins":[12,0,null],"chapter":{"id":1000,"firstDay":-153,"days":168,"nutrition":true,"ended":true}}
# startChapter {}: done
[p:1] {"kind":"chapter","playerId":"p:1","what":"began","day":1,"days":168}
[p:2] {"kind":"chapter","playerId":"p:2","what":"began","day":1,"days":168}
board {"asOf":"start","held":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0}]}
= {"coins":[0,0,null],"chapter":{"id":3601001,"firstDay":15,"days":168,"nutrition":true}}
# setCoins {"playerId":"p:2","coins":1}: done
= {"coins":[0,1,null],"chapter":{"id":3601001,"firstDay":15,"days":168,"nutrition":true}}
# endChapter {}: done
[p:1] {"kind":"chapter","playerId":"p:1","what":"ended","coins":0}
[p:2] {"kind":"chapter","playerId":"p:2","what":"ended","coins":1}
board {"asOf":"end","held":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":1}]}
= {"coins":[0,1,null],"chapter":{"id":3601001,"firstDay":15,"days":168,"nutrition":true,"ended":true}}
# startChapter {}: done
[p:1] {"kind":"chapter","playerId":"p:1","what":"began","day":1,"days":168}
[p:2] {"kind":"chapter","playerId":"p:2","what":"began","day":1,"days":168}
board {"asOf":"start","held":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0}]}
= {"coins":[0,0,null],"chapter":{"id":3601002,"firstDay":15,"days":168,"nutrition":true}}
# setChapterDay {"day":167}: done
= {"coins":[0,0,null],"chapter":{"id":3601002,"firstDay":-151,"days":168,"nutrition":true}}
# three days in one step, over its last
[p:1] {"kind":"fellAsleep","playerId":"p:1","on":"ground"}
[p:2] {"kind":"fellAsleep","playerId":"p:2","on":"ground"}
[] {"kind":"dayEnded","day":15,"next":18,"coins":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0}]}
[p:1] {"kind":"chapter","playerId":"p:1","what":"ended","coins":0}
[p:2] {"kind":"chapter","playerId":"p:2","what":"ended","coins":0}
board {"asOf":"end","held":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0}]}
= {"coins":[0,0,null],"chapter":{"id":3601002,"firstDay":-151,"days":168,"nutrition":true,"ended":true}}
# startChapter {}: done
[p:1] {"kind":"chapter","playerId":"p:1","what":"began","day":1,"days":168}
[p:2] {"kind":"chapter","playerId":"p:2","what":"began","day":1,"days":168}
board {"asOf":"start","held":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0}]}
= {"coins":[0,0,null],"chapter":{"id":14401001,"firstDay":18,"days":168,"nutrition":true}}
# setChapterDay {"day":168}: done
= {"coins":[0,0,null],"chapter":{"id":14401001,"firstDay":-149,"days":168,"nutrition":true}}
# setClock {"phase":"morning"}: done
[] {"kind":"dayEnded","day":18,"next":19,"coins":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0}]}
[p:1] {"kind":"chapter","playerId":"p:1","what":"ended","coins":0}
[p:2] {"kind":"chapter","playerId":"p:2","what":"ended","coins":0}
board {"asOf":"end","held":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0}]}
= {"coins":[0,0,null],"chapter":{"id":14401001,"firstDay":-149,"days":168,"nutrition":true,"ended":true}}
# startChapter {}: done
[p:1] {"kind":"chapter","playerId":"p:1","what":"began","day":1,"days":168}
[p:2] {"kind":"chapter","playerId":"p:2","what":"began","day":1,"days":168}
board {"asOf":"start","held":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0}]}
= {"coins":[0,0,null],"chapter":{"id":14401002,"firstDay":19,"days":168,"nutrition":true}}
# setChapterDay {"day":168}: done
= {"coins":[0,0,null],"chapter":{"id":14401002,"firstDay":-148,"days":168,"nutrition":true}}
# a moment
= {"coins":[0,0,null],"chapter":{"id":14401002,"firstDay":-148,"days":168,"nutrition":true}}
# startDay {}: done
[] {"kind":"dayEnded","day":19,"next":20,"coins":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0}]}
[p:1] {"kind":"chapter","playerId":"p:1","what":"ended","coins":0}
[p:2] {"kind":"chapter","playerId":"p:2","what":"ended","coins":0}
board {"asOf":"end","held":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0}]}
= {"coins":[0,0,null],"chapter":{"id":14401002,"firstDay":-148,"days":168,"nutrition":true,"ended":true}}
# startChapter {}: done
[p:1] {"kind":"chapter","playerId":"p:1","what":"began","day":1,"days":168}
[p:2] {"kind":"chapter","playerId":"p:2","what":"began","day":1,"days":168}
board {"asOf":"start","held":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0}]}
= {"coins":[0,0,null],"chapter":{"id":14401003,"firstDay":20,"days":168,"nutrition":true}}
# startDay {"first":true}: done
[] {"kind":"dayEnded","day":20,"next":1,"coins":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0}]}
board {"asOf":"morning","held":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0}]}
= {"coins":[0,0,null]}
# leave {"playerId":"p:1"}: done
kept {"character":"human p:1","coins":0}
= {"coins":[0,null]}
# startChapter {}: done
[p:2] {"kind":"chapter","playerId":"p:2","what":"began","day":1,"days":168}
board {"asOf":"start","held":[{"character":"human p:2","coins":0}]}
= {"coins":[0,null],"chapter":{"id":14401002,"firstDay":1,"days":168,"nutrition":true}}
# leave {"playerId":"p:2"}: done
kept {"character":"human p:2","coins":0,"chapter":{"id":14401002}}
= {"coins":[null],"chapter":{"id":14401002,"firstDay":1,"days":168,"nutrition":true}}
# join {"name":"new","character":"f1","description":"","tokenIdentifier":"human new","isNew":true}: done
[p:100] {"kind":"chapter","playerId":"p:100","what":"running","day":1,"days":168,"onEntering":true}
= {"coins":[null,0],"chapter":{"id":14401002,"firstDay":1,"days":168,"nutrition":true}}
# join {"name":"same","character":"f1","description":"","tokenIdentifier":"human same","coins":4,"chapter":{"id":14401002}}: done
[p:101] {"kind":"chapter","playerId":"p:101","what":"running","day":1,"days":168,"onEntering":true}
= {"coins":[null,0,4],"chapter":{"id":14401002,"firstDay":1,"days":168,"nutrition":true}}
# join {"name":"earlier","character":"f1","description":"","tokenIdentifier":"human earlier","coins":5,"chapter":{"id":1}}: done
[p:102] {"kind":"chapter","playerId":"p:102","what":"ended","coins":5,"onEntering":true}
[p:102] {"kind":"chapter","playerId":"p:102","what":"running","day":1,"days":168,"onEntering":true,"beganAway":true}
= {"coins":[null,0,4,0],"chapter":{"id":14401002,"firstDay":1,"days":168,"nutrition":true}}
# join {"name":"unaware","character":"f1","description":"","tokenIdentifier":"human unaware","coins":6,"unaware":true}: done
= {"coins":[null,0,4,0,0],"chapter":{"id":14401002,"firstDay":1,"days":168,"nutrition":true}}
# tellChapter {"playerId":"p:103","beganAway":true}: done
[p:103] {"kind":"chapter","playerId":"p:103","what":"running","day":1,"days":168,"onEntering":true,"beganAway":true}
= {"coins":[null,0,4,0,0],"chapter":{"id":14401002,"firstDay":1,"days":168,"nutrition":true}}
# endChapter {}: done
[p:100] {"kind":"chapter","playerId":"p:100","what":"ended","coins":0}
[p:101] {"kind":"chapter","playerId":"p:101","what":"ended","coins":4}
[p:102] {"kind":"chapter","playerId":"p:102","what":"ended","coins":0}
[p:103] {"kind":"chapter","playerId":"p:103","what":"ended","coins":0}
board {"asOf":"end","held":[{"character":"human new","coins":0},{"character":"human same","coins":4},{"character":"human earlier","coins":0},{"character":"human unaware","coins":0}]}
= {"coins":[null,0,4,0,0],"chapter":{"id":14401002,"firstDay":1,"days":168,"nutrition":true,"ended":true}}
# join {"name":"missed it","character":"f1","description":"","tokenIdentifier":"human missed it","coins":7}: done
[p:104] {"kind":"chapter","playerId":"p:104","what":"ended","coins":0,"onEntering":true,"missed":true}
= {"coins":[null,0,4,0,0,0],"chapter":{"id":14401002,"firstDay":1,"days":168,"nutrition":true,"ended":true}}
# join {"name":"missed its end","character":"f1","description":"","tokenIdentifier":"human missed its end","coins":8,"chapter":{"id":14401002}}: done
[p:105] {"kind":"chapter","playerId":"p:105","what":"ended","coins":8,"onEntering":true}
= {"coins":[null,0,4,0,0,0,8],"chapter":{"id":14401002,"firstDay":1,"days":168,"nutrition":true,"ended":true}}
# join {"name":"knew","character":"f1","description":"","tokenIdentifier":"human knew","coins":9,"chapter":{"id":14401002,"ended":true}}: done
= {"coins":[null,0,4,0,0,0,8,9],"chapter":{"id":14401002,"firstDay":1,"days":168,"nutrition":true,"ended":true}}
# join {"name":"new too","character":"f1","description":"","tokenIdentifier":"human new too","isNew":true}: done
= {"coins":[null,0,4,0,0,0,8,9,0],"chapter":{"id":14401002,"firstDay":1,"days":168,"nutrition":true,"ended":true}}
`;

const OFFERS = `
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o1","give":[<3 bread>],"want":[<10 coins>],"at":1}: done
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:1","offer":"o1","give":[<3 bread>],"want":[<10 coins>]}
= {"coins":[1,12,5,null],"offers":["o1"]}
# answerTrade {"playerId":"p:2","offer":"o1","what":"accept","done":true}: done
[] {"kind":"traded","offer":"o1","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"conversationId":"c:50","gave":[<3 bread>],"got":[<10 coins>],"day":1}
[p:1] {"kind":"tradeDone","playerId":"p:1","other":"p:2","gave":[<3 bread>],"got":[<10 coins>],"coins":11}
trade {"id":"o1","from":"p:1","to":"p:2","give":[<3 bread>],"want":[<10 coins>],"at":1,"conversationId":"c:50","end":{"how":"accepted"}}
= {"coins":[11,2,5,null]}
# answerTrade {"playerId":"p:2","offer":"o1","what":"accept","done":true}: No offer o1 to accept
= {"coins":[11,2,5,null]}
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o2","give":[<3 bread>],"want":[<10 coins>],"at":2}: done
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:1","offer":"o2","give":[<3 bread>],"want":[<10 coins>]}
= {"coins":[11,2,5,null],"offers":["o2"]}
# answerTrade {"playerId":"p:2","offer":"o2","what":"accept","done":true}: done
[] {"kind":"offerEnded","offer":"o2","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"conversationId":"c:50","give":[<3 bread>],"want":[<10 coins>],"end":{"how":"failed","failure":{"why":"lacks","who":"to","item":<10 coins>}},"day":1}
[p:1] {"kind":"tradeOver","playerId":"p:1","other":"p:2","mine":true,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"failed","theirs":"give"}}
[p:2] {"kind":"tradeOver","playerId":"p:2","other":"p:1","mine":false,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"failed","failure":{"why":"lacks","who":"to","item":<10 coins>}}}
trade {"id":"o2","from":"p:1","to":"p:2","give":[<3 bread>],"want":[<10 coins>],"at":2,"conversationId":"c:50","end":{"how":"failed","failure":{"why":"lacks","who":"to","item":<10 coins>}}}
= {"coins":[11,2,5,null]}
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o3","give":[<3 bread>],"want":[<10 coins>],"at":3}: done
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:1","offer":"o3","give":[<3 bread>],"want":[<10 coins>]}
= {"coins":[11,2,5,null],"offers":["o3"]}
# answerTrade {"playerId":"p:2","offer":"o3","what":"accept"}: done
[] {"kind":"offerEnded","offer":"o3","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"conversationId":"c:50","give":[<3 bread>],"want":[<10 coins>],"end":{"how":"failed","failure":{"why":"lacks","who":"to","item":<10 coins>}},"day":1}
[p:1] {"kind":"tradeOver","playerId":"p:1","other":"p:2","mine":true,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"failed","theirs":"give"}}
trade {"id":"o3","from":"p:1","to":"p:2","give":[<3 bread>],"want":[<10 coins>],"at":3,"conversationId":"c:50","end":{"how":"failed","failure":{"why":"lacks","who":"to","item":<10 coins>}}}
= {"coins":[11,2,5,null]}
# offerTrade {"playerId":"p:1","to":"p:3","offer":"o4","give":[<1 bread>],"want":[<1 coins>],"at":4}: done
[p:3] {"kind":"tradeOffer","playerId":"p:3","other":"p:1","offer":"o4","give":[<1 bread>],"want":[<1 coins>]}
= {"coins":[11,2,5,null],"offers":["o4"]}
# answerTrade {"playerId":"p:3","offer":"o4","what":"accept"}: done
[] {"kind":"traded","offer":"o4","playerId":"p:1","other":"p:3","characters":["human p:1","human p:3"],"gave":[<1 bread>],"got":[<1 coins>],"day":1}
[p:1] {"kind":"tradeDone","playerId":"p:1","other":"p:3","gave":[<1 bread>],"got":[<1 coins>],"coins":12}
[p:3] {"kind":"tradeDone","playerId":"p:3","other":"p:1","gave":[<1 coins>],"got":[<1 bread>],"coins":4}
trade {"id":"o4","from":"p:1","to":"p:3","give":[<1 bread>],"want":[<1 coins>],"at":4,"end":{"how":"accepted"}}
= {"coins":[12,2,4,null]}
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o5","give":[<3 bread>],"want":[<10 coins>],"at":5}: done
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:1","offer":"o5","give":[<3 bread>],"want":[<10 coins>]}
= {"coins":[12,2,4,null],"offers":["o5"]}
# answerTrade {"playerId":"p:2","offer":"o5","what":"decline"}: done
[] {"kind":"offerEnded","offer":"o5","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"conversationId":"c:50","give":[<3 bread>],"want":[<10 coins>],"end":{"how":"declined"},"day":1}
[p:1] {"kind":"tradeOver","playerId":"p:1","other":"p:2","mine":true,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"declined"}}
trade {"id":"o5","from":"p:1","to":"p:2","give":[<3 bread>],"want":[<10 coins>],"at":5,"conversationId":"c:50","end":{"how":"declined"}}
= {"coins":[12,2,4,null]}
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o6","give":[<3 bread>],"want":[<10 coins>],"at":6}: done
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:1","offer":"o6","give":[<3 bread>],"want":[<10 coins>]}
= {"coins":[12,2,4,null],"offers":["o6"]}
# answerTrade {"playerId":"p:1","offer":"o6","what":"cancel"}: done
[] {"kind":"offerEnded","offer":"o6","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"conversationId":"c:50","give":[<3 bread>],"want":[<10 coins>],"end":{"how":"cancelled"},"day":1}
[p:2] {"kind":"tradeOver","playerId":"p:2","other":"p:1","mine":false,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"cancelled"}}
trade {"id":"o6","from":"p:1","to":"p:2","give":[<3 bread>],"want":[<10 coins>],"at":6,"conversationId":"c:50","end":{"how":"cancelled"}}
= {"coins":[12,2,4,null]}
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o7","give":[<3 bread>],"want":[<10 coins>],"at":7}: done
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:1","offer":"o7","give":[<3 bread>],"want":[<10 coins>]}
= {"coins":[12,2,4,null],"offers":["o7"]}
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o8","give":[<3 bread>],"want":[<1 coins>],"at":8}: done
[] {"kind":"offerEnded","offer":"o7","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"conversationId":"c:50","give":[<3 bread>],"want":[<10 coins>],"end":{"how":"replaced"},"day":1}
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:1","offer":"o8","give":[<3 bread>],"want":[<1 coins>],"inPlaceOf":{"mine":false,"give":[<3 bread>],"want":[<10 coins>]}}
trade {"id":"o7","from":"p:1","to":"p:2","give":[<3 bread>],"want":[<10 coins>],"at":7,"conversationId":"c:50","end":{"how":"replaced"}}
= {"coins":[12,2,4,null],"offers":["o8"]}
# offerTrade {"playerId":"p:1","to":"p:3","offer":"o9","give":[<3 bread>],"want":[<10 coins>],"at":9}: done
[] {"kind":"offerEnded","offer":"o8","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"conversationId":"c:50","give":[<3 bread>],"want":[<1 coins>],"end":{"how":"replaced"},"day":1}
[p:2] {"kind":"tradeOver","playerId":"p:2","other":"p:1","mine":false,"give":[<3 bread>],"want":[<1 coins>],"end":{"how":"replaced"}}
[p:3] {"kind":"tradeOffer","playerId":"p:3","other":"p:1","offer":"o9","give":[<3 bread>],"want":[<10 coins>]}
trade {"id":"o8","from":"p:1","to":"p:2","give":[<3 bread>],"want":[<1 coins>],"at":8,"conversationId":"c:50","end":{"how":"replaced"}}
= {"coins":[12,2,4,null],"offers":["o9"]}
# offerTrade {"playerId":"p:3","to":"p:1","offer":"o10","give":[<1 coins>],"want":[<3 bread>],"at":10}: done
[] {"kind":"offerEnded","offer":"o9","playerId":"p:1","other":"p:3","characters":["human p:1","human p:3"],"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"countered"},"day":1}
[p:1] {"kind":"tradeOffer","playerId":"p:1","other":"p:3","offer":"o10","give":[<1 coins>],"want":[<3 bread>],"inPlaceOf":{"mine":true,"give":[<3 bread>],"want":[<10 coins>]}}
trade {"id":"o9","from":"p:1","to":"p:3","give":[<3 bread>],"want":[<10 coins>],"at":9,"end":{"how":"countered"}}
= {"coins":[12,2,4,null],"offers":["o10"]}
# offerTrade {"playerId":"p:2","to":"p:3","offer":"o11","give":[<1 coins>],"want":[],"at":11}: done
[p:3] {"kind":"tradeOffer","playerId":"p:3","other":"p:2","offer":"o11","give":[<1 coins>],"want":[]}
= {"coins":[12,2,4,null],"offers":["o10","o11"]}
# offerTrade {"playerId":"p:3","to":"p:2","offer":"o12","give":[<2 coins>],"want":[],"at":12}: done
[] {"kind":"offerEnded","offer":"o10","playerId":"p:3","other":"p:1","characters":["human p:3","human p:1"],"give":[<1 coins>],"want":[<3 bread>],"end":{"how":"replaced"},"day":1}
[p:1] {"kind":"tradeOver","playerId":"p:1","other":"p:3","mine":false,"give":[<1 coins>],"want":[<3 bread>],"end":{"how":"replaced"}}
[] {"kind":"offerEnded","offer":"o11","playerId":"p:2","other":"p:3","characters":["human p:2","human p:3"],"give":[<1 coins>],"want":[],"end":{"how":"countered"},"day":1}
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:3","offer":"o12","give":[<2 coins>],"want":[],"inPlaceOf":{"mine":true,"give":[<1 coins>],"want":[]}}
trade {"id":"o10","from":"p:3","to":"p:1","give":[<1 coins>],"want":[<3 bread>],"at":10,"end":{"how":"replaced"}}
trade {"id":"o11","from":"p:2","to":"p:3","give":[<1 coins>],"want":[],"at":11,"end":{"how":"countered"}}
= {"coins":[12,2,4,null],"offers":["o12"]}
# offerTrade {"playerId":"p:3","to":"p:2","offer":"o13","give":[<99 coins>],"want":[],"at":13}: done
[] {"kind":"offerEnded","offer":"o12","playerId":"p:3","other":"p:2","characters":["human p:3","human p:2"],"give":[<2 coins>],"want":[],"end":{"how":"replaced"},"day":1}
[p:2] {"kind":"tradeOver","playerId":"p:2","other":"p:3","mine":false,"give":[<2 coins>],"want":[],"end":{"how":"replaced"}}
[] {"kind":"offerEnded","offer":"o13","playerId":"p:3","other":"p:2","characters":["human p:3","human p:2"],"give":[<99 coins>],"want":[],"end":{"how":"failed","failure":{"why":"lacks","who":"from","item":<99 coins>}},"day":1}
[p:3] {"kind":"tradeOver","playerId":"p:3","other":"p:2","mine":true,"give":[<99 coins>],"want":[],"end":{"how":"failed","failure":{"why":"lacks","who":"from","item":<99 coins>}}}
trade {"id":"o12","from":"p:3","to":"p:2","give":[<2 coins>],"want":[],"at":12,"end":{"how":"replaced"}}
trade {"id":"o13","from":"p:3","to":"p:2","give":[<99 coins>],"want":[],"at":13,"end":{"how":"failed","failure":{"why":"lacks","who":"from","item":<99 coins>}}}
= {"coins":[12,2,4,null]}
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o14","give":[<3 bread>],"want":[<10 coins>],"at":14}: done
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:1","offer":"o14","give":[<3 bread>],"want":[<10 coins>]}
= {"coins":[12,2,4,null],"offers":["o14"]}
# offerTrade {"playerId":"p:2","to":"p:1","offer":"o15","give":[<99 coins>],"want":[],"at":15}: done
[] {"kind":"offerEnded","offer":"o14","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"conversationId":"c:50","give":[<3 bread>],"want":[<10 coins>],"end":{"how":"countered"},"day":1}
[p:1] {"kind":"tradeOver","playerId":"p:1","other":"p:2","mine":true,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"countered"}}
[] {"kind":"offerEnded","offer":"o15","playerId":"p:2","other":"p:1","characters":["human p:2","human p:1"],"conversationId":"c:50","give":[<99 coins>],"want":[],"end":{"how":"failed","failure":{"why":"lacks","who":"from","item":<99 coins>}},"day":1}
[p:2] {"kind":"tradeOver","playerId":"p:2","other":"p:1","mine":true,"give":[<99 coins>],"want":[],"end":{"how":"failed","failure":{"why":"lacks","who":"from","item":<99 coins>}}}
trade {"id":"o14","from":"p:1","to":"p:2","give":[<3 bread>],"want":[<10 coins>],"at":14,"conversationId":"c:50","end":{"how":"countered"}}
trade {"id":"o15","from":"p:2","to":"p:1","give":[<99 coins>],"want":[],"at":15,"conversationId":"c:50","end":{"how":"failed","failure":{"why":"lacks","who":"from","item":<99 coins>}}}
= {"coins":[12,2,4,null]}
# offerTrade {"playerId":"p:1","to":"p:9","offer":"o16","give":[<3 bread>],"want":[<10 coins>],"at":16}: Only CLI players trade
= {"coins":[12,2,4,null]}
# offerTrade {"playerId":"p:1","to":"p:77","offer":"o17","give":[<3 bread>],"want":[<10 coins>],"at":17}: done
[] {"kind":"offerEnded","offer":"o17","playerId":"p:1","other":"p:77","characters":["human p:1",""],"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"left","by":"p:77"},"day":1}
[p:1] {"kind":"tradeOver","playerId":"p:1","other":"p:77","mine":true,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"left","by":"p:77"}}
trade {"id":"o17","from":"p:1","to":"p:77","give":[<3 bread>],"want":[<10 coins>],"at":17,"end":{"how":"left","by":"p:77"}}
= {"coins":[12,2,4,null]}
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o18","give":[<3 bread>],"want":[<10 coins>],"at":18}: done
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:1","offer":"o18","give":[<3 bread>],"want":[<10 coins>]}
= {"coins":[12,2,4,null],"offers":["o18"]}
# a moment before it lapses
[p:2] {"kind":"quiet","conversationId":"c:50","inviter":"p:1","invitee":"p:2"}
[p:1 p:2] {"kind":"message","conversationId":"c:50","author":"The town","text":"Nobody has spoken for a minute. Say something (town say), or leave (town leave). If it stays quiet for another minute, the conversation ends."}
= {"coins":[12,2,4,null],"offers":["o18"]}
# it lapses
[] {"kind":"offerEnded","offer":"o18","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"conversationId":"c:50","give":[<3 bread>],"want":[<10 coins>],"end":{"how":"lapsed"},"day":1}
[p:1] {"kind":"tradeOver","playerId":"p:1","other":"p:2","mine":true,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"lapsed"}}
[p:2] {"kind":"tradeOver","playerId":"p:2","other":"p:1","mine":false,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"lapsed"}}
trade {"id":"o18","from":"p:1","to":"p:2","give":[<3 bread>],"want":[<10 coins>],"at":18,"conversationId":"c:50","end":{"how":"lapsed"}}
= {"coins":[12,2,4,null]}
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o19","give":[<3 bread>],"want":[<10 coins>],"at":19}: done
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:1","offer":"o19","give":[<3 bread>],"want":[<10 coins>]}
= {"coins":[12,2,4,null],"offers":["o19"]}
# offerTrade {"playerId":"p:3","to":"p:2","offer":"o20","give":[],"want":[<1 coins>],"at":20}: done
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:3","offer":"o20","give":[],"want":[<1 coins>]}
= {"coins":[12,2,4,null],"offers":["o19","o20"]}
# p:2 has walked off
[] {"kind":"offerEnded","offer":"o19","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"conversationId":"c:50","give":[<3 bread>],"want":[<10 coins>],"end":{"how":"apart"},"day":1}
[p:1] {"kind":"tradeOver","playerId":"p:1","other":"p:2","mine":true,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"apart"}}
[p:2] {"kind":"tradeOver","playerId":"p:2","other":"p:1","mine":false,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"apart"}}
[] {"kind":"offerEnded","offer":"o20","playerId":"p:3","other":"p:2","characters":["human p:3","human p:2"],"give":[],"want":[<1 coins>],"end":{"how":"apart"},"day":1}
[p:3] {"kind":"tradeOver","playerId":"p:3","other":"p:2","mine":true,"give":[],"want":[<1 coins>],"end":{"how":"apart"}}
[p:2] {"kind":"tradeOver","playerId":"p:2","other":"p:3","mine":false,"give":[],"want":[<1 coins>],"end":{"how":"apart"}}
trade {"id":"o19","from":"p:1","to":"p:2","give":[<3 bread>],"want":[<10 coins>],"at":19,"conversationId":"c:50","end":{"how":"apart"}}
trade {"id":"o20","from":"p:3","to":"p:2","give":[],"want":[<1 coins>],"at":20,"end":{"how":"apart"}}
= {"coins":[12,2,4,null]}
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o21","give":[<3 bread>],"want":[<10 coins>],"at":21}: done
[] {"kind":"offerEnded","offer":"o21","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"conversationId":"c:50","give":[<3 bread>],"want":[<10 coins>],"end":{"how":"apart"},"day":1}
[p:1] {"kind":"tradeOver","playerId":"p:1","other":"p:2","mine":true,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"apart"}}
trade {"id":"o21","from":"p:1","to":"p:2","give":[<3 bread>],"want":[<10 coins>],"at":21,"conversationId":"c:50","end":{"how":"apart"}}
= {"coins":[12,2,4,null]}
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o22","give":[<3 bread>],"want":[<10 coins>],"at":22}: done
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:1","offer":"o22","give":[<3 bread>],"want":[<10 coins>]}
= {"coins":[12,2,4,null],"offers":["o22"]}
# answerTrade {"playerId":"p:2","offer":"o22","what":"accept","done":true}: done
[] {"kind":"offerEnded","offer":"o22","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"conversationId":"c:50","give":[<3 bread>],"want":[<10 coins>],"end":{"how":"apart"},"day":1}
[p:1] {"kind":"tradeOver","playerId":"p:1","other":"p:2","mine":true,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"apart"}}
[p:2] {"kind":"tradeOver","playerId":"p:2","other":"p:1","mine":false,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"apart"}}
trade {"id":"o22","from":"p:1","to":"p:2","give":[<3 bread>],"want":[<10 coins>],"at":22,"conversationId":"c:50","end":{"how":"apart"}}
= {"coins":[12,2,4,null]}
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o23","give":[<3 bread>],"want":[<10 coins>],"at":23}: done
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:1","offer":"o23","give":[<3 bread>],"want":[<10 coins>]}
= {"coins":[12,2,4,null],"offers":["o23"]}
# p:1 is asleep
[] {"kind":"offerEnded","offer":"o23","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"conversationId":"c:50","give":[<3 bread>],"want":[<10 coins>],"end":{"how":"asleep","by":"p:1"},"day":1}
[p:1] {"kind":"tradeOver","playerId":"p:1","other":"p:2","mine":true,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"asleep","by":"p:1"}}
[p:2] {"kind":"tradeOver","playerId":"p:2","other":"p:1","mine":false,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"asleep","by":"p:1"}}
trade {"id":"o23","from":"p:1","to":"p:2","give":[<3 bread>],"want":[<10 coins>],"at":23,"conversationId":"c:50","end":{"how":"asleep","by":"p:1"}}
= {"coins":[12,2,4,null]}
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o24","give":[<3 bread>],"want":[<10 coins>],"at":24}: done
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:1","offer":"o24","give":[<3 bread>],"want":[<10 coins>]}
= {"coins":[12,2,4,null],"offers":["o24"]}
# answerTrade {"playerId":"p:2","offer":"o24","what":"accept","done":true}: done
[] {"kind":"offerEnded","offer":"o24","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"conversationId":"c:50","give":[<3 bread>],"want":[<10 coins>],"end":{"how":"fainted","by":"p:1"},"day":1}
[p:1] {"kind":"tradeOver","playerId":"p:1","other":"p:2","mine":true,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"fainted","by":"p:1"}}
[p:2] {"kind":"tradeOver","playerId":"p:2","other":"p:1","mine":false,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"fainted","by":"p:1"}}
trade {"id":"o24","from":"p:1","to":"p:2","give":[<3 bread>],"want":[<10 coins>],"at":24,"conversationId":"c:50","end":{"how":"fainted","by":"p:1"}}
= {"coins":[12,2,4,null]}
# offerTrade {"playerId":"p:1","to":"p:3","offer":"o25","give":[<1 bread>],"want":[],"at":25}: done
[p:3] {"kind":"tradeOffer","playerId":"p:3","other":"p:1","offer":"o25","give":[<1 bread>],"want":[]}
= {"coins":[12,2,4,null],"offers":["o25"]}
# answerTrade {"playerId":"p:3","offer":"o25","what":"accept","done":true}: done
[] {"kind":"offerEnded","offer":"o25","playerId":"p:1","other":"p:3","characters":["human p:1","human p:3"],"give":[<1 bread>],"want":[],"end":{"how":"failed","failure":{"why":"noRoom","who":"to","item":<1 bread>}},"day":1}
[p:1] {"kind":"tradeOver","playerId":"p:1","other":"p:3","mine":true,"give":[<1 bread>],"want":[],"end":{"how":"failed","theirs":"take"}}
[p:3] {"kind":"tradeOver","playerId":"p:3","other":"p:1","mine":false,"give":[<1 bread>],"want":[],"end":{"how":"failed","failure":{"why":"noRoom","who":"to","item":<1 bread>}}}
trade {"id":"o25","from":"p:1","to":"p:3","give":[<1 bread>],"want":[],"at":25,"end":{"how":"failed","failure":{"why":"noRoom","who":"to","item":<1 bread>}}}
= {"coins":[12,2,4,null]}
# offerTrade {"playerId":"p:1","to":"p:3","offer":"o26","give":[{"what":"bread","count":1,"when":"now","freshness":"fresh"}],"want":[],"at":26}: done
[p:3] {"kind":"tradeOffer","playerId":"p:3","other":"p:1","offer":"o26","give":[{"what":"bread","count":1,"when":"now","freshness":"fresh"}],"want":[]}
= {"coins":[12,2,4,null],"offers":["o26"]}
# answerTrade {"playerId":"p:3","offer":"o26","what":"accept","done":true}: done
[] {"kind":"offerEnded","offer":"o26","playerId":"p:1","other":"p:3","characters":["human p:1","human p:3"],"give":[{"what":"bread","count":1,"when":"now","freshness":"fresh"}],"want":[],"end":{"how":"failed","failure":{"why":"stale","who":"from","item":{"what":"bread","count":1,"when":"now","freshness":"fresh"}}},"day":1}
[p:1] {"kind":"tradeOver","playerId":"p:1","other":"p:3","mine":true,"give":[{"what":"bread","count":1,"when":"now","freshness":"fresh"}],"want":[],"end":{"how":"failed","failure":{"why":"stale","who":"from","item":{"what":"bread","count":1,"when":"now","freshness":"fresh"}}}}
[p:3] {"kind":"tradeOver","playerId":"p:3","other":"p:1","mine":false,"give":[{"what":"bread","count":1,"when":"now","freshness":"fresh"}],"want":[],"end":{"how":"failed","theirs":"give"}}
trade {"id":"o26","from":"p:1","to":"p:3","give":[{"what":"bread","count":1,"when":"now","freshness":"fresh"}],"want":[],"at":26,"end":{"how":"failed","failure":{"why":"stale","who":"from","item":{"what":"bread","count":1,"when":"now","freshness":"fresh"}}}}
= {"coins":[12,2,4,null]}
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o27","give":[<3 bread>],"want":[<10 coins>],"at":27}: done
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:1","offer":"o27","give":[<3 bread>],"want":[<10 coins>]}
= {"coins":[12,2,4,null],"offers":["o27"]}
# startChapter {}: done
[p:1] {"kind":"chapter","playerId":"p:1","what":"began","day":1,"days":168}
[p:2] {"kind":"chapter","playerId":"p:2","what":"began","day":1,"days":168}
[p:3] {"kind":"chapter","playerId":"p:3","what":"began","day":1,"days":168}
board {"asOf":"start","held":[{"character":"human p:1","coins":0},{"character":"human p:2","coins":0},{"character":"human p:3","coins":0}]}
= {"coins":[0,0,0,null],"chapter":{"id":61002,"firstDay":1,"days":168,"nutrition":true},"offers":["o27"]}
# answerTrade {"playerId":"p:2","offer":"o27","what":"accept","done":true}: done
[] {"kind":"offerEnded","offer":"o27","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"conversationId":"c:50","give":[<3 bread>],"want":[<10 coins>],"end":{"how":"failed","failure":{"why":"lacks","who":"to","item":<10 coins>}},"day":1}
[p:1] {"kind":"tradeOver","playerId":"p:1","other":"p:2","mine":true,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"failed","theirs":"give"}}
[p:2] {"kind":"tradeOver","playerId":"p:2","other":"p:1","mine":false,"give":[<3 bread>],"want":[<10 coins>],"end":{"how":"failed","failure":{"why":"lacks","who":"to","item":<10 coins>}}}
trade {"id":"o27","from":"p:1","to":"p:2","give":[<3 bread>],"want":[<10 coins>],"at":27,"conversationId":"c:50","end":{"how":"failed","failure":{"why":"lacks","who":"to","item":<10 coins>}}}
= {"coins":[0,0,0,null],"chapter":{"id":61002,"firstDay":1,"days":168,"nutrition":true}}
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o28","give":[<3 bread>],"want":[],"at":28}: done
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:1","offer":"o28","give":[<3 bread>],"want":[]}
= {"coins":[0,0,0,null],"chapter":{"id":61002,"firstDay":1,"days":168,"nutrition":true},"offers":["o28"]}
# offerTrade {"playerId":"p:2","to":"p:3","offer":"o29","give":[],"want":[<1 coins>],"at":29}: done
[p:3] {"kind":"tradeOffer","playerId":"p:3","other":"p:2","offer":"o29","give":[],"want":[<1 coins>]}
= {"coins":[0,0,0,null],"chapter":{"id":61002,"firstDay":1,"days":168,"nutrition":true},"offers":["o28","o29"]}
# leave {"playerId":"p:2"}: done
[] {"kind":"offerEnded","offer":"o28","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"conversationId":"c:50","give":[<3 bread>],"want":[],"end":{"how":"left","by":"p:2"},"day":1}
[p:1] {"kind":"tradeOver","playerId":"p:1","other":"p:2","mine":true,"give":[<3 bread>],"want":[],"end":{"how":"left","by":"p:2"}}
[p:2] {"kind":"tradeOver","playerId":"p:2","other":"p:1","mine":false,"give":[<3 bread>],"want":[],"end":{"how":"left","by":"p:2"}}
[] {"kind":"offerEnded","offer":"o29","playerId":"p:2","other":"p:3","characters":["human p:2","human p:3"],"give":[],"want":[<1 coins>],"end":{"how":"left","by":"p:2"},"day":1}
[p:2] {"kind":"tradeOver","playerId":"p:2","other":"p:3","mine":true,"give":[],"want":[<1 coins>],"end":{"how":"left","by":"p:2"}}
[p:3] {"kind":"tradeOver","playerId":"p:3","other":"p:2","mine":false,"give":[],"want":[<1 coins>],"end":{"how":"left","by":"p:2"}}
[] {"kind":"putDown","playerId":"p:2","character":"human p:2","what":"bread","count":3,"unasked":true,"day":1}
[p:1] {"kind":"ended","conversationId":"c:50","creator":"p:1","participants":["p:1","p:2"],"members":["p:1","p:2"],"reached":"talking","reason":"removed","by":"p:2"}
trade {"id":"o28","from":"p:1","to":"p:2","give":[<3 bread>],"want":[],"at":28,"conversationId":"c:50","end":{"how":"left","by":"p:2"}}
trade {"id":"o29","from":"p:2","to":"p:3","give":[],"want":[<1 coins>],"at":29,"end":{"how":"left","by":"p:2"}}
kept {"character":"human p:2","coins":0,"chapter":{"id":61002}}
= {"coins":[0,0,null],"chapter":{"id":61002,"firstDay":1,"days":168,"nutrition":true}}
`;

// Of debts (epic town-g8u), written down when they came.
const DEBTS = `
# offerTrade {"playerId":"p:1","to":"p:2","offer":"o1","give":[<1 coins>],"want":[{"what":"flour","count":5,"when":{"by":2}}],"at":1}: done
[p:2] {"kind":"tradeOffer","playerId":"p:2","other":"p:1","offer":"o1","give":[<1 coins>],"want":[{"what":"flour","count":5,"when":{"by":2}}]}
= {"coins":[1,30,5],"chapter":{"id":5,"firstDay":1,"days":168},"offers":["o1"]}
# answerTrade {"playerId":"p:2","offer":"o1","what":"accept","done":true}: done
[] {"kind":"traded","offer":"o1","playerId":"p:1","other":"p:2","characters":["human p:1","human p:2"],"gave":[<1 coins>],"got":[{"what":"flour","count":5,"when":{"by":2}}],"day":1}
[p:1] {"kind":"tradeDone","playerId":"p:1","other":"p:2","gave":[<1 coins>],"got":[{"what":"flour","count":5,"when":{"by":2}}],"coins":0,"debts":[{"number":1,"mine":false,"what":"flour","count":5,"by":2}]}
[] {"kind":"debtMade","debt":1,"characters":["human p:2","human p:1"],"what":"flour","count":5,"by":2,"offer":"o1","day":1}
trade {"id":"o1","from":"p:1","to":"p:2","give":[<1 coins>],"want":[{"what":"flour","count":5,"when":{"by":2}}],"at":1,"end":{"how":"accepted"}}
= {"coins":[0,31,5],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 5 of 5 flour by 2: outstanding
# offerTrade {"playerId":"p:2","to":"p:3","offer":"o2","give":[{"what":"coins","count":10,"when":{"by":3}}],"want":[{"what":"coins","count":4,"when":{"by":1}}],"at":2}: done
[p:3] {"kind":"tradeOffer","playerId":"p:3","other":"p:2","offer":"o2","give":[{"what":"coins","count":10,"when":{"by":3}}],"want":[{"what":"coins","count":4,"when":{"by":1}}]}
= {"coins":[0,31,5],"chapter":{"id":5,"firstDay":1,"days":168},"offers":["o2"]}
  1. Bo owes Rosa 5 of 5 flour by 2: outstanding
# answerTrade {"playerId":"p:3","offer":"o2","what":"accept","done":true}: done
[] {"kind":"traded","offer":"o2","playerId":"p:2","other":"p:3","characters":["human p:2","human p:3"],"gave":[{"what":"coins","count":10,"when":{"by":3}}],"got":[{"what":"coins","count":4,"when":{"by":1}}],"day":1}
[p:2] {"kind":"tradeDone","playerId":"p:2","other":"p:3","gave":[{"what":"coins","count":10,"when":{"by":3}}],"got":[{"what":"coins","count":4,"when":{"by":1}}],"coins":31,"debts":[{"number":2,"mine":true,"what":"coins","count":10,"by":3},{"number":3,"mine":false,"what":"coins","count":4,"by":1}]}
[] {"kind":"debtMade","debt":2,"characters":["human p:2","human p:3"],"what":"coins","count":10,"by":3,"offer":"o2","day":1}
[] {"kind":"debtMade","debt":3,"characters":["human p:3","human p:2"],"what":"coins","count":4,"by":1,"offer":"o2","day":1}
trade {"id":"o2","from":"p:2","to":"p:3","give":[{"what":"coins","count":10,"when":{"by":3}}],"want":[{"what":"coins","count":4,"when":{"by":1}}],"at":2,"end":{"how":"accepted"}}
= {"coins":[0,31,5],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 5 of 5 flour by 2: outstanding
  2. Bo owes Cy 10 of 10 coins by 3: outstanding
  3. Cy owes Bo 4 of 4 coins by 1: outstanding
# offerTrade {"playerId":"p:2","to":"p:1","offer":"o3","give":[{"what":"coins","count":6,"when":{"by":1}}],"want":[],"at":3}: done
[p:1] {"kind":"tradeOffer","playerId":"p:1","other":"p:2","offer":"o3","give":[{"what":"coins","count":6,"when":{"by":1}}],"want":[]}
= {"coins":[0,31,5],"chapter":{"id":5,"firstDay":1,"days":168},"offers":["o3"]}
  1. Bo owes Rosa 5 of 5 flour by 2: outstanding
  2. Bo owes Cy 10 of 10 coins by 3: outstanding
  3. Cy owes Bo 4 of 4 coins by 1: outstanding
# answerTrade {"playerId":"p:1","offer":"o3","what":"accept","done":true}: done
[] {"kind":"traded","offer":"o3","playerId":"p:2","other":"p:1","characters":["human p:2","human p:1"],"gave":[{"what":"coins","count":6,"when":{"by":1}}],"got":[],"day":1}
[p:2] {"kind":"tradeDone","playerId":"p:2","other":"p:1","gave":[{"what":"coins","count":6,"when":{"by":1}}],"got":[],"coins":31,"debts":[{"number":4,"mine":true,"what":"coins","count":6,"by":1}]}
[] {"kind":"debtMade","debt":4,"characters":["human p:2","human p:1"],"what":"coins","count":6,"by":1,"offer":"o3","day":1}
trade {"id":"o3","from":"p:2","to":"p:1","give":[{"what":"coins","count":6,"when":{"by":1}}],"want":[],"at":3,"end":{"how":"accepted"}}
= {"coins":[0,31,5],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 5 of 5 flour by 2: outstanding
  2. Bo owes Cy 10 of 10 coins by 3: outstanding
  3. Cy owes Bo 4 of 4 coins by 1: outstanding
  4. Bo owes Rosa 6 of 6 coins by 1: outstanding
# offerTrade {"playerId":"p:1","to":"p:3","offer":"o4","give":[{"what":"bread","count":2,"when":{"by":168}}],"want":[{"what":"wheat","count":3,"when":{"by":2}}],"at":4}: done
[p:3] {"kind":"tradeOffer","playerId":"p:3","other":"p:1","offer":"o4","give":[{"what":"bread","count":2,"when":{"by":168}}],"want":[{"what":"wheat","count":3,"when":{"by":2}}]}
= {"coins":[0,31,5],"chapter":{"id":5,"firstDay":1,"days":168},"offers":["o4"]}
  1. Bo owes Rosa 5 of 5 flour by 2: outstanding
  2. Bo owes Cy 10 of 10 coins by 3: outstanding
  3. Cy owes Bo 4 of 4 coins by 1: outstanding
  4. Bo owes Rosa 6 of 6 coins by 1: outstanding
# answerTrade {"playerId":"p:3","offer":"o4","what":"accept","done":true}: done
[] {"kind":"traded","offer":"o4","playerId":"p:1","other":"p:3","characters":["human p:1","human p:3"],"gave":[{"what":"bread","count":2,"when":{"by":168}}],"got":[{"what":"wheat","count":3,"when":{"by":2}}],"day":1}
[p:1] {"kind":"tradeDone","playerId":"p:1","other":"p:3","gave":[{"what":"bread","count":2,"when":{"by":168}}],"got":[{"what":"wheat","count":3,"when":{"by":2}}],"coins":0,"debts":[{"number":5,"mine":true,"what":"bread","count":2,"by":168},{"number":6,"mine":false,"what":"wheat","count":3,"by":2}]}
[] {"kind":"debtMade","debt":5,"characters":["human p:1","human p:3"],"what":"bread","count":2,"by":168,"offer":"o4","day":1}
[] {"kind":"debtMade","debt":6,"characters":["human p:3","human p:1"],"what":"wheat","count":3,"by":2,"offer":"o4","day":1}
trade {"id":"o4","from":"p:1","to":"p:3","give":[{"what":"bread","count":2,"when":{"by":168}}],"want":[{"what":"wheat","count":3,"when":{"by":2}}],"at":4,"end":{"how":"accepted"}}
= {"coins":[0,31,5],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 5 of 5 flour by 2: outstanding
  2. Bo owes Cy 10 of 10 coins by 3: outstanding
  3. Cy owes Bo 4 of 4 coins by 1: outstanding
  4. Bo owes Rosa 6 of 6 coins by 1: outstanding
  5. Rosa owes Cy 2 of 2 bread by 168: outstanding
  6. Cy owes Rosa 3 of 3 wheat by 2: outstanding
# pay {"playerId":"p:2","character":"human p:2","chapter":5,"debt":1,"count":2,"told":{"to":"Rosa","what":"flour","left":3,"state":"outstanding"}}: done
[] {"kind":"debtPaid","debt":1,"characters":["human p:2","human p:1"],"what":"flour","count":2,"left":3,"chapterDay":1,"day":1}
[p:1] {"kind":"debt","playerId":"p:1","news":"paid","number":1,"with":"Bo","what":"flour","count":2,"owed":5,"by":2,"day":1}
= {"coins":[0,31,5],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 3 of 5 flour by 2: outstanding
  2. Bo owes Cy 10 of 10 coins by 3: outstanding
  3. Cy owes Bo 4 of 4 coins by 1: outstanding
  4. Bo owes Rosa 6 of 6 coins by 1: outstanding
  5. Rosa owes Cy 2 of 2 bread by 168: outstanding
  6. Cy owes Rosa 3 of 3 wheat by 2: outstanding
# pay {"playerId":"p:2","character":"human p:2","chapter":5,"debt":1,"count":9,"told":{"to":"Rosa","what":"flour","left":0,"state":"paid"}}: Can't pay: tooMany
[p:2] {"kind":"debt","playerId":"p:2","news":"notPaid","number":1,"with":"Rosa","what":"flour","count":9,"left":3,"why":{"reason":"tooMany"}}
= {"coins":[0,31,5],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 3 of 5 flour by 2: outstanding
  2. Bo owes Cy 10 of 10 coins by 3: outstanding
  3. Cy owes Bo 4 of 4 coins by 1: outstanding
  4. Bo owes Rosa 6 of 6 coins by 1: outstanding
  5. Rosa owes Cy 2 of 2 bread by 168: outstanding
  6. Cy owes Rosa 3 of 3 wheat by 2: outstanding
# pay {"playerId":"p:2","character":"human p:2","chapter":5,"debt":1,"count":3,"told":{"to":"Rosa","what":"flour","left":0,"state":"paid","through":true}}: done
[] {"kind":"debtPaid","debt":1,"characters":["human p:2","human p:1"],"what":"flour","count":3,"left":0,"chapterDay":1,"day":1}
[p:1] {"kind":"debt","playerId":"p:1","news":"paid","number":1,"with":"Bo","what":"flour","count":3,"owed":3,"by":2,"day":1}
[p:2] {"kind":"debt","playerId":"p:2","news":"youPaid","number":1,"with":"Rosa","what":"flour","count":3,"left":0,"by":2,"day":1}
[] {"kind":"debtMoved","debt":1,"characters":["human p:2","human p:1"],"what":"flour","count":5,"left":0,"by":2,"was":"outstanding","state":"paid","day":1}
= {"coins":[0,31,5],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 0 of 5 flour by 2: paid on 1
  2. Bo owes Cy 10 of 10 coins by 3: outstanding
  3. Cy owes Bo 4 of 4 coins by 1: outstanding
  4. Bo owes Rosa 6 of 6 coins by 1: outstanding
  5. Rosa owes Cy 2 of 2 bread by 168: outstanding
  6. Cy owes Rosa 3 of 3 wheat by 2: outstanding
# pay {"playerId":"p:2","character":"human p:2","chapter":5,"debt":1,"count":3,"told":{"to":"Rosa","what":"flour","left":0,"state":"paid"}}: Can't pay: settled
[p:2] {"kind":"debt","playerId":"p:2","news":"notPaid","number":1,"with":"Rosa","what":"flour","count":3,"left":0,"why":{"reason":"settled"}}
= {"coins":[0,31,5],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 0 of 5 flour by 2: paid on 1
  2. Bo owes Cy 10 of 10 coins by 3: outstanding
  3. Cy owes Bo 4 of 4 coins by 1: outstanding
  4. Bo owes Rosa 6 of 6 coins by 1: outstanding
  5. Rosa owes Cy 2 of 2 bread by 168: outstanding
  6. Cy owes Rosa 3 of 3 wheat by 2: outstanding
# leave {"playerId":"p:1"}: done
[] {"kind":"putDown","playerId":"p:1","character":"human p:1","what":"flour","count":5,"unasked":true,"day":1}
kept {"character":"human p:1","coins":0,"chapter":{"id":5}}
= {"coins":[31,5],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 0 of 5 flour by 2: paid on 1
  2. Bo owes Cy 10 of 10 coins by 3: outstanding
  3. Cy owes Bo 4 of 4 coins by 1: outstanding
  4. Bo owes Rosa 6 of 6 coins by 1: outstanding
  5. Rosa owes Cy 2 of 2 bread by 168: outstanding
  6. Cy owes Rosa 3 of 3 wheat by 2: outstanding
# pay {"playerId":"p:2","character":"human p:2","chapter":5,"debt":4,"count":2,"told":{"to":"Rosa","what":"coins","left":4,"state":"outstanding","through":true}}: done
[] {"kind":"debtPaid","debt":4,"characters":["human p:2","human p:1"],"what":"coins","count":2,"left":4,"chapterDay":1,"through":true,"day":1}
= {"coins":[29,5],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 0 of 5 flour by 2: paid on 1
  2. Bo owes Cy 10 of 10 coins by 3: outstanding
  3. Cy owes Bo 4 of 4 coins by 1: outstanding
  4. Bo owes Rosa 4 of 6 coins by 1: outstanding
  5. Rosa owes Cy 2 of 2 bread by 168: outstanding
  6. Cy owes Rosa 3 of 3 wheat by 2: outstanding
  kept {"character":"human p:1","items":[],"coins":{"chapter":5,"count":2},"news":[{"news":"paid","number":4,"with":"Bo","what":"coins","count":2,"owed":6,"by":1,"day":1,"through":true}]}
# a moment
= {"coins":[29,5],"chapter":{"id":5,"firstDay":1,"days":168}}
# startDay {}: done
[] {"kind":"dayEnded","day":1,"next":2,"coins":[{"character":"human p:2","coins":29},{"character":"human p:3","coins":5}],"waiting":[{"character":"human p:1","chapter":5,"coins":2}]}
[] {"kind":"debtMoved","debt":3,"characters":["human p:3","human p:2"],"what":"coins","count":4,"left":4,"by":1,"was":"outstanding","state":"overdue","day":2}
[p:2] {"kind":"debt","playerId":"p:2","news":"overdue","number":3,"with":"Cy","mine":false,"what":"coins","count":4,"by":1}
[] {"kind":"debtMoved","debt":4,"characters":["human p:2","human p:1"],"what":"coins","count":6,"left":4,"by":1,"was":"outstanding","state":"overdue","day":2}
[p:2] {"kind":"debt","playerId":"p:2","news":"overdue","number":4,"with":"Rosa","mine":true,"what":"coins","count":4,"by":1}
board {"asOf":"morning","held":[{"character":"human p:2","coins":29},{"character":"human p:3","coins":5}],"waiting":[{"character":"human p:1","chapter":5,"coins":2}],"debts":[{"number":3,"owes":"Cy","owed":"Bo","what":"coins","count":4,"left":4,"by":1,"state":"overdue"},{"number":4,"owes":"Bo","owed":"Rosa","what":"coins","count":6,"left":4,"by":1,"state":"overdue"},{"number":6,"owes":"Cy","owed":"Rosa","what":"wheat","count":3,"left":3,"by":2,"state":"outstanding"},{"number":2,"owes":"Bo","owed":"Cy","what":"coins","count":10,"left":10,"by":3,"state":"outstanding"},{"number":5,"owes":"Rosa","owed":"Cy","what":"bread","count":2,"left":2,"by":168,"state":"outstanding"},{"number":1,"owes":"Bo","owed":"Rosa","what":"flour","count":5,"left":0,"by":2,"state":"paid","paidOn":1}]}
= {"coins":[29,5],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 0 of 5 flour by 2: paid on 1
  2. Bo owes Cy 10 of 10 coins by 3: outstanding
  3. Cy owes Bo 4 of 4 coins by 1: overdue
  4. Bo owes Rosa 4 of 6 coins by 1: overdue
  5. Rosa owes Cy 2 of 2 bread by 168: outstanding
  6. Cy owes Rosa 3 of 3 wheat by 2: outstanding
  kept {"character":"human p:1","items":[],"coins":{"chapter":5,"count":2},"news":[{"news":"paid","number":4,"with":"Bo","what":"coins","count":2,"owed":6,"by":1,"day":1,"through":true},{"news":"overdue","number":4,"with":"Bo","mine":false,"what":"coins","count":4,"by":1}]}
  kept {"character":"human p:3","items":[],"news":[{"news":"overdue","number":3,"with":"Bo","mine":true,"what":"coins","count":4,"by":1}]}
# pay {"playerId":"p:2","character":"human p:2","chapter":5,"debt":4,"count":1,"told":{"to":"Rosa","what":"coins","left":3,"state":"overdue","through":true}}: done
[] {"kind":"debtPaid","debt":4,"characters":["human p:2","human p:1"],"what":"coins","count":1,"left":3,"chapterDay":2,"through":true,"day":2}
= {"coins":[28,5],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 0 of 5 flour by 2: paid on 1
  2. Bo owes Cy 10 of 10 coins by 3: outstanding
  3. Cy owes Bo 4 of 4 coins by 1: overdue
  4. Bo owes Rosa 3 of 6 coins by 1: overdue
  5. Rosa owes Cy 2 of 2 bread by 168: outstanding
  6. Cy owes Rosa 3 of 3 wheat by 2: outstanding
  kept {"character":"human p:1","items":[],"coins":{"chapter":5,"count":3},"news":[{"news":"paid","number":4,"with":"Bo","what":"coins","count":2,"owed":6,"by":1,"day":1,"through":true},{"news":"paid","number":4,"with":"Bo","what":"coins","count":1,"owed":4,"by":1,"day":2,"through":true},{"news":"overdue","number":4,"with":"Bo","mine":false,"what":"coins","count":3,"by":1}]}
  kept {"character":"human p:3","items":[],"news":[{"news":"overdue","number":3,"with":"Bo","mine":true,"what":"coins","count":4,"by":1}]}
# join {"name":"Rosa","character":"f1","description":"","tokenIdentifier":"human p:1","coins":0,"chapter":{"id":5},"deals":true}: done
[p:100] {"kind":"debt","playerId":"p:100","news":"paid","number":4,"with":"Bo","what":"coins","count":2,"owed":6,"by":1,"day":1,"through":true,"coins":3}
[p:100] {"kind":"debt","playerId":"p:100","news":"paid","number":4,"with":"Bo","what":"coins","count":1,"owed":4,"by":1,"day":2,"through":true,"coins":3}
[p:100] {"kind":"debt","playerId":"p:100","news":"overdue","number":4,"with":"Bo","mine":false,"what":"coins","count":3,"by":1}
[p:100] {"kind":"chapter","playerId":"p:100","what":"running","day":2,"days":168,"onEntering":true}
= {"coins":[28,5,3],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 0 of 5 flour by 2: paid on 1
  2. Bo owes Cy 10 of 10 coins by 3: outstanding
  3. Cy owes Bo 4 of 4 coins by 1: overdue
  4. Bo owes Rosa 3 of 6 coins by 1: overdue
  5. Rosa owes Cy 2 of 2 bread by 168: outstanding
  6. Cy owes Rosa 3 of 3 wheat by 2: outstanding
  kept {"character":"human p:3","items":[],"news":[{"news":"overdue","number":3,"with":"Bo","mine":true,"what":"coins","count":4,"by":1}]}
# tellDebts {"playerId":"p:3"}: done
[p:3] {"kind":"debt","playerId":"p:3","news":"overdue","number":3,"with":"Bo","mine":true,"what":"coins","count":4,"by":1}
= {"coins":[28,5,3],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 0 of 5 flour by 2: paid on 1
  2. Bo owes Cy 10 of 10 coins by 3: outstanding
  3. Cy owes Bo 4 of 4 coins by 1: overdue
  4. Bo owes Rosa 3 of 6 coins by 1: overdue
  5. Rosa owes Cy 2 of 2 bread by 168: outstanding
  6. Cy owes Rosa 3 of 3 wheat by 2: outstanding
# leave {"playerId":"p:3"}: done
kept {"character":"human p:3","coins":5,"chapter":{"id":5}}
= {"coins":[28,3],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 0 of 5 flour by 2: paid on 1
  2. Bo owes Cy 10 of 10 coins by 3: outstanding
  3. Cy owes Bo 4 of 4 coins by 1: overdue
  4. Bo owes Rosa 3 of 6 coins by 1: overdue
  5. Rosa owes Cy 2 of 2 bread by 168: outstanding
  6. Cy owes Rosa 3 of 3 wheat by 2: outstanding
# pay {"playerId":"p:2","character":"human p:2","chapter":5,"debt":2,"count":10,"told":{"to":"Cy","what":"coins","left":0,"state":"paid","through":true}}: done
[] {"kind":"debtPaid","debt":2,"characters":["human p:2","human p:3"],"what":"coins","count":10,"left":0,"chapterDay":2,"through":true,"day":2}
[] {"kind":"debtMoved","debt":2,"characters":["human p:2","human p:3"],"what":"coins","count":10,"left":0,"by":3,"was":"outstanding","state":"paid","day":2}
= {"coins":[18,3],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 0 of 5 flour by 2: paid on 1
  2. Bo owes Cy 0 of 10 coins by 3: paid on 2
  3. Cy owes Bo 4 of 4 coins by 1: overdue
  4. Bo owes Rosa 3 of 6 coins by 1: overdue
  5. Rosa owes Cy 2 of 2 bread by 168: outstanding
  6. Cy owes Rosa 3 of 3 wheat by 2: outstanding
  kept {"character":"human p:3","items":[],"coins":{"chapter":5,"count":10},"news":[{"news":"paid","number":2,"with":"Bo","what":"coins","count":10,"owed":10,"by":3,"day":2,"through":true}]}
# collect {"playerId":"p:2"}: Can't collect: nothing
= {"coins":[18,3],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 0 of 5 flour by 2: paid on 1
  2. Bo owes Cy 0 of 10 coins by 3: paid on 2
  3. Cy owes Bo 4 of 4 coins by 1: overdue
  4. Bo owes Rosa 3 of 6 coins by 1: overdue
  5. Rosa owes Cy 2 of 2 bread by 168: outstanding
  6. Cy owes Rosa 3 of 3 wheat by 2: outstanding
  kept {"character":"human p:3","items":[],"coins":{"chapter":5,"count":10},"news":[{"news":"paid","number":2,"with":"Bo","what":"coins","count":10,"owed":10,"by":3,"day":2,"through":true}]}
# pay {"playerId":"p:2","character":"human p:2","chapter":5,"debt":4,"count":3,"told":{"to":"Rosa","what":"coins","left":0,"state":"paid","through":true}}: done
[] {"kind":"debtPaid","debt":4,"characters":["human p:2","human p:1"],"what":"coins","count":3,"left":0,"chapterDay":2,"through":true,"day":2}
[p:100] {"kind":"debt","playerId":"p:100","news":"paid","number":4,"with":"Bo","what":"coins","count":3,"owed":3,"by":1,"day":2,"through":true,"coins":6}
[p:2] {"kind":"debt","playerId":"p:2","news":"youPaid","number":4,"with":"Rosa","what":"coins","count":3,"left":0,"by":1,"day":2,"through":true}
[] {"kind":"debtMoved","debt":4,"characters":["human p:2","human p:1"],"what":"coins","count":6,"left":0,"by":1,"was":"overdue","state":"paidLate","day":2}
= {"coins":[15,6],"chapter":{"id":5,"firstDay":1,"days":168}}
  1. Bo owes Rosa 0 of 5 flour by 2: paid on 1
  2. Bo owes Cy 0 of 10 coins by 3: paid on 2
  3. Cy owes Bo 4 of 4 coins by 1: overdue
  4. Bo owes Rosa 0 of 6 coins by 1: paidLate on 2
  5. Rosa owes Cy 2 of 2 bread by 168: outstanding
  6. Cy owes Rosa 3 of 3 wheat by 2: outstanding
  kept {"character":"human p:3","items":[],"coins":{"chapter":5,"count":10},"news":[{"news":"paid","number":2,"with":"Bo","what":"coins","count":10,"owed":10,"by":3,"day":2,"through":true}]}
# setChapterDay {"day":167}: done
[] {"kind":"debtMoved","debt":6,"characters":["human p:3","human p:1"],"what":"wheat","count":3,"left":3,"by":2,"was":"outstanding","state":"overdue","day":2}
[p:100] {"kind":"debt","playerId":"p:100","news":"overdue","number":6,"with":"Cy","mine":false,"what":"wheat","count":3,"by":2}
= {"coins":[15,6],"chapter":{"id":5,"firstDay":-164,"days":168}}
  1. Bo owes Rosa 0 of 5 flour by 2: paid on 1
  2. Bo owes Cy 0 of 10 coins by 3: paid on 2
  3. Cy owes Bo 4 of 4 coins by 1: overdue
  4. Bo owes Rosa 0 of 6 coins by 1: paidLate on 2
  5. Rosa owes Cy 2 of 2 bread by 168: outstanding
  6. Cy owes Rosa 3 of 3 wheat by 2: overdue
  kept {"character":"human p:3","items":[],"coins":{"chapter":5,"count":10},"news":[{"news":"paid","number":2,"with":"Bo","what":"coins","count":10,"owed":10,"by":3,"day":2,"through":true},{"news":"overdue","number":6,"with":"Rosa","mine":true,"what":"wheat","count":3,"by":2}]}
# three days in one step, over the last
[] {"kind":"putDown","playerId":"p:2","character":"human p:2","what":"flour","count":15,"unasked":true,"day":2}
[p:2] {"kind":"fellAsleep","playerId":"p:2","on":"ground","dropped":{"kind":"flour","count":15}}
[] {"kind":"dayEnded","day":2,"next":5,"coins":[{"character":"human p:2","coins":15},{"character":"human p:1","coins":6}],"waiting":[{"character":"human p:3","chapter":5,"coins":10}],"overdue":[{"debt":3,"characters":["human p:3","human p:2"]},{"debt":6,"characters":["human p:3","human p:1"]}]}
[p:2] {"kind":"chapter","playerId":"p:2","what":"ended","coins":15}
[p:100] {"kind":"chapter","playerId":"p:100","what":"ended","coins":6}
[] {"kind":"debtMoved","debt":3,"characters":["human p:3","human p:2"],"what":"coins","count":4,"left":4,"by":1,"was":"overdue","state":"unpaid","day":5}
[p:2] {"kind":"debt","playerId":"p:2","news":"unpaid","number":3,"with":"Cy","mine":false,"what":"coins","count":4,"by":1}
[] {"kind":"debtMoved","debt":5,"characters":["human p:1","human p:3"],"what":"bread","count":2,"left":2,"by":168,"was":"outstanding","state":"unpaid","day":5}
[p:100] {"kind":"debt","playerId":"p:100","news":"unpaid","number":5,"with":"Cy","mine":true,"what":"bread","count":2,"by":168}
[] {"kind":"debtMoved","debt":6,"characters":["human p:3","human p:1"],"what":"wheat","count":3,"left":3,"by":2,"was":"overdue","state":"unpaid","day":5}
[p:100] {"kind":"debt","playerId":"p:100","news":"unpaid","number":6,"with":"Cy","mine":false,"what":"wheat","count":3,"by":2}
board {"asOf":"end","held":[{"character":"human p:2","coins":15},{"character":"human p:1","coins":6}],"waiting":[{"character":"human p:3","chapter":5,"coins":10}],"debts":[{"number":3,"owes":"Cy","owed":"Bo","what":"coins","count":4,"left":4,"by":1,"state":"unpaid"},{"number":6,"owes":"Cy","owed":"Rosa","what":"wheat","count":3,"left":3,"by":2,"state":"unpaid"},{"number":5,"owes":"Rosa","owed":"Cy","what":"bread","count":2,"left":2,"by":168,"state":"unpaid"},{"number":4,"owes":"Bo","owed":"Rosa","what":"coins","count":6,"left":0,"by":1,"state":"paidLate","paidOn":2},{"number":2,"owes":"Bo","owed":"Cy","what":"coins","count":10,"left":0,"by":3,"state":"paid","paidOn":2},{"number":1,"owes":"Bo","owed":"Rosa","what":"flour","count":5,"left":0,"by":2,"state":"paid","paidOn":1}]}
= {"coins":[15,6],"chapter":{"id":5,"firstDay":-164,"days":168,"ended":true}}
  1. Bo owes Rosa 0 of 5 flour by 2: paid on 1
  2. Bo owes Cy 0 of 10 coins by 3: paid on 2
  3. Cy owes Bo 4 of 4 coins by 1: unpaid
  4. Bo owes Rosa 0 of 6 coins by 1: paidLate on 2
  5. Rosa owes Cy 2 of 2 bread by 168: unpaid
  6. Cy owes Rosa 3 of 3 wheat by 2: unpaid
  kept {"character":"human p:3","items":[],"coins":{"chapter":5,"count":10},"news":[{"news":"paid","number":2,"with":"Bo","what":"coins","count":10,"owed":10,"by":3,"day":2,"through":true},{"news":"unpaid","number":3,"with":"Bo","mine":true,"what":"coins","count":4,"by":1},{"news":"unpaid","number":5,"with":"Rosa","mine":false,"what":"bread","count":2,"by":168},{"news":"unpaid","number":6,"with":"Rosa","mine":true,"what":"wheat","count":3,"by":2}]}
# pay {"playerId":"p:2","character":"human p:2","chapter":5,"debt":3,"count":4,"told":{"to":"Rosa","what":"coins","left":0,"state":"paid"}}: Can't pay: owedToYou
[p:2] {"kind":"debt","playerId":"p:2","news":"notPaid","number":3,"with":"Rosa","what":"coins","count":4,"left":4,"why":{"reason":"owedToYou"}}
= {"coins":[15,6],"chapter":{"id":5,"firstDay":-164,"days":168,"ended":true}}
  1. Bo owes Rosa 0 of 5 flour by 2: paid on 1
  2. Bo owes Cy 0 of 10 coins by 3: paid on 2
  3. Cy owes Bo 4 of 4 coins by 1: unpaid
  4. Bo owes Rosa 0 of 6 coins by 1: paidLate on 2
  5. Rosa owes Cy 2 of 2 bread by 168: unpaid
  6. Cy owes Rosa 3 of 3 wheat by 2: unpaid
  kept {"character":"human p:3","items":[],"coins":{"chapter":5,"count":10},"news":[{"news":"paid","number":2,"with":"Bo","what":"coins","count":10,"owed":10,"by":3,"day":2,"through":true},{"news":"unpaid","number":3,"with":"Bo","mine":true,"what":"coins","count":4,"by":1},{"news":"unpaid","number":5,"with":"Rosa","mine":false,"what":"bread","count":2,"by":168},{"news":"unpaid","number":6,"with":"Rosa","mine":true,"what":"wheat","count":3,"by":2}]}
# pay {"playerId":"p:100","character":"human p:1","chapter":5,"debt":5,"count":2,"told":{"to":"Cy","what":"bread","left":0,"state":"paid"}}: Can't pay: unpaid
[p:100] {"kind":"debt","playerId":"p:100","news":"notPaid","number":5,"with":"Cy","what":"bread","count":2,"left":2,"why":{"reason":"unpaid"}}
= {"coins":[15,6],"chapter":{"id":5,"firstDay":-164,"days":168,"ended":true}}
  1. Bo owes Rosa 0 of 5 flour by 2: paid on 1
  2. Bo owes Cy 0 of 10 coins by 3: paid on 2
  3. Cy owes Bo 4 of 4 coins by 1: unpaid
  4. Bo owes Rosa 0 of 6 coins by 1: paidLate on 2
  5. Rosa owes Cy 2 of 2 bread by 168: unpaid
  6. Cy owes Rosa 3 of 3 wheat by 2: unpaid
  kept {"character":"human p:3","items":[],"coins":{"chapter":5,"count":10},"news":[{"news":"paid","number":2,"with":"Bo","what":"coins","count":10,"owed":10,"by":3,"day":2,"through":true},{"news":"unpaid","number":3,"with":"Bo","mine":true,"what":"coins","count":4,"by":1},{"news":"unpaid","number":5,"with":"Rosa","mine":false,"what":"bread","count":2,"by":168},{"news":"unpaid","number":6,"with":"Rosa","mine":true,"what":"wheat","count":3,"by":2}]}
# startChapter {}: done
[p:2] {"kind":"chapter","playerId":"p:2","what":"began","day":1,"days":168}
[p:100] {"kind":"chapter","playerId":"p:100","what":"began","day":1,"days":168}
board {"asOf":"start","held":[{"character":"human p:2","coins":0},{"character":"human p:1","coins":0}],"waiting":[{"character":"human p:3","chapter":5,"coins":10}]}
= {"coins":[0,0],"chapter":{"id":10801001,"firstDay":5,"days":168,"nutrition":true}}
  kept {"character":"human p:3","items":[],"coins":{"chapter":5,"count":10},"news":[{"news":"paid","number":2,"with":"Bo","what":"coins","count":10,"owed":10,"by":3,"day":2,"through":true},{"news":"unpaid","number":3,"with":"Bo","mine":true,"what":"coins","count":4,"by":1},{"news":"unpaid","number":5,"with":"Rosa","mine":false,"what":"bread","count":2,"by":168},{"news":"unpaid","number":6,"with":"Rosa","mine":true,"what":"wheat","count":3,"by":2}]}
# join {"name":"Cy","character":"f1","description":"","tokenIdentifier":"human p:3","coins":5,"chapter":{"id":5},"deals":true}: done
[p:101] {"kind":"debt","playerId":"p:101","news":"paid","number":2,"with":"Bo","what":"coins","count":10,"owed":10,"by":3,"day":2,"through":true}
[p:101] {"kind":"chapter","playerId":"p:101","what":"ended","coins":15,"onEntering":true}
[p:101] {"kind":"debt","playerId":"p:101","news":"unpaid","number":3,"with":"Bo","mine":true,"what":"coins","count":4,"by":1}
[p:101] {"kind":"debt","playerId":"p:101","news":"unpaid","number":5,"with":"Rosa","mine":false,"what":"bread","count":2,"by":168}
[p:101] {"kind":"debt","playerId":"p:101","news":"unpaid","number":6,"with":"Rosa","mine":true,"what":"wheat","count":3,"by":2}
[p:101] {"kind":"chapter","playerId":"p:101","what":"running","day":1,"days":168,"onEntering":true,"beganAway":true}
= {"coins":[0,0,0],"chapter":{"id":10801001,"firstDay":5,"days":168,"nutrition":true}}
`;

test('a chapter starting, its days, and it ending: by a host, by the clock, and over a step of several days', () => {
  const t = coinsTown([{ id: 'p:1', coins: 7 }, { id: 'p:2', coins: 3, sleep: { on: 'ground', since: 0 } }, { id: 'p:9' }], { world: { clock: { time: 9.5 * DAY_MS } } });
  const { lines, send, pass } = script(t);
  send('endChapter');
  send('setClock', { phase: 'morning' });
  send('startChapter');
  send('startChapter');
  send('setClock', { phase: 'night' });
  send('setClock', { phase: 'morning' });
  send('setCoins', { playerId: 'p:1', coins: 12 });
  send('writeBoard');
  send('setChapterDay', { day: 169 });
  send('setChapterDay', { day: 166 });
  send('startDay');
  pass(1, 'a moment');
  send('startDay');
  pass(DAY_MS - 1, 'the last moment of day 168');
  pass(1, 'the morning after');
  send('writeBoard');
  send('setClock', { phase: 'morning' });
  send('endChapter');
  send('setChapterDay', { day: 1 });
  send('startChapter');
  send('setCoins', { playerId: 'p:2', coins: 1 });
  send('endChapter');
  send('startChapter');
  send('setChapterDay', { day: 167 });
  pass(3 * DAY_MS, 'three days in one step, over its last');
  send('startChapter');
  send('setChapterDay', { day: 168 });
  send('setClock', { phase: 'morning' });
  send('startChapter');
  send('setChapterDay', { day: 168 });
  pass(1, 'a moment');
  send('startDay');
  send('startChapter');
  send('startDay', { first: true });
  send('leave', { playerId: 'p:1' });
  send('startChapter');
  send('leave', { playerId: 'p:2' });
  // What those who come in are told: a new character, one back in the same chapter, one it began without.
  const joins = (name: string, was: object) => send('join', { name, character: 'f1', description: '', tokenIdentifier: `human ${name}`, ...was });
  const { id } = t.game.world.chapter!;
  joins('new', { isNew: true });
  joins('same', { coins: 4, chapter: { id } });
  joins('earlier', { coins: 5, chapter: { id: 1 } });
  joins('unaware', { coins: 6, unaware: true });
  const unaware = [...t.game.world.players.keys()].at(-1);
  send('tellChapter', { playerId: unaware, beganAway: true });
  send('endChapter');
  joins('missed it', { coins: 7 });
  joins('missed its end', { coins: 8, chapter: { id } });
  joins('knew', { coins: 9, chapter: { id, ended: true } });
  joins('new too', { isNew: true });
  expect(lines).toEqual(CHAPTERS.trim().split('\n'));
});

test('offers ending in each of their ways', () => {
  const item = (count: number, what: string) => ({ what, count, when: 'now' });
  const [BREAD, PRICE] = [[item(3, 'bread')], [item(10, 'coins')]];
  const u = coinsTown([
    { id: 'p:1', carrying: { kind: 'bread', count: 9, age: 60_000 }, coins: 1 },
    { id: 'p:2', coins: 12 },
    { id: 'p:3', position: { x: 10, y: 6 }, coins: 5 },
    { id: 'p:9', position: { x: 9, y: 6 } },
  ], { world: { conversations: [{ id: 'c:50', creator: 'p:1', created: 0, numMessages: 0, participants: ['p:1', 'p:2'].map((playerId) => ({ playerId, invited: 0, status: { kind: 'participating' as const, started: 0 } })) }] } });
  const o = script(u);
  let n = 0;
  const offer = (from: string, to: string, give: object[] = BREAD, want: object[] = PRICE) => o.send('offerTrade', { playerId: from, to, offer: `o${++n}`, give, want, at: n });
  const answer = (playerId: string, what: string, more: object = {}) => o.send('answerTrade', { playerId, offer: `o${n}`, what, ...more });
  offer('p:1', 'p:2');
  answer('p:2', 'accept', { done: true });
  answer('p:2', 'accept', { done: true });
  offer('p:1', 'p:2');
  answer('p:2', 'accept', { done: true }); // 2 coins left: fails
  offer('p:1', 'p:2');
  answer('p:2', 'accept'); // told already that it fails
  offer('p:1', 'p:3', [item(1, 'bread')], [item(1, 'coins')]);
  answer('p:3', 'accept'); // traded, though told it would not be
  offer('p:1', 'p:2');
  answer('p:2', 'decline');
  offer('p:1', 'p:2');
  answer('p:1', 'cancel');
  offer('p:1', 'p:2');
  offer('p:1', 'p:2', BREAD, [item(1, 'coins')]); // replaced, to the same
  offer('p:1', 'p:3'); // replaced, to another
  offer('p:3', 'p:1', [item(1, 'coins')], BREAD); // countered
  offer('p:2', 'p:3', [item(1, 'coins')], []);
  offer('p:3', 'p:2', [item(2, 'coins')], []); // replaces their own to another, and counters
  offer('p:3', 'p:2', [item(99, 'coins')], []); // replaces, and can not stand
  offer('p:1', 'p:2');
  offer('p:2', 'p:1', [item(99, 'coins')], []); // counters, and can not stand
  offer('p:1', 'p:9');
  offer('p:1', 'p:77');
  offer('p:1', 'p:2');
  o.pass(OFFER_MS - 1, 'a moment before it lapses');
  o.pass(1, 'it lapses');
  offer('p:1', 'p:2');
  offer('p:3', 'p:2', [], [item(1, 'coins')]);
  u.p('p:2').position = { x: 15, y: 5 };
  o.pass(1, 'p:2 has walked off');
  offer('p:1', 'p:2');
  u.p('p:2').position = { x: 10, y: 5 };
  offer('p:1', 'p:2');
  u.p('p:2').position = { x: 15, y: 5 };
  answer('p:2', 'accept', { done: true }); // apart
  u.p('p:2').position = { x: 10, y: 5 };
  offer('p:1', 'p:2');
  Object.assign(u.p('p:1'), { sleep: { on: 'ground', since: 0 }, energy: { value: 40 } });
  o.pass(1, 'p:1 is asleep');
  delete u.p('p:1').sleep;
  offer('p:1', 'p:2');
  u.p('p:1').hunger!.faintedFor = 1;
  answer('p:2', 'accept', { done: true }); // p:1 has fainted; a tick would wake them, as nobody faints now
  delete u.p('p:1').hunger!.faintedFor;
  u.p('p:3').carrying = { kind: 'wheat', count: 2 };
  setStored(u.game.world.stores, 'chest', 'human p:3', 'bread', { kind: 'bread', count: storeHolds('chest', 'bread') });
  offer('p:1', 'p:3', [item(1, 'bread')], []);
  answer('p:3', 'accept', { done: true }); // arms with something else in them, and a store that is full
  offer('p:1', 'p:3', [{ ...item(1, 'bread'), freshness: 'fresh' }], []);
  u.p('p:1').carrying!.age = 0.8 * STACK_KINDS.bread.keepsMs!;
  answer('p:3', 'accept', { done: true }); // stale since
  offer('p:1', 'p:2');
  o.send('startChapter');
  answer('p:2', 'accept', { done: true });
  offer('p:1', 'p:2', BREAD, []);
  offer('p:2', 'p:3', [], [item(1, 'coins')]);
  o.send('leave', { playerId: 'p:2' });
  expect(o.lines).toEqual(OFFERS.trim().split('\n'));
});

test('debts, from made to paid, overdue and unpaid: into the hands, through the town, and with one of the two away (town-g8u)', () => {
  const owed = (count: number, what: string, by: number) => ({ what, count, when: { by } });
  const u = coinsTown([
    { id: 'p:1', coins: 1, knowsDebts: true },
    { id: 'p:2', carrying: { kind: 'flour', count: 20 }, coins: 30, knowsDebts: true },
    { id: 'p:3', position: { x: 10, y: 6 }, coins: 5 },
  ], {
    names: { 'p:1': 'Rosa', 'p:2': 'Bo', 'p:3': 'Cy' },
    things: [{ id: 'board:1', kind: 'board', cells: [[11, 6]] }],
    world: { chapter: { id: 5, firstDay: 1, days: 168 } },
  });
  const o = script(u);
  // After each step, the debts and what the town keeps.
  const state = () => {
    const { debts, kept } = u.game.world;
    o.lines.push(...debts.map((d) => `  ${d.number}. ${d.owes.name} owes ${d.owed.name} ${d.left} of ${d.count} ${d.what} by ${d.by}: ${d.state}${d.paidOn ? ` on ${d.paidOn}` : ''}`), ...[...kept.values()].map((k) => `  kept ${JSON.stringify(k)}`));
  };
  const send = (name: string, args: object = {}) => (o.send(name, args), state());
  let n = 0;
  const deal = (from: string, to: string, give: object[], want: object[]) => {
    send('offerTrade', { playerId: from, to, offer: `o${++n}`, give, want, at: n });
    send('answerTrade', { playerId: to, offer: `o${n}`, what: 'accept', done: true });
  };
  const pay = (playerId: string, debt: number, count: number, told: object, more: object = {}) =>
    send('pay', { playerId, character: `human ${playerId}`, chapter: 5, debt, count, told: { to: 'Rosa', what: 'flour', left: 0, state: 'paid', ...told }, ...more });
  deal('p:1', 'p:2', [{ what: 'coins', count: 1, when: 'now' }], [owed(5, 'flour', 2)]);
  deal('p:2', 'p:3', [owed(10, 'coins', 3)], [owed(4, 'coins', 1)]);
  deal('p:2', 'p:1', [owed(6, 'coins', 1)], []);
  deal('p:1', 'p:3', [owed(2, 'bread', 168)], [owed(3, 'wheat', 2)]);
  pay('p:2', 1, 2, { left: 3, state: 'outstanding' });
  pay('p:2', 1, 9, {});
  pay('p:2', 1, 3, { left: 0, state: 'paid', through: true }); // told it went through the town
  pay('p:2', 1, 3, {}); // nothing is owed any more
  send('leave', { playerId: 'p:1' });
  u.p('p:2').position = { x: 10, y: 7 };
  pay('p:2', 4, 2, { what: 'coins', left: 4, state: 'outstanding', through: true });
  o.pass(1, 'a moment');
  send('startDay'); // debts 3 and 4 are overdue: one of Rosa, who is away, and one of Cy, whose CLI is told of none
  pay('p:2', 4, 1, { what: 'coins', left: 3, state: 'overdue', through: true });
  send('join', { name: 'Rosa', character: 'f1', description: '', tokenIdentifier: 'human p:1', coins: 0, chapter: { id: 5 }, deals: true });
  u.p('p:100').position = { x: 2, y: 2 }; // they come in anywhere
  send('tellDebts', { playerId: 'p:3' });
  send('leave', { playerId: 'p:3' });
  pay('p:2', 2, 10, { to: 'Cy', what: 'coins', through: true });
  send('collect', { playerId: 'p:2' });
  pay('p:2', 4, 3, { what: 'coins', state: 'paid', through: true }); // paid late, though told it was in time
  send('setChapterDay', { day: 167 });
  for (const p of u.game.world.players.values()) p.lastInput = 1e12;
  o.pass(3 * DAY_MS, 'three days in one step, over the last');
  state();
  delete u.p('p:2').sleep;
  u.p('p:2').energy = { value: 90 };
  pay('p:2', 3, 4, { what: 'coins' });
  pay('p:100', 5, 2, { to: 'Cy', what: 'bread' }, { character: 'human p:1' });
  send('startChapter');
  send('join', { name: 'Cy', character: 'f1', description: '', tokenIdentifier: 'human p:3', coins: 5, chapter: { id: 5 }, deals: true });
  expect(o.lines).toEqual(DEBTS.trim().split('\n'));
});
