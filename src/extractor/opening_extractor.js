/**
 * opening_extractor.js — turn a recorded Colonist.io game (the raw array Historian saves
 * as `historian-<id>.json`) into a compact, analysis-ready summary of the OPENING draft
 * and final outcomes. This is the piece that lets you build a dataset of your own games.
 *
 * Output shape:
 * {
 *   players: [{
 *     color, username, finalPoints, isWinner, seat,           // seat = setup placement order (0-based)
 *     settlements: [{ slot, hexes: [{resource, number}], ports: ["3:1"|"2:wood"...] }]
 *   }],
 *   board: { tiles: [{resource, number, face}], ports: [{type, edge}] }
 * }
 *
 * Geometry mirrors the replayer's hex_math.js: a corner's adjacent hexes are found by
 * pixel coincidence (every hex face has 6 corner pixels; a settlement corner that shares a
 * pixel with one of them is adjacent). Pure functions — runs in Node and the browser.
 */
;(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.OpeningExtractor = api
})(typeof self !== 'undefined' ? self : this, function () {
  // ── Event + tile/port enums (from Colonist's wire format) ──────────────────
  const BOARD_DESCRIPTION_EVENT = 14
  const BUILD_CORNER_EVENT = 16
  const PLAYER_STATE_EVENT = 12
  const PLAY_ORDER_EVENT = 8
  const SETTLEMENT_BUILDING_TYPE = 1

  const TILE_TYPE_TO_NAME = { 0: 'desert', 1: 'wood', 2: 'brick', 3: 'sheep', 4: 'wheat', 5: 'ore' }
  // Colonist port-resource ids; anything not in here (incl. the generic harbor) is 3:1.
  const PORT_TYPE_TO_RESOURCE = { 2: 'wood', 3: 'brick', 4: 'sheep', 5: 'wheat', 6: 'ore' }

  // ── Hex math (verbatim ratios from hex_math.js) ────────────────────────────
  const HEX_SIZE = 50
  const hexWidth = Math.sqrt(3) * HEX_SIZE
  const hexHeight = 2 * HEX_SIZE
  const EPS = 0.5 // pixel-match tolerance

  function faceToPixel(face) {
    return { x: face.x * hexWidth + (hexWidth / 2) * face.y, y: face.y * hexHeight * (3 / 4) }
  }
  function cornerOfFace(faceCenter, cornerIndex) {
    const a = (Math.PI / 180) * (60 * cornerIndex - 30)
    return { x: faceCenter.x + HEX_SIZE * Math.cos(a), y: faceCenter.y + HEX_SIZE * Math.sin(a) }
  }
  function cornerToPixel(hexCorner) {
    const cornerIndex = 5 - 3 * hexCorner.z // z:0 -> top, z:1 -> bottom
    return cornerOfFace(faceToPixel(hexCorner), cornerIndex)
  }
  function edgeToPixels(hexEdge) {
    const cornerIndex = 5 - hexEdge.z
    const c = faceToPixel(hexEdge)
    return { p1: cornerOfFace(c, cornerIndex), p2: cornerOfFace(c, cornerIndex - 1) }
  }
  const near = (a, b) => Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS

  /** The (resource, number) of every hex face whose corner coincides with `cornerPixel`. */
  function adjacentHexes(cornerPixel, tiles) {
    const out = []
    for (const tile of tiles) {
      const center = faceToPixel(tile.hexFace)
      for (let i = 0; i < 6; i++) {
        if (near(cornerOfFace(center, i), cornerPixel)) {
          const resource = TILE_TYPE_TO_NAME[tile.tileType]
          if (resource && resource !== 'desert' && tile._diceNumber != null) {
            out.push({ resource, number: tile._diceNumber })
          }
          break
        }
      }
    }
    return out
  }

  /** Ports whose edge endpoint coincides with `cornerPixel`, as "3:1" / "2:<resource>". */
  function adjacentPorts(cornerPixel, portEdges) {
    const out = []
    for (const pe of portEdges) {
      const { p1, p2 } = edgeToPixels(pe.hexEdge)
      if (near(p1, cornerPixel) || near(p2, cornerPixel)) {
        const res = PORT_TYPE_TO_RESOURCE[pe.portType]
        out.push(res ? `2:${res}` : '3:1')
      }
    }
    return out
  }

  function unwrap(events) {
    // Historian stores [{data:{type,payload}}]; tolerate already-unwrapped [{type,payload}].
    return events.map((e) => (e && e.data && e.data.type != null ? e.data : e)).filter((d) => d && d.type != null)
  }

  /**
   * @param {Array} rawEvents the parsed contents of a historian-<id>.json file
   * @returns the opening + outcome summary (see file header), or null if no board was found
   */
  function extractOpenings(rawEvents) {
    const msgs = unwrap(rawEvents)

    const board = msgs.find((m) => m.type === BOARD_DESCRIPTION_EVENT)
    if (!board) return null
    const tiles = board.payload.tileState.tiles
    const portEdges = board.payload.portState.portEdges

    // Setup settlements: the first two settlement builds per owner, in chronological order.
    const firstTwoByOwner = {}
    const orderSeen = []
    for (const m of msgs) {
      if (m.type !== BUILD_CORNER_EVENT) continue
      const p = m.payload[0]
      if (!p || p.buildingType !== SETTLEMENT_BUILDING_TYPE) continue
      const owner = p.owner
      if (!firstTwoByOwner[owner]) {
        firstTwoByOwner[owner] = []
        orderSeen.push(owner)
      }
      if (firstTwoByOwner[owner].length < 2) firstTwoByOwner[owner].push(p.hexCorner)
    }

    // Outcomes: the latest player-state snapshot.
    let finalStates = null
    for (const m of msgs) if (m.type === PLAYER_STATE_EVENT) finalStates = m.payload
    const pointsByColor = {}
    const nameByColor = {}
    if (finalStates) {
      for (const ps of finalStates) {
        nameByColor[ps.color] = ps.username
        pointsByColor[ps.color] =
          (ps.victoryPointState && ps.victoryPointState._totalPublicVictoryPoints) ?? null
      }
    }
    const maxPoints = Math.max(-Infinity, ...Object.values(pointsByColor).filter((v) => v != null))

    const players = orderSeen.map((color, seat) => {
      const settlements = firstTwoByOwner[color].map((hexCorner, idx) => {
        const px = cornerToPixel(hexCorner)
        return { slot: idx + 1, hexes: adjacentHexes(px, tiles), ports: adjacentPorts(px, portEdges) }
      })
      return {
        color,
        username: nameByColor[color] ?? null,
        finalPoints: pointsByColor[color] ?? null,
        isWinner: pointsByColor[color] != null && pointsByColor[color] === maxPoints,
        seat,
        settlements,
      }
    })

    const myColor = (msgs.find((m) => m.type === PLAY_ORDER_EVENT) || {}).payload?.myColor ?? null

    return {
      myColor,
      players,
      board: {
        tiles: tiles
          .map((t) => ({ resource: TILE_TYPE_TO_NAME[t.tileType], number: t._diceNumber ?? null, face: t.hexFace }))
          .filter((t) => t.resource),
        ports: portEdges.map((pe) => ({
          type: PORT_TYPE_TO_RESOURCE[pe.portType] ? `2:${PORT_TYPE_TO_RESOURCE[pe.portType]}` : '3:1',
          edge: pe.hexEdge,
        })),
      },
    }
  }

  return { extractOpenings, _internal: { cornerToPixel, edgeToPixels, faceToPixel, cornerOfFace, adjacentHexes, adjacentPorts } }
})
