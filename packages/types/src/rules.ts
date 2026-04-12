import type { ChangeType, DriftSignal } from "./drift-signal.js";
import type { LayerKind, LayerState } from "./layer-state.js";

export interface DriftRule {
  id: string;
  name: string;
  description: string;
  sourceLayers: LayerKind[];
  targetLayers: LayerKind[];
  changeType: ChangeType;
  detect(source: LayerState, target: LayerState): DriftSignal[];
}
