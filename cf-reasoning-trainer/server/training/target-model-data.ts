// The committed weights from `npm run target -- fit` (docs/TARGET_MODEL_EVAL.md).
import raw from "./target-model.json";
import { parseTargetModel, type TargetModel } from "./target-model";

let model: TargetModel | null = null;
export function loadTargetModel(): TargetModel { return model ??= parseTargetModel(raw); }
