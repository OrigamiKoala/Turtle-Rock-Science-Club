/**
 * content.ts - Verified learning content, prompts, predictions, hints, and concepts.
 */

export interface StageOption {
  id: string;
  text: string;
  isCorrect: boolean;
  feedback: string;
}

export interface NamingCardData {
  title: string;
  body: string;
}

export interface StageContent {
  id: number;
  title: string;
  prompt: string;
  operatingText: string;
  options: StageOption[] | null;
  hints: string[];
  namingCard: NamingCardData;
}

export const VOCABULARY_SCHEDULE: Record<string, number> = {
  charge: 1,
  "closed loop": 2,
  current: 3,
  "flow rate": 3,
  "energy transfer": 4,
};

export const STAGES_CONTENT: Record<number, StageContent> = {
  1: {
    id: 1,
    title: "Stage 1: Inside the Wire",
    prompt: "What is already inside the copper wire before closing the switch?",
    operatingText: "Slide the magnifier over the wire to look inside.",
    options: [
      {
        id: "empty",
        text: "The wire is empty until the battery pushes electricity into it.",
        isCorrect: false,
        feedback: "Look through the magnifier: blue particles are already sitting inside every part of the wire.",
      },
      {
        id: "prefilled",
        text: "The wire is already packed with particles that jiggle in place.",
        isCorrect: true,
        feedback: "The wire is already full of particles before anything is turned on.",
      },
    ],
    hints: [
      "Slide the magnifier over any section of wire.",
      "Look at whether the blue particles wait at the battery or fill the whole wire.",
      "Check whether particles are present even while the switches are open.",
    ],
    namingCard: {
      title: "Charges in Metal",
      body: "Every metal wire is naturally packed with tiny movable charges. The battery does not create them; they are already there.",
    },
  },

  2: {
    id: 2,
    title: "Stage 2: The Return Switch",
    prompt: "What happens to the bulb if we open Switch B, located after the bulb?",
    operatingText: "Choose a prediction, then click Switch B to test it.",
    options: [
      {
        id: "stay_lit",
        text: "The bulb stays lit because electricity already reached it.",
        isCorrect: false,
        feedback: "When Switch B opened, the bulb went dark immediately and all charges stopped.",
      },
      {
        id: "turns_off",
        text: "The bulb turns off immediately.",
        isCorrect: true,
        feedback: "Opening Switch B stopped every charge in the wire at the exact same instant.",
      },
    ],
    hints: [
      "Click Switch B to open or close it.",
      "Watch what happens to the blue charges near the bulb the moment Switch B opens.",
      "Notice whether charges can keep moving when the path ahead is blocked.",
    ],
    namingCard: {
      title: "The Closed Loop",
      body: "Charges can only move if they have an unbroken path all the way back to the battery. We call this a closed loop.",
    },
  },

  3: {
    id: 3,
    title: "Stage 3: The Flow Meters",
    prompt: "How does the flow rate entering the bulb compare with the flow rate leaving it?",
    operatingText: "Turn on the circuit and press Record Flow to compare the meters.",
    options: [
      {
        id: "fewer_exit",
        text: "Fewer charges leave because the bulb uses some up.",
        isCorrect: false,
        feedback: "Meter 1 and Meter 2 show identical counts: no charges are consumed.",
      },
      {
        id: "equal_exit",
        text: "The same number of charges enter and leave.",
        isCorrect: true,
        feedback: "Every charge that enters the bulb exits into the return wire.",
      },
    ],
    hints: [
      "Press Record Flow while both switches are closed.",
      "Compare the number on Meter 1 with the number on Meter 2 in the log.",
      "Check whether any charges vanish inside the bulb or continue out the other side.",
    ],
    namingCard: {
      title: "Electric Current",
      body: "The flow rate of charges is called electric current. The bulb does not eat charges; moving charges transfer energy as light and heat.",
    },
  },

  4: {
    id: 4,
    title: "Stage 4: Complete the Loop",
    prompt: "Connect the jumper wire to light both bulbs.",
    operatingText: "Click the open gap to connect the jumper wire.",
    options: null,
    hints: [
      "Click the open terminal gap to place the jumper wire.",
      "Trace the path from the positive terminal through both bulbs and back to the negative terminal.",
      "Make sure there are no open breaks anywhere in the ring.",
    ],
    namingCard: {
      title: "Energy Transfer in a Loop",
      body: "A circuit is like a bicycle chain. When the chain moves, every link moves together, transferring energy around the entire loop.",
    },
  },
};
