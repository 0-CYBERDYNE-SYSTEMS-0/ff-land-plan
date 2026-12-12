/** Build-time gates from SPEC-CORE-LOOP §0. Enabled by default unless explicitly set to 'false'. */
export const ENV_RECORDS_ENABLED = import.meta.env.VITE_FF_ENV_RECORDS !== 'false';
export const ENV_CLIMATE_ENABLED = import.meta.env.VITE_FF_ENV_CLIMATE !== 'false';
export const ASSET_PHYSICS_ENABLED = import.meta.env.VITE_FF_ASSET_PHYSICS !== 'false';
export const TIMELINE_ENABLED = import.meta.env.VITE_FF_TIMELINE !== 'false';
export const CAMPAIGN_ENABLED = import.meta.env.VITE_FF_CAMPAIGN !== 'false';
export const TWIN_ENABLED = import.meta.env.VITE_FF_TWIN !== 'false';
