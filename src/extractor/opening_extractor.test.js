/**
 * Tests for opening_extractor with a hand-built, format-accurate Colonist event stream.
 * Run: node src/extractor/opening_extractor.test.js
 *
 * The board geometry is exercised by constructing the exact set of hex faces that share a
 * chosen settlement corner (computed from the same hex math), so a correct extractor must
 * return precisely those faces' (resource, number) — not just the owning face.
 */
const assert = require('assert')
const { extractOpenings, _internal } = require('./opening_extractor')

const RES_TO_TILE = { desert: 0, wood: 1, brick: 2, sheep: 3, wheat: 4, ore: 5 }
const wrap = (type, payload) => ({ data: { type, payload } })

// Find every face in a neighborhood that shares the given corner pixel (uses the module's
// own geometry — this verifies the extractor finds ALL sharers, the wiring, and the enums).
function facesSharingCorner(cornerPixel) {
  const faces = []
  for (let x = -3; x <= 3; x++) {
    for (let y = -3; y <= 3; y++) {
      const c = _internal.faceToPixel({ x, y })
      for (let i = 0; i < 6; i++) {
        const p = _internal.cornerOfFace(c, i)
        if (Math.abs(p.x - cornerPixel.x) < 0.5 && Math.abs(p.y - cornerPixel.y) < 0.5) {
          faces.push({ x, y })
          break
        }
      }
    }
  }
  return faces
}

function run() {
  const settleCorner = { x: 0, y: 0, z: 0 }
  const cornerPixel = _internal.cornerToPixel(settleCorner)
  const sharers = facesSharingCorner(cornerPixel)
  assert.strictEqual(sharers.length, 3, `a standard interior corner touches 3 faces (got ${sharers.length})`)

  // Give the three sharing faces distinct, known (resource, number).
  const plan = [
    { face: sharers[0], resource: 'ore', number: 8 },
    { face: sharers[1], resource: 'wheat', number: 5 },
    { face: sharers[2], resource: 'wood', number: 11 },
  ]
  const tiles = plan.map((p) => ({ hexFace: p.face, tileType: RES_TO_TILE[p.resource], _diceNumber: p.number }))
  // A desert somewhere far away (must be ignored as a producing hex).
  tiles.push({ hexFace: { x: 3, y: 3 }, tileType: 0, _diceNumber: null })

  // A 2:1 ore port on an edge incident to our settlement corner.
  const portEdges = []
  for (let z = 0; z <= 2; z++) {
    for (const f of [{ x: 0, y: 0 }, sharers[1], sharers[2]]) {
      const { p1, p2 } = _internal.edgeToPixels({ x: f.x, y: f.y, z })
      const onCorner =
        (Math.abs(p1.x - cornerPixel.x) < 0.5 && Math.abs(p1.y - cornerPixel.y) < 0.5) ||
        (Math.abs(p2.x - cornerPixel.x) < 0.5 && Math.abs(p2.y - cornerPixel.y) < 0.5)
      if (onCorner) { portEdges.push({ hexEdge: { x: f.x, y: f.y, z }, portType: 6 /* ore */ }); break }
    }
    if (portEdges.length) break
  }
  assert.ok(portEdges.length === 1, 'test should place exactly one incident port')

  // Player 1 (color 1) opens on our corner; player 2 (color 2) opens elsewhere.
  const otherCorner = { x: 2, y: 0, z: 1 }
  const events = [
    wrap(8, { myColor: 1 }),
    wrap(14, { tileState: { tiles }, portState: { portEdges } }),
    // setup: snake order 1,2 then 2,1 (settlements interleaved with roads we omit)
    wrap(16, [{ hexCorner: settleCorner, owner: 1, buildingType: 1 }]),
    wrap(16, [{ hexCorner: otherCorner, owner: 2, buildingType: 1 }]),
    wrap(16, [{ hexCorner: { x: -2, y: 0, z: 0 }, owner: 2, buildingType: 1 }]),
    wrap(16, [{ hexCorner: { x: 1, y: 1, z: 0 }, owner: 1, buildingType: 1 }]),
    // later in the game: a 3rd settlement and a city — must NOT count as openings
    wrap(16, [{ hexCorner: { x: -1, y: -1, z: 0 }, owner: 1, buildingType: 1 }]),
    wrap(16, [{ hexCorner: settleCorner, owner: 1, buildingType: 2 }]),
    // outcomes
    wrap(12, [
      { color: 1, username: 'me', victoryPointState: { _totalPublicVictoryPoints: 10 } },
      { color: 2, username: 'opp', victoryPointState: { _totalPublicVictoryPoints: 7 } },
    ]),
  ]

  const out = extractOpenings(events)
  assert.ok(out, 'returns a summary')
  assert.strictEqual(out.players.length, 2, 'two players')

  const me = out.players.find((p) => p.color === 1)
  assert.strictEqual(me.settlements.length, 2, 'exactly two opening settlements (3rd + city ignored)')
  assert.strictEqual(me.finalPoints, 10)
  assert.strictEqual(me.isWinner, true)
  assert.strictEqual(me.seat, 0)

  // The first opening settlement recovers exactly the three sharing faces' resources/numbers.
  const got = me.settlements[0].hexes
    .map((h) => `${h.resource} ${h.number}`)
    .sort()
  const want = plan.map((p) => `${p.resource} ${p.number}`).sort()
  assert.deepStrictEqual(got, want, `opening hexes mismatch: ${JSON.stringify(got)}`)

  // The incident 2:1 ore port is detected on that settlement.
  assert.deepStrictEqual(me.settlements[0].ports, ['2:ore'], `ports: ${JSON.stringify(me.settlements[0].ports)}`)

  const opp = out.players.find((p) => p.color === 2)
  assert.strictEqual(opp.isWinner, false)
  assert.strictEqual(opp.settlements.length, 2)

  // Board export sanity: 4 tiles total (3 producing + the desert), 3 producing, 1 port.
  assert.strictEqual(out.board.tiles.length, 4)
  assert.strictEqual(out.board.tiles.filter((t) => t.resource !== 'desert').length, 3)
  assert.strictEqual(out.board.ports.length, 1)
  assert.strictEqual(out.board.ports[0].type, '2:ore')

  console.log('opening_extractor.test.js: all assertions passed ✓')
}

run()
