// What people say. Short, ordinary, a little funny. {name} is whoever they are
// talking to, {room} the room they mean, {me} the speaker.
export const LINES = {
  hm: ['Hm?', 'What was that?', 'Hello?', 'Hm.', 'Did you hear that?'],
  hm_eye: ['Is someone there?', 'Who is that?', 'Hey... hello?', 'Something moved.', 'Hm?'],
  hm_door: ['Who left that open?', 'That door was shut.', 'I closed that. I know I did.', 'Draught again?'],
  hm_light: ['Who turned the lights off?', 'Dark in there.', 'Bulb gone?', 'That was lit a minute ago.'],
  hm_gone: ['Wait. Where did it go?', 'That was right there.', 'Something is missing.'],
  hm_glass: ['Is that glass?', 'Careful. Broken glass.', 'Who broke this?'],
  hm_coin: ['A coin?', 'Lucky day.', 'Who throws money around?'],
  hm_ringer: ['Whose phone is that?', 'Someone get that.', 'Is that a phone?'],
  dismiss: ['Just the pipes.', 'Old building.', 'Nothing. Get a grip.', 'I need more coffee.', 'Must be the air vents.', 'Too many crime shows.'],
  dismiss_wary: ['Could have sworn...', 'Second time tonight.', 'I do not like this.', 'Keep your eyes open, {me}.'],
  go_look: ['I will take a look.', 'Better check.', 'Fine. I will go.', 'One quick look.'],
  found_nothing: ['Nobody here.', 'Empty.', 'All clear. I think.', 'Nope. Nothing.'],
  fix_door: ['There. Shut.', 'Close the doors, people.'],
  fix_light: ['Let there be light.', 'Better.'],
  search: ['I know you are here.', 'Come on out.', 'Where did you go?', 'Not under here...', 'Easy now.'],
  check_hide: ['Anyone in here?', 'Let us see...', 'Only one way to know.'],
  give_up: ['Gone. If they were ever here.', 'Lost them.', 'Back to it, then.', 'Nobody will believe me.', 'Maybe I need a holiday.'],
  spot: ['Hey! You there!', 'Stop right there!', 'You! Hands!', 'Hold it!', 'Oi! Who are you?'],
  chase: ['Stop!', 'Come back here!', 'Got you now!', 'Do not run!'],
  lost: ['Where did they go?', 'Lost sight!', 'They were right here.', 'Damn it.'],
  winded: ['I am too old for this.', 'Need... a second...', 'So fast...'],
  strike_miss: ['Slippery...', 'Nearly!', 'Whoa!'],
  hit: ['Got you!', 'Not so fast!', 'End of the line.'],
  call_seen: ['Intruder in the {room}!', 'All units, {room}! Now!', 'I have eyes on someone, {room}!'],
  call_odd: ['Something is off in the {room}.', 'Can someone check the {room}?', 'Odd one: {room}.'],
  call_down: ['{name} is down! {room}!', 'Man down, {room}!', 'We have someone out cold in the {room}.'],
  call_vault: ['The vault! They hit the vault!', 'Vault is open! Lock it all down!'],
  copy: ['Copy. On my way.', 'Heading there.', 'Roger that.', 'Moving.'],
  hold_door: ['I have got the door.', 'Nobody gets past me.', 'Watching this side.'],
  order: ['{name}, take the {room}.', '{name}, check the {room}.', 'Sweep the {room}, {name}.'],
  stand_down: ['Stand down. Stay sharp.', 'Back to your rounds.', 'All right, breathe. Rounds.'],
  roll_call: ['{name}, check in.', '{name}, you there?', 'Radio check, {name}.'],
  roll_ok: ['All good here.', 'Here. Bored.', 'Still awake.', 'Quiet as a grave.'],
  roll_silent: ['{name}? Answer me.', 'Not like {name} to go quiet.', 'Somebody find {name}.'],
  greet: ['Evening, {name}.', 'Hey {name}.', 'All right, {name}?', '{name}.', 'Long night, {name}?'],
  scream: ['Aah!', 'Who are you?!', 'Oh no. Oh no no no.', 'Security! Security!'],
  tell: ['There is someone in the {room}!', 'A stranger! In the {room}!', 'I saw them, {name}! The {room}!'],
  told: ['Stay here. I will handle it.', 'Show me. No, wait. Stay.', 'On it. Lock yourself in.'],
  cower: ['Please just go.', 'I did not see anything.', 'I want to go home.'],
  go_home: ['I\'m going home.', 'Nope. Nope. Bye.', 'I don\'t get paid enough.', 'Tell the boss I left.'],
  evacuate: ['Everybody out!', 'Leave the coffee, Dave.', 'Is this a drill?', 'I am not paid for this.'],
  wake: ['Ugh... my head.', 'What happened?', 'Who... someone jumped me!'],
  woken: ['{name}! Wake up!', 'Come on, {name}, eyes open.', 'Are you all right?'],
  asleep: ['Zzz...', 'Zzz... five more minutes...'],
  coffee: ['Finally.', 'Tastes like the machine.', 'That is the stuff.'],
  smoke: ['Last one. I mean it.', 'Nice night.', 'Stars are out.'],
  phone: ['No, I am at work, Mum.', 'Did she fall asleep all right?', 'Two more hours. Love you.', 'Tell him it is in the fridge.'],
  window: ['City never sleeps.', 'It is raining again.', 'Look at that moon.'],
  yawn: ['*yawn*', 'What time is it?', 'Four more hours.'],
  work: ['Why is it red?', 'Who wrote this?', 'Save. Save again.', 'One more email.'],
  eat: ['Cold pizza. Again.', 'Who ate my yoghurt?', 'Best meal of the day.'],
  art: ['I do not get it.', 'Worth more than my house.', 'It is a blue square.'],
  repair: ['Righty tighty...', 'That should hold.', 'Who wired this?'],
  clean: ['Mug rings. Everywhere.', 'They have bins, you know.', 'Shine, you beauty.'],
  bark: ['Woof!', 'Woof! Woof!'],
  sniff: ['*sniff sniff*'],
  dog_play: ['*wag wag*'],
  drone: ['SCANNING'],
};
// Small talk, line by line: a, b, a, b. Pairs pick one; some only fit once
// something has happened tonight.
export const CHATS = [
  ['How is the knee?', 'Only hurts when it rains.', 'So, always.', 'So, always.'],
  ['You hear they are cutting night pay?', 'They say that every year.', 'This time there is a memo.'],
  ['My kid wants a snake.', 'Get a fish.', 'She wants to feed the fish to the snake.'],
  ['Who ate my sandwich?', 'It had no name on it.', 'It had my FACE on it, {b}.'],
  ['What is in that vault, anyway?', 'Not allowed to know.', 'So you do not know.', 'I am not allowed to say that.'],
  ['The third floor smells of toast.', 'There is no third floor.', '...'],
  ['Did the dog bring you that shoe?', 'It is not even my shoe.'],
  ['Coffee is burnt.', 'Coffee is always burnt.', 'More burnt, then.'],
  ['I saw a fox by the gate.', 'You saw a bin.', 'It winked at me.'],
];
export const CHATS_WARY = [
  ['You feel that? Something is off.', 'You always say that.', 'And I am always right. Once.'],
  ['Found a door wide open.', 'Which one?', 'The {room}. I shut it myself.', 'I will keep an eye out.'],
  ['I heard steps before.', 'Me too.', 'Let us walk past there again.'],
];
export const GUARD_NAMES = ['Rosa', 'Milo', 'Frank', 'Ines', 'Otto', 'Bea', 'Hugo', 'Nadia', 'Walt', 'Petra', 'Sam', 'Yusuf'];
export const WORKER_NAMES = ['Dave', 'Lena', 'Theo', 'Mina', 'Gus', 'Aiko', 'Carla', 'Finn', 'Jun', 'Olive', 'Raj', 'Tess'];
export const CLEANER_NAMES = ['Agnes', 'Boris', 'Mags', 'Tomek'];
export const DOG_NAMES = ['Biscuit', 'Major', 'Pickle', 'Duchess'];
export const CAPTAIN_NAMES = ['Captain Voss', 'Captain Okoro', 'Captain Lindqvist', 'Captain Reyes'];
export const JOBS = {
  guard: ['night guard', 'patrol', 'security'], worker: ['analyst', 'accountant', 'archivist', 'designer', 'engineer', 'intern'],
  cleaner: ['cleaner'], sentry: ['door sentry'], captain: ['shift captain'], hound: ['guard dog'], drone: ['camera drone'],
};
