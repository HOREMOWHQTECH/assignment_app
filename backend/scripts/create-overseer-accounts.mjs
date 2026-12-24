// create-overseer-accounts.mjs
//
// Provisions overseer accounts from the HOREMOW Overseers' Webmail
// Directory (PDF) or a prepared JSON list of { name, email, scope, country, state }.
//
//   # Extract the directory PDF into scripts/data/overseer-webmails.json
//   node scripts/create-overseer-accounts.mjs --pdf "HOREMOW Overseers' Webmail Directory.pdf" --extract-data scripts/data/overseer-webmails.json
//
//   # Dry run (default — prints the plan, writes nothing)
//   node scripts/create-overseer-accounts.mjs
//   node scripts/create-overseer-accounts.mjs --data scripts/data/overseer-webmails.json
//
//   # Apply (creates/updates accounts)
//   node scripts/create-overseer-accounts.mjs --write
//   node scripts/create-overseer-accounts.mjs --write --country Nigeria
//
// Behaviour:
// - Existing user  -> role becomes 'overseer' (admins are skipped);
//   missing name/country/state/zone are filled from the directory entry.
// - New user       -> created with role 'overseer', a random unusable
//   password (passwordSet=false, like Google-created accounts). The
//   overseer sets their own password via Forgot Password on first login,
//   then completes their profile (chapter/zone/gender) as prompted.
// - Safe to re-run: already-overseer accounts are reported as unchanged.

import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const valueOf = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : null
}

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const DEFAULT_DATA = join(SCRIPT_DIR, 'data', 'overseer-webmails.json')
const DEFAULT_COUNTRY = valueOf('--country') || 'Nigeria'

// ---------------------------------------------------------------------------
// PDF directory parsing
// ---------------------------------------------------------------------------

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const SCOPE_KEYWORD_RE = /(State|Zone|Country|HQTRS|North America|Acting|Camp|Project|Youth|Children|Overseer\s*\(|Uganda|Malawi|Zimbabwe|Benin|Namibia|South Sudan|Rwanda|Ghana|Kenya|Cameroon|Togo|Liberia|Sierra Leone|Canada|Caribbean|Austria|Belgium|Holland|Germany|Italy|France|Ireland|Israel|Egypt|Kuwait|Philippines|India|Spain|Scandinavia|Saudi Arabia|UAE|Oman|Congo|Chad|United Kingdom)/i

// PDF text extraction breaks addresses across lines ("horemow.co\nm",
// "horemow.\ncom"). Rejoin a line ending that is inside an email token.
export function rejoinBrokenEmails(text) {
  let out = String(text || '')
  for (let i = 0; i < 3; i += 1) {
    const next = out.replace(
      /([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]*)\s*\n\s*((?:[A-Za-z][A-Za-z0-9.-]*)|(?:\.[A-Za-z]+))/g,
      (whole, frag, rest) => (/\.com$/i.test(frag) ? whole : frag + rest),
    )
    if (next === out) break
    out = next
  }
  return out
}

function cleanSegmentLines(segment) {
  return segment
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .filter((l) => !/HOREMOW\s*•?\s*OVERSEERS ONLY/i.test(l))
    .filter((l) => !/Overseers’ Webmail Directory/.test(l))
    .filter((l) => !/#\s*Name\s+State/.test(l))
    .filter((l) => !/Page \d+ of \d+/.test(l))
    .filter((l) => !/unique overseers/i.test(l))
    .filter((l) => !/^Format:/i.test(l))
}

export function parseOverseerDirectoryText(rawText) {
  const text = rejoinBrokenEmails(rawText)
  const entries = []
  const seen = new Set()
  let lastEnd = 0

  for (const match of text.matchAll(EMAIL_RE)) {
    const email = match[0].toLowerCase()
    const segment = text.slice(lastEnd, match.index)
    lastEnd = match.index + match[0].length
    if (email === 'firstname.lastname@horemow.com') continue
    if (!/@horemow\.com$/.test(email)) continue
    const localPart = email.split('@')[0]
    if (localPart.startsWith('.') || localPart.includes('..') || localPart.includes('[') || localPart.includes(']')) continue
    if (seen.has(email)) continue
    seen.add(email)

    // Drop PENDING placeholder rows (no real email yet) from the segment.
    let cleanedSegment = segment.replace(/PENDING:[\s\S]*?(?=\d{1,3}\s+(?:Pastor|Pst\.?|Bro\.?|Brother|Sis\.?|Sister|Dr\.?|Bishop)\b)/i, '')
    // If a PENDING row (or page header) merged into this segment, keep
    // only from the LAST numbered entry start.
    const entryStarts = [...cleanedSegment.matchAll(/(?:^|\n)\s*\d{1,3}\s+(?=(?:Pastor|Pst\.?|Bro\.?|Brother|Sis\.?|Sister|Dr\.?|Bishop)\b)/gi)]
    if (entryStarts.length > 1) {
      cleanedSegment = cleanedSegment.slice(entryStarts[entryStarts.length - 1].index)
    }
    const lines = cleanSegmentLines(cleanedSegment)
    // The segment for entry N starts right after entry N-1's email; its
    // first line carries the entry number, e.g. "12 Pastor Yilkes Zumunci".
    let nameLines = []
    let scopeLines = []
    let startedScope = false
    for (const rawLine of lines) {
      const line = rawLine.replace(/^\d{1,3}\s+/, '')
      if (!line) continue
      if (!startedScope && nameLines.length && SCOPE_KEYWORD_RE.test(line)) startedScope = true
      if (startedScope) scopeLines.push(line)
      else nameLines.push(line)
    }
    // Single-line entries pack name + scope on one line
    // ("Pastor Ezekiel Yerima Kaduna State"). Split using the email
    // local-part: the name ends at the token matching its last part.
    if (nameLines.length === 1) {
      const localParts = email.split('@')[0].split('.').filter(Boolean)
      const lastPart = localParts[localParts.length - 1]
      const tokens = nameLines[0].split(/\s+/)
      const lastIdx = tokens.findIndex(
        (t, i) => i > 0 && t.toLowerCase().replace(/[^a-z]/g, '') === lastPart,
      )
      if (lastIdx > 0 && lastIdx < tokens.length - 1) {
        const tail = tokens.slice(lastIdx + 1).join(' ').trim()
        scopeLines = [tail, ...scopeLines].filter(Boolean)
        nameLines = [tokens.slice(0, lastIdx + 1).join(' ').trim()]
      }
    }
    // A merged PENDING row can leave "…48 Pastor <Real Name>" in the name.
    {
      let joined = nameLines.join(' ')
      const hits = [...joined.matchAll(/\s\d{1,3}\s+(?=(?:Pastor|Pst\.?|Bro\.?|Brother|Sis\.?|Sister|Dr\.?|Bishop)\b)/gi)]
      if (hits.length) {
        joined = joined.slice(hits[hits.length - 1].index + 1).replace(/^\d{1,3}\s+/, '')
        nameLines = [joined]
      }
    }
    // Header/intro lines before entry 1 can pose as a name — keep only
    // lines from the first title-ish line onwards.
    const titleStart = nameLines.findIndex((l) => /^(Pastor|Pst\.?|Dr\.?|Bishop|Rev\.?)\b/i.test(l))
    if (titleStart > 0) nameLines = nameLines.slice(titleStart)

    entries.push({
      name: nameLines.join(' ').replace(/\s+/g, ' ').trim(),
      email,
      scope: scopeLines.join(' ').replace(/\s+/g, ' ').trim(),
    })
  }
  return entries
}

export async function extractDirectoryFromPdf(pdfPath) {
  const { extractText, getDocumentProxy } = await import('unpdf')
  const buffer = readFileSync(pdfPath)
  const pdf = await getDocumentProxy(new Uint8Array(buffer))
  try {
    const { text } = await extractText(pdf, { mergePages: false })
    return parseOverseerDirectoryText(Array.isArray(text) ? text.join('\n') : String(text || ''))
  } finally {
    await pdf.destroy?.().catch?.(() => {})
  }
}

// ---------------------------------------------------------------------------
// Scope derivation
// ---------------------------------------------------------------------------

const STATE_NAME_FIXES = {
  'cross rivers': 'Cross River',
}

const COUNTRY_KEYWORDS = [
  ['united kingdom', 'United Kingdom'], ['england', 'United Kingdom'], ['spain', 'Spain'],
  ['canada', 'Canada'], ['germany', 'Germany'], ['italy', 'Italy'], ['france', 'France'],
  ['ireland', 'Ireland'], ['austria', 'Austria'], ['belgium', 'Belgium'], ['holland', 'Netherlands'],
  ['netherlands', 'Netherlands'], ['scandinavia', 'Scandinavia'], ['saudi arabia', 'Saudi Arabia'],
  ['israel', 'Israel'], ['india', 'India'], ['philippines', 'Philippines'], ['egypt', 'Egypt'],
  ['kuwait', 'Kuwait'], ['togo', 'Togo'], ['liberia', 'Liberia'], ['sierra leone', 'Sierra Leone'],
  ['namibia', 'Namibia'], ['cameroon', 'Cameroon'], ['kenya', 'Kenya'], ['benin', 'Benin'],
  ['ghana', 'Ghana'], ['rwanda', 'Rwanda'], ['south sudan', 'South Sudan'],
  ['south africa', 'South Africa'], ['caribbean', 'Caribbean'], ['uae', 'United Arab Emirates'],
  ['oman', 'Oman'], ['congo', 'Congo'], ['chad', 'Chad'], ['uganda', 'Uganda'],
  ['malawi', 'Malawi'], ['zimbabwe', 'Zimbabwe'], ['cote', 'Côte d’Ivoire'],
]

function deriveScope(entry, defaultCountry) {
  const scope = String(entry.scope || '')
  const combined = `${entry.name || ''} ${scope}`
  let country = entry.country || ''
  let state = entry.state || ''
  let zone = entry.zone || ''

  if (!country) {
    const hit = COUNTRY_KEYWORDS.find(([kw]) => combined.toLowerCase().includes(kw))
    if (hit) country = hit[1]
  }

  if (/usa|north america/i.test(scope)) {
    country = country || 'United States'
    if (!state) {
      const zoneMatch = scope.match(/Zone\s*\d+/i)
      state = zoneMatch ? scope.replace(/\s*\(Acting\)\s*/gi, '').trim() : 'North America'
    }
  }
  if (!country) country = defaultCountry

  if (!state) {
    const multi = scope.match(/([A-Za-z][A-Za-z ]*?)\s*(?:\/[^/]+)*\s+States?\b/)
    if (multi) {
      state = multi[1].split('/')[0].replace(/\s+States?$/, '').trim()
    } else {
      const paren = scope.match(/\(([A-Za-z][A-Za-z ]*?)\)/)
      if (paren && /zone/i.test(scope)) state = paren[1].replace(/\s*Acting\s*/i, '').trim()
    }
  }
  if (STATE_NAME_FIXES[state.toLowerCase()]) state = STATE_NAME_FIXES[state.toLowerCase()]

  if (!zone) {
    const zoneMatch = scope.match(/([A-Za-z ]*Zone[^\n,;()]*)/i)
    if (zoneMatch) zone = zoneMatch[1].replace(/\s*\(Acting\)\s*/gi, '').trim()
  }
  return { country, state, zone }
}

function nameFromEmail(email) {
  const local = email.split('@')[0].replace(/[._-]+/g, ' ').trim()
  return local
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ')
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const pdfPath = valueOf('--pdf')
const extractDataPath = valueOf('--extract-data')
const dataPath = valueOf('--data') || DEFAULT_DATA
const write = flag('--write')

let entries
if (flag('--pdf')) {
  // --pdf with no usable path falls back to finding the directory PDF in
  // Downloads (avoids shell quoting issues with apostrophes in the name).
  let resolvedPdf = pdfPath && existsSync(pdfPath) ? resolve(pdfPath) : null
  if (!resolvedPdf) {
    const downloadsDir = join(process.env.USERPROFILE || '', 'Downloads')
    const found = readdirSync(downloadsDir).find((n) => /overseers/i.test(n) && /\.pdf$/i.test(n))
    if (found) resolvedPdf = join(downloadsDir, found)
  }
  if (!resolvedPdf) {
    console.error('Could not find the overseers PDF. Pass --pdf <path-to-pdf>.')
    process.exit(2)
  }
  entries = await extractDirectoryFromPdf(resolvedPdf)
  console.log(`Parsed ${entries.length} unique overseer emails from ${resolvedPdf}`)
} else if (existsSync(dataPath)) {
  const parsed = JSON.parse(readFileSync(dataPath, 'utf8'))
  entries = Array.isArray(parsed) ? parsed : parsed.entries
} else {
  console.error(`No overseer data found. Pass --pdf <directory.pdf> or create ${dataPath}`)
  process.exit(2)
}

if (extractDataPath) {
  const enriched = entries.map((e) => ({ ...e, ...deriveScope(e, DEFAULT_COUNTRY) }))
  writeFileSync(extractDataPath, JSON.stringify({ generatedFrom: pdfPath || dataPath, entries: enriched }, null, 2))
  console.log(`Wrote ${enriched.length} entries to ${extractDataPath}`)
  if (!write) process.exit(0)
}

const { connectDB, disconnectDB } = await import('../lib/db.js')
const { User } = await import('../schema/User.js')

let failed = false
const report = { created: [], updated: [], unchanged: [], skipped: [], warnings: [] }

try {
  await connectDB()
  for (const entry of entries) {
    const email = String(entry.email || '').trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      report.skipped.push({ email: entry.email, reason: 'invalid email' })
      continue
    }
    const scope = deriveScope(entry, DEFAULT_COUNTRY)
    const existing = await User.findOne({ email })

    if (existing && existing.role === 'admin') {
      report.skipped.push({ email, reason: 'existing admin account — left unchanged' })
      continue
    }

    if (!existing) {
      const name = entry.name?.trim() || nameFromEmail(email)
      if (!entry.name?.trim()) report.warnings.push(`${email}: no full name in directory — using "${name}" from email`)
      if (!scope.state) report.warnings.push(`${email}: no state parsed from scope "${entry.scope || ''}"`)
      report.created.push({ email, name, ...scope })
      if (write) {
        await User.create({
          name,
          email,
          passwordHash: await bcrypt.hash(randomBytes(32).toString('hex'), 10),
          passwordSet: false,
          role: 'overseer',
          overseerRequested: false,
          gender: '',
          country: scope.country,
          state: scope.state,
          chapter: '',
          zone: scope.zone,
        })
      }
      continue
    }

    const changes = {}
    if (existing.role !== 'overseer') changes.role = 'overseer'
    if (existing.overseerRequested) changes.overseerRequested = false
    if (scope.country && !existing.country) changes.country = scope.country
    if (scope.state && !existing.state) changes.state = scope.state
    if (scope.zone && !existing.zone) changes.zone = scope.zone
    if (!existing.name && entry.name) changes.name = entry.name

    if (Object.keys(changes).length === 0) {
      report.unchanged.push({ email, role: existing.role })
    } else {
      report.updated.push({ email, from: existing.role, changes })
      if (write) await User.findByIdAndUpdate(existing._id, { $set: changes })
    }
  }
} catch (error) {
  failed = true
  console.error('create-overseer-accounts failed:', error.message)
} finally {
  await disconnectDB()
}

console.log(`\nMode: ${write ? 'WRITE (applied)' : 'DRY RUN (nothing changed — add --write to apply)'}`)
console.log(`created: ${report.created.length}`)
for (const c of report.created) console.log(`  + ${c.email} — ${c.name} [${c.country} / ${c.state || '?'}]`)
console.log(`updated to overseer: ${report.updated.length}`)
for (const u of report.updated) console.log(`  ~ ${u.email} (${u.from} -> overseer)`)
console.log(`already overseer/unchanged: ${report.unchanged.length}`)
console.log(`skipped: ${report.skipped.length}`)
for (const s of report.skipped) console.log(`  ! ${s.email} — ${s.reason}`)
if (report.warnings.length) {
  console.log(`warnings: ${report.warnings.length}`)
  for (const w of report.warnings.slice(0, 20)) console.log(`  ? ${w}`)
  if (report.warnings.length > 20) console.log(`  ? …and ${report.warnings.length - 20} more`)
}
if (failed) process.exitCode = 1
