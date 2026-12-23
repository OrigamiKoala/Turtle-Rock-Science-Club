import { Station, StationHost, StationSpec } from '../engine/Station';
import { CaveCabinet, Rover, SortBench } from './computing';
import { Circuits, Deflector, Lightbender } from './energy';
import { Critters, EpicenterTable, Island } from './life';
import { Ariadne, Crucible, Molecule, Titration } from './matter';
import { Pendulum } from './pendulum';
import { Slingshot, Starlight } from './space';

export const STATION_CLASSES: Record<string, new (h: StationHost, s: StationSpec) => Station> = {
  pendulum: Pendulum,
  slingshot: Slingshot,
  starlight: Starlight,
  molecule: Molecule,
  titration: Titration,
  crucible: Crucible,
  ariadne: Ariadne,
  lightbender: Lightbender,
  circuits: Circuits,
  deflector: Deflector,
  island: Island,
  critters: Critters,
  epicenter: EpicenterTable,
  robot: Rover,
  sort: SortBench,
  cave: CaveCabinet,
};
