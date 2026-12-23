import React, { useCallback, useEffect, useState } from 'react';
import { EMPTY_GAME_PROGRESS, GameId, GameProgress } from '../../types';
import OrbitalSlingshot from './OrbitalSlingshot';
import MoleculeBuilder from './MoleculeBuilder';
import RobotProgrammer from './RobotProgrammer';
import ChemTextAdventure from './ChemTextAdventure';
import Lightbender from './Lightbender';
import ShortCircuit from './ShortCircuit';
import Epicenter from './Epicenter';
import CritterRanch from './CritterRanch';
import IslandKeeper from './IslandKeeper';
import StarlightDecoder from './StarlightDecoder';
import ReactorLine from './ReactorLine';
import SFCave from './SFCave';
import SortSquad from './SortSquad';

/** Every minigame and the badge it earns. Shared by the Virtual Lab and the museum. */
export const GAME_VIEWS: Record<GameId, { View: React.ComponentType<{ solvedLevels: number[]; onSolve: (i: number) => void }>; badge: string }> = {
  orbit: { View: OrbitalSlingshot, badge: 'Navigator' },
  molecule: { View: MoleculeBuilder, badge: 'Chemist' },
  robot: { View: RobotProgrammer, badge: 'Engineer' },
  optics: { View: Lightbender, badge: 'Optician' },
  circuit: { View: ShortCircuit, badge: 'Sparky' },
  seismo: { View: Epicenter, badge: 'Seismologist' },
  genetics: { View: CritterRanch, badge: 'Geneticist' },
  ecology: { View: IslandKeeper, badge: 'Ecologist' },
  spectra: { View: StarlightDecoder, badge: 'Astrophysicist' },
  reactor: { View: ReactorLine, badge: 'Chemical Engineer' },
  cave: { View: SFCave, badge: 'Spelunker' },
  sort: { View: SortSquad, badge: 'Algorithmist' },
  adventure: { View: ChemTextAdventure, badge: 'Adventurer' }
};

/** Solved levels, saved in `tr_sc_game_progress`. XP and the badge are given once per level. */
export function useGameProgress(onUpdateXp: (xpToAdd: number, badgeToUnlock?: string) => void) {
  const [gameProgress, setGameProgress] = useState<GameProgress>(() => {
    try {
      const saved = localStorage.getItem('tr_sc_game_progress');
      if (saved) return { ...EMPTY_GAME_PROGRESS, ...JSON.parse(saved) };
    } catch (e) { console.error('Failed reading game progress from storage', e); }
    return EMPTY_GAME_PROGRESS;
  });

  useEffect(() => { localStorage.setItem('tr_sc_game_progress', JSON.stringify(gameProgress)); }, [gameProgress]);

  const solveHandler = useCallback(
    (gameId: GameId) => (levelIndex: number) => {
      // The dedupe check now runs before the side effect, not inside the
      // setGameProgress updater — an updater function must stay pure, and
      // StrictMode's dev-mode double-invocation of updaters was double-firing
      // onUpdateXp (and the level-up/badge effects it triggers) the first
      // time a level was solved.
      if (gameProgress[gameId].includes(levelIndex)) return;
      onUpdateXp(10 + levelIndex * 5, GAME_VIEWS[gameId].badge);
      setGameProgress((prev) => {
        if (prev[gameId].includes(levelIndex)) return prev;
        return { ...prev, [gameId]: [...prev[gameId], levelIndex] };
      });
    },
    [onUpdateXp, gameProgress]
  );

  return { gameProgress, solveHandler };
}
