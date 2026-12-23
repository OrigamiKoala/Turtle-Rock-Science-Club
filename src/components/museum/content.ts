/**
 * Every word a visitor reads at an exhibit, in one place.
 *
 * Rules (checked by scripts/check-museum.mjs):
 *  - `ask` and `goal` never use a word listed in `terms`. The word comes in `after`.
 *  - The first two hints are questions. The third says what to do with your hands.
 */

export interface StepText {
  goal: string;
  /** asked before the controls work */
  predict?: { q: string; options: string[]; right: number };
  hints: [string, string, string];
  after: string;
}
export type FullGame =
  | { label: string; kind: 'game'; id: string }
  | { label: string; kind: 'page'; id: 'slingshot' | 'crucible' | 'circuits' | 'titration' }
  | { label: string; kind: 'frame'; url: string }
  | { label: string; kind: 'link'; url: string };
export interface StationText {
  title: string;
  ask: string;
  /** words that must wait until the visitor has seen the thing */
  terms: string[];
  steps: StepText[];
  full: FullGame[];
}

export const STATION_TEXT: Record<string, StationText> = {
  pendulum: {
    title: 'The Long Swing',
    ask: 'Nobody pushes this ball sideways. Will it always knock over the same pin?',
    terms: ['rotation', 'foucault', 'precession'],
    steps: [
      {
        goal: 'Start the swing and speed up the hours. Keep watching until five pins are down.',
        predict: { q: 'Six hours from now, what will the line of the swing do?', options: ['Stay the same', 'Turn slowly', 'Wobble at random'], right: 1 },
        hints: [
          'Which pins fall first, and which fall next? Is there a pattern?',
          'Nothing pushes the ball sideways. What else in this room could be moving?',
          'Press Swing, then turn the hours knob up and wait for five pins.',
        ],
        after: "The ball keeps its line. The floor turns under it, because the Earth is spinning. Léon Foucault hung a ball like this in Paris in 1851, and people could watch the Earth turn. We call it a Foucault pendulum.",
      },
      {
        goal: 'Find a place on Earth where the swing line does not turn at all. Let six hours pass there.',
        hints: [
          'At which places does the floor turn like a merry-go-round? At which does it only get carried along?',
          'What happens to the turning as you go from Alaska toward Brazil?',
          'Turn the place knob to 0°, then let the hours run.',
        ],
        after: 'At the equator the floor is carried east, but it does not twist. South of there the line turns the other way.',
      },
      {
        goal: 'Find a place where the line makes one whole turn in about 24 hours.',
        hints: [
          'At 34° north one turn takes about 43 hours. Does it take longer or shorter as you go north?',
          'Where would you stand to spin exactly once each time the Earth spins once?',
          'Turn the place knob all the way to one end, then let the hours run.',
        ],
        after: 'At a pole you stand on the axis, so the floor turns once as the Earth turns once. That takes 23 hours and 56 minutes. The day on your clock is 4 minutes longer because the Earth also moves around the Sun.',
      },
    ],
    full: [],
  },
  slingshot: {
    title: 'Throw a Probe',
    ask: 'The Sun pulls on everything here. How can a small probe avoid falling in?',
    terms: ['orbit', 'gravity assist', 'launch window'],
    steps: [
      {
        goal: 'Send the probe once around the Sun without touching it.',
        hints: [
          'Which way is the probe pointing now, and where does the Sun pull it?',
          'What would the pull do to a probe that is moving sideways, not inward?',
          'Turn the direction knob to 0°, set the speed near 30 km/s, and press Launch.',
        ],
        after: 'The Sun never stops pulling. With enough sideways speed the probe keeps falling and keeps missing. That is what an orbit is.',
      },
      {
        goal: "Jupiter is crossing the probe's path. Reach the outer ring, 9.5 AU out, with the last bit of fuel.",
        predict: { q: 'After it passes close to Jupiter, how fast will the probe be moving, measured from the Sun?', options: ['Slower', 'The same', 'It depends on which side it passes'], right: 2 },
        hints: [
          'When they meet, is the probe ahead of Jupiter or behind it?',
          'If Jupiter pulls the probe forward along its own path, what happens to the speed on the graph?',
          'Turn the direction to about 85° and use 1.2 km/s. Then change one thing at a time.',
        ],
        after: 'Jupiter pulled the probe along with it and gave it speed, with no fuel. Passing on the other side takes speed away. Pilots call this a gravity assist. Jupiter pulls 10 times harder here than in real life, so that you can aim by hand.',
      },
      {
        goal: 'Leave from Earth and pass within 0.5 AU of Jupiter. You can pick the launch date.',
        hints: [
          'The trip takes about three years. Where will Jupiter be when the probe gets there?',
          'What happens to the dotted line, and to Jupiter, when you change only the date?',
          'Set the direction to 0° and full fuel. Then move the date until the dotted line meets Jupiter.',
        ],
        after: 'You aimed at where Jupiter was going to be. Good dates come back about every 13 months. Mission planners call each one a launch window.',
      },
    ],
    full: [
      { label: 'Gravity Slingshot', kind: 'page', id: 'slingshot' },
      { label: 'Orbital Slingshot', kind: 'game', id: 'orbit' },
    ],
  },
  starlight: {
    title: 'Messages in Light',
    ask: 'Nobody has visited this star. How could we know what it is made of?',
    terms: ['spectrum', 'spectra', 'doppler', 'redshift'],
    steps: [
      {
        goal: 'The star’s light has dark gaps. Light each lamp, then mark the gases you think are in the star.',
        predict: { q: 'Two lamps hold different gases. Will their light have the same set of colors?', options: ['The same colors', 'Different colors', 'No colors, only white'], right: 1 },
        hints: [
          'Where do a lamp’s bright lines fall compared with the dark gaps?',
          'Does every line of that lamp have a gap to match, or only some of them?',
          'Mark a gas only if all of its lines sit on gaps. Then press Check.',
        ],
        after: 'Each gas gives off, and soaks up, its own set of colors. That set is called a spectrum. It works like a fingerprint. Helium was first noticed in sunlight in 1868, years before anyone found it on Earth.',
      },
      {
        goal: 'This light is from a far galaxy. The gaps look like hydrogen, but nothing lines up. Move the lamp until it does.',
        hints: [
          'Are the gaps closer to the red end or the blue end than they should be?',
          'What happens to the lamp’s lines when the lamp moves toward you? And away?',
          'Slide the lamp speed toward "away" until all four lines sit on the gaps. Then press Check.',
        ],
        after: 'When a light source moves away, its waves reach us stretched, so every line shifts toward red. Moving closer shifts them toward blue. This is the Doppler effect, and it tells us how fast stars and galaxies move.',
      },
    ],
    full: [{ label: 'Starlight Decoder', kind: 'game', id: 'spectra' }],
  },
  molecule: {
    title: 'Build a Molecule',
    ask: 'If you snap atoms together, who decides the shape?',
    terms: ['tetrahedral', 'tetrahedron', 'vsepr', 'covalent'],
    steps: [
      {
        goal: 'Join one carbon and four hydrogens. Drag one atom onto another to connect their pegs.',
        predict: { q: 'What shape will it settle into?', options: ['A flat cross', 'All four on one side', 'Spread out in every direction'], right: 2 },
        hints: [
          'How many pegs does each kind of atom have?',
          'What would four arms do if each one pushed the others away?',
          'Drag each hydrogen onto the carbon. Then spin the molecule to see it from all sides.',
        ],
        after: 'Each peg is a pair of shared electrons, called a bond. Electron pairs push each other away, so the four bonds spread as far apart as they can. This shape is a tetrahedron. The molecule is methane, the gas in many stoves.',
      },
      {
        goal: 'Join one oxygen and two hydrogens.',
        predict: { q: 'Oxygen has two pegs. Will the three atoms sit in a straight line?', options: ['Straight line', 'Bent'], right: 1 },
        hints: [
          'Two pegs would point opposite ways if nothing else were there. Is anything else there?',
          'Oxygen has electrons it does not share. Would they take up room?',
          'Drag both hydrogens onto the oxygen and watch the angle.',
        ],
        after: 'Water is bent, at about 104.5°. Oxygen keeps two pairs of electrons to itself, and those pairs push the bonds down. The bend is a big part of why ice floats and why water dissolves so many things.',
      },
      {
        goal: 'Join one carbon and two oxygens, with no pegs left over.',
        hints: [
          'Carbon has four pegs and each oxygen has two. How can they all be used?',
          'Could two atoms be joined by more than one peg?',
          'Drag an oxygen onto the carbon twice. Then do the same with the other one.',
        ],
        after: 'Two shared pairs between the same atoms make a double bond. Carbon has only two directions of electrons now, so they point opposite ways and carbon dioxide is straight.',
      },
    ],
    full: [{ label: 'Molecule Builder', kind: 'game', id: 'molecule' }],
  },
  titration: {
    title: 'One Drop Too Many',
    ask: 'The flask holds a clear acid. How can you measure how strong it is with a tube, a tap and a dye?',
    terms: ['titration', 'equivalence', 'neutralize'],
    steps: [
      {
        goal: 'Open the tap and let the base run into the acid. Stop when the color first stays pink.',
        predict: { q: 'How will the color change as the base goes in?', options: ['A little pinker with every drop', 'Clear for a long time, then suddenly pink', 'Pink at first, then clear'], right: 1 },
        hints: [
          'What do you see just where each drop lands? Is it lasting longer than before?',
          'How big should your drops be when you are close?',
          'Run the tap fast to about 23 mL. Then close it and use One Drop until the pink stays.',
        ],
        after: 'The base cancels the acid drop by drop. When the last of the acid is gone, a single drop changes the pH a lot, and the dye turns. Measuring this way is called a titration.',
      },
      {
        goal: 'This acid is a mystery. Find how much base it needs, then work out its strength and set the dial.',
        hints: [
          'At the color change, the acid and the base are equal. How many mL of each did you use?',
          'If the acid needed more base than its own volume, is it stronger or weaker than the base?',
          'Multiply the base volume by 0.100, then divide by 20.0. Set the dial to that number and press Check.',
        ],
        after: 'You measured something you could not see: strength × volume is the same on both sides when they cancel. Labs use this to check vinegar, pool water and medicine.',
      },
    ],
    full: [{ label: 'Titration Lab', kind: 'page', id: 'titration' }],
  },
  crucible: {
    title: 'No Leftovers',
    ask: 'Two gases go in. Why do some pieces always seem to be left over?',
    terms: ['limiting', 'stoichiometry', 'mole ratio'],
    steps: [
      {
        goal: 'Make at least four waters with nothing left floating around.',
        predict: { q: 'You put in 4 hydrogens and 4 oxygens. How many waters can you make?', options: ['4', '8', '2'], right: 0 },
        hints: [
          'After a run, which gas is left over?',
          'Look at one water. How many red atoms does it use, and how many come in one oxygen?',
          'Put in twice as many hydrogens as oxygens, such as 4 and 2, and press Spark.',
        ],
        after: 'It takes 2 hydrogens for every 1 oxygen. The gas that runs out first sets how much you can make, and it is called the limiting reactant. Every atom that went in is still there at the end.',
      },
      {
        goal: 'Make exactly four ammonias with nothing left over.',
        hints: [
          'How many nitrogen atoms come in one nitrogen molecule?',
          'One ammonia has 1 nitrogen and 3 hydrogens. How many atoms of each do four need?',
          'Four ammonias need 4 nitrogen atoms and 12 hydrogen atoms. Each gas comes in pairs.',
        ],
        after: 'One nitrogen and three hydrogens make two ammonias. Factories run this reaction to make fertilizer. In real life it needs high pressure, about 450 °C and a catalyst.',
      },
      {
        goal: 'Burn three methanes completely, with no spare oxygen.',
        hints: [
          'Each methane makes one carbon dioxide and two waters. How many red atoms is that?',
          'How many oxygen molecules bring that many red atoms for one methane? For three?',
          'Set methane to 3 and try 6 oxygens.',
        ],
        after: 'One methane needs two oxygens. With too little oxygen a real flame makes soot and carbon monoxide, which is why gas heaters need fresh air.',
      },
    ],
    full: [
      { label: 'Molar Crucible', kind: 'page', id: 'crucible' },
      { label: 'Reactor Line', kind: 'game', id: 'reactor' },
    ],
  },
  ariadne: {
    title: 'What Makes It Gold?',
    ask: 'Atoms are built from only three kinds of parts. Which part decides what element you have?',
    terms: ['isotope', 'ion', 'atomic number'],
    steps: [
      {
        goal: 'Turn the three dials until the screen says Oxygen.',
        predict: { q: 'Which dial will change the name on the screen?', options: ['Red parts', 'Gray parts', 'Small blue parts'], right: 0 },
        hints: [
          'Turn one dial at a time. What changes on the screen, and what stays?',
          'If only one dial changes the name, how far does it have to go?',
          'Turn the red dial to 8.',
        ],
        after: 'Only the red parts, the protons, decide the element. Their count is the atomic number. An atom with 79 protons is gold, whatever else it has.',
      },
      {
        goal: 'Make carbon with a mass of 14 and no charge.',
        hints: [
          'Which parts make the mass go up? Which parts change the charge?',
          'Carbon has 6 red parts. How many gray ones bring the mass to 14?',
          'Set red to 6, gray to 8 and blue to 6.',
        ],
        after: 'Protons and neutrons give an atom its mass, and electrons balance the charge. Carbon atoms with different numbers of neutrons are isotopes. Carbon-14 slowly breaks down, so scientists use it to date old wood and bone.',
      },
    ],
    full: [
      { label: 'Ariadne Console', kind: 'frame', url: 'ariadne-console/index.html' },
      { label: 'Chemistry Text Adventure', kind: 'game', id: 'adventure' },
    ],
  },
  lightbender: {
    title: 'Bend the Beam',
    ask: 'Light goes straight. So how can you make it turn a corner?',
    terms: ['refraction', 'refract', 'dispersion', 'reflection'],
    steps: [
      {
        goal: 'Turn the two mirrors so the laser gets around the wall and hits the sensor.',
        hints: [
          'The beam hits the first mirror. Which way does it leave?',
          'If you turn a mirror a little, does the beam turn by the same amount or more?',
          'Set the first mirror near 45° so the beam goes straight back. Then turn the second near 135°.',
        ],
        after: 'Light leaves a mirror at the same angle it came in. This is reflection. Turning a mirror by 1° turns the beam by 2°.',
      },
      {
        goal: 'The sensor is a little to the side. Move the beam over by turning the block of glass.',
        predict: { q: 'The beam goes in one side and out the other. How will it leave the block?', options: ['At a new angle', 'In the same direction, but shifted over', 'It will not come out'], right: 1 },
        hints: [
          'What does the beam do at the first face? And at the second?',
          'When is the shift bigger: when the beam hits the face straight on, or at a slant?',
          'Turn the block to about 150° and then move it one degree at a time.',
        ],
        after: 'Light travels slower in glass, so it turns when it enters at a slant. It turns back by the same amount when it leaves. This bending is called refraction.',
      },
      {
        goal: 'Three lasers share one path: red, green and blue. Send each one to its own sensor.',
        predict: { q: 'All three hit the glass at the same place. Will they bend by the same amount?', options: ['Yes, the same', 'Red bends most', 'Blue bends most'], right: 2 },
        hints: [
          'At which angles do the three beams come out apart?',
          'Which face does the light leave by? What if it leaves at a very shallow slant?',
          'Turn the glass to about 24° and then move it half a degree at a time.',
        ],
        after: 'Glass slows blue light a little more than red, so blue bends more. This spreading is called dispersion. It is how a prism makes a rainbow from white light.',
      },
    ],
    full: [{ label: 'Lightbender', kind: 'game', id: 'optics' }],
  },
  circuits: {
    title: 'All the Way Around',
    ask: 'The battery is on one side and the bulb is on the other. Which switch matters more?',
    terms: ['circuit', 'current', 'series'],
    steps: [
      {
        goal: 'Light the bulb. Try each switch on its own first.',
        predict: { q: 'You close only the switch between the battery and the bulb. The other one stays open. What happens?', options: ['The bulb lights', 'The bulb lights for a moment', 'Nothing lights'], right: 2 },
        hints: [
          'Watch the beads in the wire. What do they do when only one switch is closed?',
          'If the beads cannot leave the far side of the bulb, can any more come in?',
          'Close both switches.',
        ],
        after: 'The wire was full of charges the whole time. They all move together, or not at all, so the path has to be a complete loop. That loop is called a circuit.',
      },
      {
        goal: 'The two meters count beads per second, before and after the bulb. Light the bulb, then press Read Meters.',
        predict: { q: 'Compared with the first meter, what will the second one show?', options: ['Less, the bulb uses some up', 'The same', 'More'], right: 1 },
        hints: [
          'Do beads pile up or disappear anywhere in the loop?',
          'If fewer came out than went in, what would build up inside the bulb?',
          'Close both switches, then press Read Meters.',
        ],
        after: 'The same number come out as go in. The flow of charge is called current, and the bulb does not use it up. What the bulb takes is energy, which leaves as light and heat.',
      },
      {
        goal: 'There is a second bulb now, and a gap in the wire. Light both bulbs.',
        predict: { q: 'Both bulbs are in the same loop. How bright will they be?', options: ['Both as bright as before', 'The first bright, the second dim', 'Both dimmer than before'], right: 2 },
        hints: [
          'Where does the loop stop being a loop?',
          'What could you put across the gap so the beads can get past?',
          'Press the copper strip into the gap and close both switches.',
        ],
        after: 'Two bulbs in one loop make it harder for charge to flow, so the flow is smaller everywhere, and both bulbs are dimmer. Parts joined in one loop like this are in series.',
      },
    ],
    full: [
      { label: 'Electric Circuit Loop', kind: 'page', id: 'circuits' },
      { label: 'Short Circuit', kind: 'game', id: 'circuit' },
    ],
  },
  deflector: {
    title: 'Invisible Beams',
    ask: 'Four beams look the same. What happens when they fly between two metal plates?',
    terms: ['electron', 'proton', 'neutron', 'electric field'],
    steps: [
      {
        goal: 'Send beam A into the target ring on the screen.',
        predict: { q: 'The top plate is made positive. Beam A will bend…', options: ['Up, toward it', 'Down, away from it', 'I cannot know yet'], right: 2 },
        hints: [
          'Turn the plate dial a little. Which way does the glow move?',
          'If you flip which plate is positive, which way will it go?',
          'Turn the dial until the bright spot is inside the ring.',
        ],
        after: 'Until you try it, you cannot tell which way it will go. The plates push on the beam only if it carries charge. How far it bends depends on how strong the plates are.',
      },
      {
        goal: 'Three beams: A, B and C. Decide which charge each one carries, then press Check.',
        hints: [
          'Opposite charges pull together. Which beam goes toward the positive plate?',
          'What would a beam with no charge do between the plates?',
          'Turn the plates up, look at each beam, and set its switch: toward plus means −, straight means 0, away means +.',
        ],
        after: 'A is a beam of electrons, C is protons and B is neutrons. These are the parts atoms are made of. The electrons and protons bend by the same amount here because we gave every beam the same energy.',
      },
      {
        goal: 'Beam D has the same energy as C. Work out how many units of charge each piece carries.',
        hints: [
          'At the same dial setting, how far does D bend compared with C?',
          'If the push doubles and the energy is the same, what happens to the bend?',
          'Set the dial to 40 V, compare the height of C and D, then set the counter and press Check.',
        ],
        after: 'D bends twice as far, so it carries twice the charge. These are the centers of helium atoms: 2 protons and 2 neutrons. Rutherford’s team fired them at gold foil, and that is how the nucleus was discovered.',
      },
    ],
    full: [{ label: 'Beam Deflector Lab', kind: 'frame', url: 'station-1c/index.html' }],
  },
  island: {
    title: 'Three on an Island',
    ask: 'Rabbits would be safer without foxes. Would they be better off?',
    terms: ['carrying capacity', 'food web', 'trophic'],
    steps: [
      {
        goal: 'Take every fox off the island and let the years run.',
        predict: { q: 'With no foxes, what will the number of rabbits do?', options: ['Keep growing', 'Grow, then stay high', 'Grow, then crash'], right: 2 },
        hints: [
          'What do the rabbits need, and how much of it is there?',
          'Look at the grass line. What is it doing when the rabbits are at their peak?',
          'Set foxes to 0 and press Run.',
        ],
        after: 'With nothing to hold them back, the rabbits ate the grass faster than it grew. Then most of them starved. The number of animals a place can feed for a long time is its carrying capacity.',
      },
      {
        goal: 'Pick starting numbers so all three last 40 years and there are never more than 110 rabbits.',
        hints: [
          'Too many foxes at the start: who runs out first?',
          'Too few foxes: how high does the rabbit line go before the foxes catch up?',
          'Start with about 40 rabbits and 10 foxes, then press Run.',
        ],
        after: 'The lines still go up and down, but each one keeps the others in check. When wolves came back to Yellowstone in 1995, scientists began watching for effects like this. They still argue about how big those effects are.',
      },
    ],
    full: [
      { label: 'Island Keeper', kind: 'game', id: 'ecology' },
      { label: 'Ecosystem Simulator', kind: 'frame', url: 'ecology/index.html' },
    ],
  },
  critters: {
    title: 'Hidden Colors',
    ask: 'Two teal parents. Could they have an orange pup?',
    terms: ['gene', 'recessive', 'dominant', 'allele'],
    steps: [
      {
        goal: 'Pick two teal parents that can have an orange pup.',
        predict: { q: 'Can two teal parents have an orange pup?', options: ['Never', 'Sometimes', 'Half of the time'], right: 1 },
        hints: [
          'Do all the teal parents give the same kind of litters?',
          'If a pup is orange, could one parent alone have given it that color?',
          'Try each pair of teal parents. Have two or three litters from each pair.',
        ],
        after: 'Every critter has two color instructions, one from each parent. These instructions are genes. Teal shows whenever there is one teal gene. That makes teal dominant and orange recessive, so orange can hide.',
      },
      {
        goal: 'Some teal critters hide an orange gene. Mark the ones that do, then press Check.',
        hints: [
          'Which partner would make a hidden orange gene show up most often?',
          'If you pair a teal critter with the orange one, what do the pups tell you?',
          'Pair each teal critter with D, the orange one. Any orange pup means that parent hides orange.',
        ],
        after: 'An orange partner can only give orange genes, so nothing hides. Breeders call this a test cross. If eight pups are all teal, the parent is almost surely pure teal, but you can never be completely certain.',
      },
      {
        goal: 'Pair B with C until they have had at least 60 pups. What share is orange?',
        predict: { q: 'Both parents carry one teal and one orange gene. About how many pups will be orange?', options: ['Half', 'A quarter', 'None'], right: 1 },
        hints: [
          'What happens to the share as the number of pups gets bigger?',
          'There are four ways to pick one gene from each parent. How many have no teal in them?',
          'Choose B and C and press New Litter until the count passes 60.',
        ],
        after: 'Four ways to combine, and only one is orange with orange, so it is about 1 in 4. Small litters can be far off. Big numbers get close. Gregor Mendel counted more than 7,000 peas in one experiment to see this.',
      },
    ],
    full: [{ label: 'Critter Ranch', kind: 'game', id: 'genetics' }],
  },
  epicenter: {
    title: 'Where Did It Shake?',
    ask: 'Three towns felt an earthquake. Nobody saw where it began. Can you find the spot?',
    terms: ['epicenter', 'p-wave', 's-wave', 'trilateration'],
    steps: [
      {
        goal: 'Each town felt two shakes. Read the time between them, and set each ring to the right distance.',
        predict: { q: 'The two shakes start together, but one travels faster. What happens to the time between them farther away?', options: ['It gets longer', 'It stays the same', 'It gets shorter'], right: 0 },
        hints: [
          'Which town has the longest gap? What does that say about its distance?',
          'Look at the line on the chart. What distance goes with that gap?',
          'For each town, turn its dial until the dot on the chart sits on the slanted line.',
        ],
        after: 'The faster shake is the P-wave and the slower one is the S-wave. They leave together, so a longer gap means a longer trip. It works like counting between lightning and thunder.',
      },
      {
        goal: 'A new earthquake. Set the rings, then push the pin into the spot where it began.',
        predict: { q: 'How many towns do you need to be sure of one single spot?', options: ['One', 'Two', 'Three'], right: 2 },
        hints: [
          'What does one ring tell you? Is it a spot, or many spots?',
          'Two rings can cross in two places. How would you choose between them?',
          'Set all three rings. Drag the pin to the place where all three meet, then press Check.',
        ],
        after: 'Three circles share only one point. The spot on the ground above where a quake starts is its epicenter. Phones find your place from satellites in nearly the same way.',
      },
    ],
    full: [{ label: 'Epicenter', kind: 'game', id: 'seismo' }],
  },
  robot: {
    title: 'Tell It Exactly',
    ask: 'The rover does what you say, not what you mean. Can you get it to the flag?',
    terms: ['loop', 'algorithm'],
    steps: [
      {
        goal: 'Write a list of moves that brings the rover to the flag.',
        hints: [
          'Which way is the rover facing? Which way is its left?',
          'Follow the open tiles with your finger. Where does the path turn?',
          'Start with Forward, Turn Right, Forward, Forward, Forward. Run it and see where the rover stops.',
        ],
        after: 'A computer follows your list exactly, in order, even when the list is wrong. Finding the wrong step is called debugging.',
      },
      {
        goal: 'Now there is room for only 5 moves, but the rover starts the list again when it reaches the end.',
        hints: [
          'Does the same shape repeat along the path?',
          'What are the moves for just one stair? Which way must the rover face when it ends?',
          'One stair is Forward, Turn Left, Forward, Turn Right.',
        ],
        after: 'Doing the same steps again and again is a loop. Four moves carried the rover up any number of stairs.',
      },
      {
        goal: 'Same rule, with room for 12 moves. Find the piece of the path that repeats.',
        hints: [
          'The path goes up, over, down and over. Then what?',
          'When the rover has done one full piece, is it facing the way it started?',
          'Move two, turn right, move two, turn right, move two, turn left, move two, turn left.',
        ],
        after: 'You found the pattern and gave the rover one piece of it. A clear list of steps that solves a problem is an algorithm.',
      },
    ],
    full: [{ label: 'Robot Programmer', kind: 'game', id: 'robot' }],
  },
  sort: {
    title: 'Which Is Heavier?',
    ask: 'The cans look the same. The scale only compares two. How few weighings do you need?',
    terms: ['binary search', 'sorting', 'merge'],
    steps: [
      {
        goal: 'Find the heaviest of five cans. Put it at the right end of the shelf. You get four weighings.',
        hints: [
          'After one weighing, which can do you no longer need to think about?',
          'Can the winner of one weighing go straight into the next one?',
          'Leave the heavier can on the scale and swap the other one for a new can each time.',
        ],
        after: 'Every weighing rules out one can, so five cans need four weighings. No trick can do it with fewer.',
      },
      {
        goal: 'Seven cans are already in order, light to heavy. Put the orange can in its place with three weighings.',
        predict: { q: 'Which can should you compare it with first?', options: ['The lightest', 'The middle one', 'The heaviest'], right: 1 },
        hints: [
          'If you start at one end, how many weighings could it take?',
          'Which first weighing rules out the most places, whichever way it tips?',
          'Weigh the orange can against the middle can. Then use the middle of the half that is left.',
        ],
        after: 'Each weighing cut the choices in half: 8 places, then 4, then 2, then 1. This is binary search. In a list of a million names it takes only 20 looks.',
      },
      {
        goal: 'Put six cans in order, light to heavy. You get ten weighings.',
        hints: [
          'You know how to place one can in a row that is already in order. Could you start with a row of one?',
          'Where should each new can be compared first?',
          'Order two cans. Then add the others one at a time, always comparing with the middle first.',
        ],
        after: 'You built a sorted row one can at a time. Computers sort like this too. For big lists they use methods that split the list, because comparing every pair would take far too long.',
      },
    ],
    full: [{ label: 'Sort Squad', kind: 'game', id: 'sort' }],
  },
  cave: {
    title: 'Cave Flyer',
    ask: 'One button. The ship is always falling, or always rising. How far can you get?',
    terms: ['acceleration'],
    steps: [
      {
        goal: 'Fly 1,000 units. Hold the button, or the space bar, to climb. Let go to fall.',
        hints: [
          'When you let go, does the ship drop at once, or does it take a moment?',
          'Is it better to press for a long time, or with many short taps?',
          'Tap about three times a second, and look at the wall ahead, not at the ship.',
        ],
        after: 'The button does not set your speed. It changes your speed, a bit more each moment. That is acceleration, and it is why you have to act early.',
      },
    ],
    full: [{ label: 'SF Cave', kind: 'game', id: 'cave' }],
  },
};
