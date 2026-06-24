# Opening Extractor

Turns the raw replays Historian saves (`historian-<id>.json`) into a compact,
analysis-ready summary of the **opening draft** and **final outcomes** — the missing
piece for building a dataset of your own Colonist.io games.

## Why

Historian records the full game (every websocket event) and the replayer visualises it,
but nothing extracts a small, queryable record of *who opened where and how they finished*.
That summary is exactly what a settlement analyzer wants as training data.

## Use

```bash
# one or many recorded games -> one JSON summary per line (JSONL)
node src/extractor/extract.js ~/Downloads/historian-*.json > openings.jsonl
```

Each line:

```json
{
  "gameId": "123",
  "myColor": 1,
  "players": [
    {
      "color": 1, "username": "me", "finalPoints": 10, "isWinner": true, "seat": 0,
      "settlements": [
        { "slot": 1, "hexes": [{"resource":"ore","number":8}, {"resource":"wheat","number":5}, {"resource":"wood","number":11}], "ports": ["2:ore"] },
        { "slot": 2, "hexes": [ ... ], "ports": [] }
      ]
    }
  ],
  "board": { "tiles": [...], "ports": [...] }
}
```

`resource` ∈ wood|brick|sheep|wheat|ore; `number` is the dice token; ports are `"3:1"` or
`"2:<resource>"`. Adjacent hexes are found by pixel coincidence using the same hex math as
the replayer.

## Caveats

- `finalPoints` is **public** victory points; hidden VP development cards aren't visible, so
  a winner can show fewer than 10. `isWinner` is the max public-VP player.
- Run `node src/extractor/opening_extractor.test.js` to validate the geometry/logic.
- The extractor is pure (Node + browser); `opening_extractor.js` can also be loaded in the
  replayer to add an in-page "export openings" button later.
