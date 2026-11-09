/**
 * Electric Circuit Loop verification script. Exits non-zero on any failure.
 * Run: npm run test:circuits
 */
import {
  createCircuitState,
  isLoopClosed,
  calculateDriftVelocity,
  stepSimulation,
  recordTrial,
  CHARGE_COUNT,
} from '../src/components/circuits/physics.ts';
import {
  STAGES_CONTENT,
  VOCABULARY_SCHEDULE,
} from '../src/components/circuits/content.ts';

let failed = 0;
const ok = (cond, desc, extra = '') => {
  if (cond) {
    console.log(`PASS ${desc}${extra ? ' ' + extra : ''}`);
  } else {
    failed++;
    console.error(`FAIL ${desc}${extra ? ' ' + extra : ''}`);
  }
};

console.log('=== [1/5] Checking Circuit Physics & Charge Conservation ===');

let state = createCircuitState();
ok(!isLoopClosed(state), 'initial state is an open circuit');
ok(calculateDriftVelocity(state) === 0, 'initial drift velocity is 0');
ok(state.charges.length === CHARGE_COUNT, `starts with exactly ${CHARGE_COUNT} charges`);

// Switch A alone
state.switchA = true;
state.switchB = false;
ok(!isLoopClosed(state), 'circuit with only Switch A closed remains open');
ok(calculateDriftVelocity(state) === 0, 'no drift with only Switch A closed');

// Switch B alone
state.switchA = false;
state.switchB = true;
ok(!isLoopClosed(state), 'circuit with only Switch B closed remains open');
ok(calculateDriftVelocity(state) === 0, 'no drift with only Switch B closed');

// Both switches closed -> closed loop
state.switchA = true;
state.switchB = true;
ok(isLoopClosed(state), 'circuit with both switches closed is a closed loop');
const driftSpeed = calculateDriftVelocity(state);
ok(driftSpeed > 0, `drift velocity is positive (${driftSpeed}) when loop is closed`);

// Step simulation for 3 seconds (180 frames)
for (let i = 0; i < 180; i++) {
  state = stepSimulation(state, 1 / 60);
}

ok(state.meter1Rate === state.meter2Rate, `Meter 1 rate (${state.meter1Rate}) equals Meter 2 rate (${state.meter2Rate})`);
ok(state.meter1Rate > 0, 'charges pass through meters in closed circuit');
ok(state.charges.length === CHARGE_COUNT, 'charge count is strictly conserved');

// Critical misconception test: open Switch B after bulb
state.switchB = false;
ok(!isLoopClosed(state), 'opening Switch B immediately breaks loop');
ok(calculateDriftVelocity(state) === 0, 'opening Switch B halts drift immediately');

state = stepSimulation(state, 1 / 60);
ok(state.meter1Rate === 0, 'Meter 1 flow rate drops to 0 when Switch B opens');
ok(state.meter2Rate === 0, 'Meter 2 flow rate drops to 0 when Switch B opens');

// Trial recording
state = recordTrial(state);
ok(state.trialHistory.length === 1, 'records trial in history');
ok(state.trialHistory[0].switchB === 'Open', 'logged Switch B as Open');
ok(state.trialHistory[0].loopStatus === 'Broken Loop', 'logged status as Broken Loop');

console.log('\n=== [2/5] Checking Copy Discipline & Middle School Constraints ===');
for (const [stageIdStr, stage] of Object.entries(STAGES_CONTENT)) {
  const stageNum = Number(stageIdStr);

  ok(!!stage.prompt, `stage ${stageNum} has prompt`);
  ok(!stage.prompt.includes('!'), `stage ${stageNum} prompt has no exclamation marks`);
  const promptWords = stage.prompt.trim().split(/\s+/).length;
  ok(promptWords <= 18, `stage ${stageNum} prompt is <= 18 words (${promptWords} words)`);

  if (stage.operatingText) {
    ok(!stage.operatingText.includes('!'), `stage ${stageNum} operating text has no exclamation marks`);
    const opWords = stage.operatingText.trim().split(/\s+/).length;
    ok(opWords <= 18, `stage ${stageNum} operating text is <= 18 words (${opWords} words)`);
  }

  ok(stage.hints.length === 3, `stage ${stageNum} has exactly 3 hint rungs`);
  stage.hints.forEach((hint, idx) => {
    ok(!hint.includes('!'), `stage ${stageNum} hint ${idx + 1} has no exclamation marks`);
    const hintWords = hint.trim().split(/\s+/).length;
    ok(hintWords <= 18, `stage ${stageNum} hint ${idx + 1} is <= 18 words (${hintWords} words)`);
  });

  if (stage.options) {
    stage.options.forEach((opt) => {
      ok(!opt.text.includes('!'), `stage ${stageNum} option text has no exclamation marks`);
      ok(!opt.feedback.includes('!'), `stage ${stageNum} option feedback has no exclamation marks`);
      ok(!opt.feedback.toLowerCase().includes('incorrect'), `stage ${stageNum} feedback avoids "Incorrect"`);
    });
  }
}

console.log('\n=== [3/5] Checking Vocabulary Scheduling Integrity ===');
for (const [stageIdStr, stage] of Object.entries(STAGES_CONTENT)) {
  const stageNum = Number(stageIdStr);

  let preSolveText = `${stage.prompt} ${stage.operatingText || ''}`;
  stage.hints.forEach((h) => (preSolveText += ` ${h}`));
  if (stage.options) {
    stage.options.forEach((o) => (preSolveText += ` ${o.text}`));
  }
  const normalized = preSolveText.toLowerCase();

  for (const [term, earliestStage] of Object.entries(VOCABULARY_SCHEDULE)) {
    if (stageNum < earliestStage) {
      const termRegex = new RegExp(`\\b${term}\\b`, 'i');
      ok(!termRegex.test(normalized), `term "${term}" does not appear before Stage ${earliestStage}`);
    }
  }
}

console.log('\n=== [4/5] Checking Hint & Solution Separation ===');
for (const [stageIdStr, stage] of Object.entries(STAGES_CONTENT)) {
  const stageNum = Number(stageIdStr);
  if (stage.options) {
    const correctOption = stage.options.find((o) => o.isCorrect);
    if (correctOption) {
      stage.hints.forEach((hint, idx) => {
        ok(
          hint.toLowerCase() !== correctOption.text.toLowerCase(),
          `stage ${stageNum} hint ${idx + 1} does not copy solution text directly`
        );
      });
    }
  }
}

console.log('\n=== [5/5] Checking Full Walkthrough Progression ===');
let game = createCircuitState();
ok(game.stage === 1, 'starts on stage 1');
game.stagePredictions.stage1 = 'prefilled';
game.stage = 2;

// Stage 2: misconception prediction first, then correct resolution
game.stagePredictions.stage2 = 'stay_lit';
game.switchA = true;
game.switchB = true;
ok(isLoopClosed(game), 'stage 2 closed initially');
game.switchB = false;
ok(!isLoopClosed(game), 'stage 2 open when Switch B opens');
game.stagePredictions.stage2 = 'turns_off';
game.stage = 3;

// Stage 3: equal flow rate observation
game.switchA = true;
game.switchB = true;
for (let i = 0; i < 60; i++) {
  game = stepSimulation(game, 1 / 60);
}
ok(game.meter1Rate === game.meter2Rate, 'stage 3 entrance rate equals exit rate');
game.stagePredictions.stage3 = 'equal_exit';
game.stage = 4;

// Stage 4: Jumper completes series circuit
game.hasBulb2 = true;
game.jumperConnected = false;
ok(!isLoopClosed(game), 'stage 4 open without jumper');
game.jumperConnected = true;
ok(isLoopClosed(game), 'stage 4 closed with jumper');
ok(calculateDriftVelocity(game) > 0, 'stage 4 powers both bulbs');

console.log('\n==========================================');
if (failed > 0) {
  console.error(`FAILED: ${failed} check(s) did not pass.`);
  process.exit(1);
} else {
  console.log('ALL CIRCUIT INTERACTIVE CHECKS PASSED!');
  process.exit(0);
}
