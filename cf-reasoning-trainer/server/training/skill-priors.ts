// The committed priors from `npm run skill -- fit` (docs/SKILL_MODEL_EVAL.md). Read only when a
// skill recommender is configured; a corrupt file stops startup instead of planning silently.
import raw from "./skill-priors.json";
import { parsePriors, type Priors } from "./skill-model";

export function loadSkillPriors(): Priors { return parsePriors(raw); }
