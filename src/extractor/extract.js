#!/usr/bin/env node
/**
 * extract.js — CLI to turn one or more `historian-<id>.json` replays into compact
 * opening + outcome summaries (see opening_extractor.js).
 *
 *   node src/extractor/extract.js historian-123.json            # prints one summary
 *   node src/extractor/extract.js games/*.json > openings.jsonl # one summary per line
 *
 * The JSONL output is what `ingest_colonist.py` (in the catan-helper repo) loads into the
 * `catan` database, so your own Colonist games become training data for the analyzer.
 */
const fs = require('fs')
const path = require('path')
const { extractOpenings } = require('./opening_extractor')

const files = process.argv.slice(2)
if (files.length === 0) {
  console.error('usage: node extract.js <historian-*.json> [more.json ...]')
  process.exit(1)
}

let ok = 0
for (const file of files) {
  try {
    const events = JSON.parse(fs.readFileSync(file, 'utf8'))
    const summary = extractOpenings(events)
    if (!summary) {
      console.error(`skip ${file}: no board description found`)
      continue
    }
    summary.gameId = path.basename(file).replace(/^historian-/, '').replace(/\.json$/, '')
    process.stdout.write(JSON.stringify(summary) + '\n')
    ok++
  } catch (err) {
    console.error(`error ${file}: ${err.message}`)
  }
}
console.error(`extracted ${ok}/${files.length} game(s)`)
