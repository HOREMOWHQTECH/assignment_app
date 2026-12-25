import { Setting } from '../schema/Setting.js'
import { CONFIG_DEFAULTS } from '../constants/defaults.js'
import { mergeConfig } from './guards.js'
import { SETTING_KEY_ALIASES, normalizeLegacyConfig } from './kpi.js'

// Admin-set config, legacy-normalized (ministers->ministries, woman->women,
// numeric strings, event entry shapes — see lib/kpi.js). When the exact
// Setting key has no record, older alias keys are checked in order, so
// targets saved under a legacy key still reach the dashboard. Defaults
// only fill what the Admin never set; no target is invented.
export async function getConfig(key) {
  const fallback = CONFIG_DEFAULTS[key]
  if (!fallback) return null
  let record = await Setting.findOne({ key }).lean()
  if (!record) {
    const aliases = SETTING_KEY_ALIASES[key] || []
    if (aliases.length) {
      const aliasRecords = await Setting.find({ key: { $in: aliases } }).lean()
      record = aliases
        .map((alias) => aliasRecords.find((entry) => entry.key === alias))
        .find(Boolean)
    }
  }
  return record
    ? mergeConfig(fallback, normalizeLegacyConfig(key, record.value))
    : structuredClone(fallback)
}

export async function setConfig(key, value) {
  const fallback = CONFIG_DEFAULTS[key]
  if (!fallback) return null
  const record = await Setting.findOneAndUpdate(
    { key },
    { $set: { value: mergeConfig(fallback, normalizeLegacyConfig(key, value)) } },
    { new: true, upsert: true },
  ).lean()
  return record.value
}
