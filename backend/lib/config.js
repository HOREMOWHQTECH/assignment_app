import { Setting } from '../schema/Setting.js'
import { CONFIG_DEFAULTS } from '../constants/defaults.js'
import { mergeConfig } from './guards.js'

export async function getConfig(key) {
  const fallback = CONFIG_DEFAULTS[key]
  if (!fallback) return null
  const record = await Setting.findOne({ key }).lean()
  return record ? mergeConfig(fallback, record.value) : structuredClone(fallback)
}

export async function setConfig(key, value) {
  const fallback = CONFIG_DEFAULTS[key]
  if (!fallback) return null
  const record = await Setting.findOneAndUpdate(
    { key },
    { $set: { value: mergeConfig(fallback, value) } },
    { new: true, upsert: true },
  ).lean()
  return record.value
}
