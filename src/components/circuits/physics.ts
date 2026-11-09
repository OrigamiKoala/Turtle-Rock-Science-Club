/**
 * physics.ts - Pure physical simulation engine for Electric Circuit Loop.
 * Decoupled from React and DOM rendering.
 */

export const WIRE_LENGTH = 1000; // Normalized loop perimeter units
export const CHARGE_COUNT = 80;  // Total mobile charges distributed along wire

export interface ChargeParticle {
  basePos: number;
  pos: number;
  jitter: number;
  phase: number;
}

export interface TrialLogEntry {
  id: number;
  time: number;
  stage: number;
  switchA: string;
  switchB: string;
  jumper: string;
  loopStatus: string;
  meter1Rate: number;
  meter2Rate: number;
  bulbGlow: string;
}

export interface CircuitState {
  stage: number;
  switchA: boolean;
  switchB: boolean;
  jumperConnected: boolean;
  batteryVoltage: number;
  bulb1Resistance: number;
  bulb2Resistance: number;
  hasBulb2: boolean;

  meter1Count: number;
  meter2Count: number;
  meter1Rate: number;
  meter2Rate: number;

  simTime: number;
  trialHistory: TrialLogEntry[];

  stagePredictions: {
    stage1: string | null;
    stage2: string | null;
    stage3: string | null;
    stage4: string | null;
  };

  magnifierActive: boolean;
  charges: ChargeParticle[];
}

export function createCircuitState(): CircuitState {
  const charges: ChargeParticle[] = [];
  const spacing = WIRE_LENGTH / CHARGE_COUNT;
  for (let i = 0; i < CHARGE_COUNT; i++) {
    charges.push({
      basePos: i * spacing,
      pos: i * spacing,
      jitter: 0,
      phase: (i * 17) % (2 * Math.PI),
    });
  }

  return {
    stage: 1,
    switchA: false,
    switchB: true,
    jumperConnected: false,
    batteryVoltage: 9.0,
    bulb1Resistance: 4.5,
    bulb2Resistance: 4.5,
    hasBulb2: false,

    meter1Count: 0,
    meter2Count: 0,
    meter1Rate: 0,
    meter2Rate: 0,

    simTime: 0,
    trialHistory: [],

    stagePredictions: {
      stage1: null,
      stage2: null,
      stage3: null,
      stage4: null,
    },

    magnifierActive: true,
    charges,
  };
}

export function isLoopClosed(state: CircuitState): boolean {
  if (state.stage === 4) {
    return state.switchA && state.switchB && state.jumperConnected;
  }
  return state.switchA && state.switchB;
}

export function getCircuitResistance(state: CircuitState): number {
  if (!isLoopClosed(state)) return Infinity;
  let r = state.bulb1Resistance;
  if (state.hasBulb2) {
    r += state.bulb2Resistance;
  }
  return r;
}

export function calculateDriftVelocity(state: CircuitState): number {
  if (!isLoopClosed(state)) return 0;
  const resistance = getCircuitResistance(state);
  if (!isFinite(resistance) || resistance <= 0) return 0;
  const current = state.batteryVoltage / resistance;
  return current * 40;
}

export function getBulbBrightness(state: CircuitState, _bulbId: number = 1): number {
  if (!isLoopClosed(state)) return 0;
  const vDrift = calculateDriftVelocity(state);
  if (vDrift <= 0) return 0;
  const normalizedCurrent = vDrift / 80;
  return Math.min(1.0, Math.max(0, normalizedCurrent));
}

export function stepSimulation(state: CircuitState, dt: number = 1 / 60): CircuitState {
  const vDrift = calculateDriftVelocity(state);
  const closed = isLoopClosed(state);
  const nextTime = state.simTime + dt;

  const meter1Pos = 300;
  const meter2Pos = 700;

  let crossedMeter1 = 0;
  let crossedMeter2 = 0;

  const nextCharges = state.charges.map((charge) => {
    let newBasePos = charge.basePos;

    if (closed && vDrift > 0) {
      const oldPos = charge.basePos;
      newBasePos = (oldPos + vDrift * dt) % WIRE_LENGTH;

      if (oldPos < meter1Pos && newBasePos >= meter1Pos) {
        crossedMeter1++;
      } else if (oldPos > newBasePos && (oldPos < meter1Pos || newBasePos >= meter1Pos)) {
        crossedMeter1++;
      }

      if (oldPos < meter2Pos && newBasePos >= meter2Pos) {
        crossedMeter2++;
      } else if (oldPos > newBasePos && (oldPos < meter2Pos || newBasePos >= meter2Pos)) {
        crossedMeter2++;
      }
    }

    const jitterMagnitude = closed ? 1.0 : 2.5;
    const jitter = Math.sin(nextTime * 12 + charge.phase) * jitterMagnitude;

    return {
      ...charge,
      basePos: newBasePos,
      pos: (newBasePos + jitter + WIRE_LENGTH) % WIRE_LENGTH,
      jitter,
    };
  });

  const expectedRate = closed ? Math.round((CHARGE_COUNT / WIRE_LENGTH) * vDrift) : 0;

  return {
    ...state,
    simTime: nextTime,
    charges: nextCharges,
    meter1Count: state.meter1Count + crossedMeter1,
    meter2Count: state.meter2Count + crossedMeter2,
    meter1Rate: expectedRate,
    meter2Rate: expectedRate,
  };
}

export function recordTrial(state: CircuitState): CircuitState {
  const closed = isLoopClosed(state);
  const entry: TrialLogEntry = {
    id: state.trialHistory.length + 1,
    time: Math.round(state.simTime * 10) / 10,
    stage: state.stage,
    switchA: state.switchA ? "Closed" : "Open",
    switchB: state.switchB ? "Closed" : "Open",
    jumper: state.stage === 4 ? (state.jumperConnected ? "Connected" : "Gap Open") : "N/A",
    loopStatus: closed ? "Continuous Loop" : "Broken Loop",
    meter1Rate: state.meter1Rate,
    meter2Rate: state.meter2Rate,
    bulbGlow: closed ? (state.hasBulb2 ? "Medium" : "Bright") : "Dark",
  };

  return {
    ...state,
    trialHistory: [...state.trialHistory, entry],
  };
}
