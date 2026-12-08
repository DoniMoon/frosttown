// node --import ./tools/bots/apply-set.mjs <script>   with FT_SET='{"RULES.needs.money":6}' applies balance overrides first.
import { applyOverrides } from "../balance.mjs";
if (process.env.FT_SET) await applyOverrides(JSON.parse(process.env.FT_SET));
